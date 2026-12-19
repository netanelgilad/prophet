import { Array as ESArray } from "../array/Array";
import { createHostFunction, observeHostProperties } from "../effects";
import { getProperties, Heap, removeProperty, ownPropertyPresence, writeProperty } from "../execution-context/Heap";
import { opaqueReference } from "../execution-context/opaque-reference";
import { ESObject, TESObject } from "../Object";
import { ESBoolean } from "../boolean/ESBoolean";
import { ExecutionBudgetError, markUnsupportedBoundaryObject, UnsupportedAnalysisError } from "../execution-context/analysis-failure";
import { ESString, TESString } from "../string/String";
import { toString, withValue } from "../conversion/toString";
import { bindNormal } from "../evaluate";
import { evaluateBranches } from "../execution-context/branches";
import { ESNumber, TESBoolean, isESString, isESBoolean, isESNumber, isESNull, isUndefined } from "../types";
import { createWarningModel } from "./warnings";

export type ProcessVariable = TESString | null | { present: TESBoolean; text: TESString };

export type ProcessModelOptions = {
  cwd: string;
  launch?: { runtime?: "node@24.21.0"; entryPath: string; args: ReadonlyArray<string>; execPath?: string };
  platform?: "linux" | "darwin";
  pipes?: ReadonlyArray<"stdout" | "stderr">;
  envComplete?: boolean;
  env?: ReadonlyMap<string, ProcessVariable>;
  warnings?: ReturnType<typeof createWarningModel>;
};

/** Assemble one declared POSIX process environment before execution starts. */
export function createProcessModel(options: ProcessModelOptions) {
  const cwd = options.cwd;
  if (typeof cwd !== "string" || !cwd.startsWith("/") || cwd.includes("\0") ||
      Buffer.from(cwd, "utf8").toString("utf8") !== cwd ||
      (cwd !== "/" && cwd.slice(1).split("/").some(part => !part || part === "." || part === ".."))) {
    throw new Error("Process cwd must be a concrete canonical absolute UTF-8 POSIX directory path");
  }
  const warnings = options.warnings === undefined ? createWarningModel() : options.warnings;
  if (!warnings || !warnings.process) throw new Error("Process environment requires a warning process model");
  const process: TESObject = warnings.process;
  const previousSlots = process.hostSlots || {};
  if (Object.prototype.hasOwnProperty.call(previousSlots, "node.process.environment")) {
    throw new Error("Process environment is already configured");
  }
  const state = ESObject({ cwd: ESString(cwd) });
  // Pinned Node's wrappedCwd ignores its receiver and arguments. It is a
  // constructible function, but construction/prototype behavior is not modeled.
  const method = Object.assign(createHostFunction("process.cwd", (_call, context) =>
    [getProperties(state, context).cwd, context]), {
    nonConstructible: false,
    unmodeledConstruct: "Process cwd construction is not yet supported",
    unknownProperties: "Node process.cwd function API",
    modeledInheritedProperties: ["call"],
    unmodeledOwnPropertyInspection: "Node process.cwd descriptors",
    unmodeledPropertyReads: ["prototype", "caller", "arguments"],
    unmodeledPropertyWrites: ["name", "length", "prototype", "caller", "arguments"]
  });
  Object.assign(method.properties, { name: ESString("wrappedCwd"), length: ESNumber(0) });
  if (options.platform !== undefined) {
    Object.assign(process.properties, { platform: ESString(options.platform) });
    process.unmodeledPropertyWrites = (process.unmodeledPropertyWrites || []).concat("platform");
  }
  if (options.launch) {
    // Plain Node launches have no Electron-style process.type. As with
    // other modeled absences, inherited properties remain observable.
    process.modeledInheritedProperties = (process.modeledInheritedProperties || []).concat("type");
    process.unmodeledPropertyWrites = (process.unmodeledPropertyWrites || []).concat("type");
    // Node resolves argv[1] against cwd without dereferencing the entry
    // symlink. The target executable is independent of the analyzer binary.
    const { entryPath, args, execPath } = options.launch;
    const executable = ESString(execPath);
    const argv = ESArray<TESString>([executable, ESString(entryPath), ...args.map(arg => ESString(arg))]);
    Object.assign(process.properties, { execPath: executable, argv });
  }
  // A declared Node pipe has no isTTY flag. Its identity can be shared
  // without inferring arbitrary stream methods, descriptors or writes.
  for (const name of options.pipes || []) {
    const stream = markUnsupportedBoundaryObject(Object.assign(ESObject(undefined, "unmodeled"), {
      unknownProperties: "Node process." + name + " pipe",
      modeledInheritedProperties: ["isTTY"],
      unmodeledPropertyWrites: ["isTTY"],
      unmodeledOwnPropertyInspection: "Standard stream descriptors"
    }));
    Object.assign(process.properties, { [name]: stream });
    process.unmodeledPropertyWrites = (process.unmodeledPropertyWrites || []).concat(name);
  }
  // Conditional bindings require this heap in the initial execution context.
  // Absent alternatives consult the normal prototype chain, like joined writes.
  let initialHeap: Heap | undefined;
  if (options.envComplete && !options.env) throw new Error("Complete process environment needs explicit variables");
  if (options.env !== undefined) {
    const presence: Record<string, TESBoolean> = Object.create(null);
    const properties: Record<string, TESString> = Object.create(null);
    const absent: string[] = [];
    const names: string[] = [];
    for (const [key, value] of options.env) {
      names.push(key);
      if (value === null) absent.push(key);
      else if ("present" in value) {
        // On a missing branch this name is known absent, not undeclared.
        absent.push(key);
        presence[key] = value.present;
        properties[key] = value.text;
      } else properties[key] = value;
    }
    const env = options.envComplete ? Object.assign(ESObject(properties, "host-data"), {
      // Node inserts a distinct prototype with a non-enumerable constructor.
      // Preserve its identity and stop before falling through to Object.
      prototype: ESObject({}),
      unmodeledPropertyReads: ["constructor"],
      unmodeledOwnPropertyInspection: "process.env descriptors"
    }) :
      Object.assign(ESObject(properties, "unmodeled"), {
      unknownProperties: "Undeclared process.env variable",
      modeledInheritedProperties: absent,
      unmodeledOwnPropertyInspection: "Partial process.env descriptors",
      unmodeledPropertyWrites: names
    });
    if (Object.keys(presence).length) initialHeap = new Map([[env, { properties, presence }]]);
    markUnsupportedBoundaryObject(env);
    const complete = options.envComplete;
    function checkMutation(key: string) {
      if (!complete || !/^[A-Za-z_][A-Za-z0-9_]*$/.test(key) || key in Object.prototype || key === "TZ") {
        throw new UnsupportedAnalysisError("process.env mutation requires a complete environment and a supported variable name");
      }
    }
    observeHostProperties(env, "process.env", {
      remove(key, context) {
        checkMutation(key);
        // The POSIX deleter succeeds even for a missing variable.
        return [ESBoolean(true), removeProperty(env, key, context)];
      },
      write(key, assigned, context) {
        checkMutation(key);
        return withValue(assigned, context, (value, branch) => {
          if (!isESString(value) && !isESBoolean(value) && !isESNumber(value) && !isESNull(value) && !isUndefined(value)) {
            throw new UnsupportedAnalysisError("process.env assignment needs a modeled primitive");
          }
          return bindNormal(toString(value, branch), (text, after) =>
            withValue(text, after, (stored, ready) => {
              if (!isESString(stored) || typeof stored.value !== "string" || stored.value.includes("\0") ||
                  Buffer.from(stored.value, "utf8").toString("utf8") !== stored.value) {
                throw new UnsupportedAnalysisError("process.env assignment needs concrete POSIX text");
              }
              // Set returns the RHS. Reads see the converted string. An
              // absent arm of the initial heap has a placeholder position
              // which must be discarded before inserting the new name.
              return evaluateBranches(ownPropertyPresence(env, key, ready), ready,
                present => [value, writeProperty(env, key, stored, present)],
                absent => {
                  const removed = removeProperty(env, key, absent);
                  if (Object.keys(getProperties(env, removed)).length >= 256) {
                    throw new ExecutionBudgetError("process.env assignment exceeds 256 tracked variables");
                  }
                  return [value, writeProperty(env, key, stored, removed)];
                });
            }));
        });
      }
    });
    Object.assign(process.properties, { env });
    process.unmodeledPropertyWrites = (process.unmodeledPropertyWrites || []).concat("env");
  }
  Object.assign(process.properties, { cwd: method });
  process.hostSlots = Object.freeze({ ...previousSlots, "node.process.environment": state });
  if (options.launch && options.launch.runtime === "node@24.21.0") {
    // Only the declared target supplies this version. Other component
    // versions depend on the build, not the analyzer's own executable.
    const versions = opaqueReference(markUnsupportedBoundaryObject(Object.assign(
      ESObject({ node: ESString("24.21.0") }, "unmodeled"), {
        unknownProperties: "Node process.versions component",
        unmodeledOwnPropertyInspection: "Node process.versions descriptors"
      })));
    // Both links are read-only data properties. Publish the link with its
    // attributes so an embedding omitting the heap still sees an unknown.
    const attributes = { writable: ESBoolean(false), enumerable: ESBoolean(true), configurable: ESBoolean(true) };
    if (!initialHeap) initialHeap = new Map();
    initialHeap.set(process, { properties: { ...process.properties, versions },
      attributes: new Map([["versions", attributes]]) });
    initialHeap.set(versions, { properties: versions.properties,
      attributes: new Map([["node", attributes]]) });
  }
  return { process, state, warnings, initialHeap };
}
