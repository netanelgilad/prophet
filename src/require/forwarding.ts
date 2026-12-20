import { dirname, join } from "path";
import { ESObject, TESObject } from "../Object";
import { Any, Undefined, ThrownValue, isUndefined, isThrownValue, isESBoolean } from "../types";
import { ESBoolean } from "../boolean/ESBoolean";
import { TExecutionContext } from "../execution-context/ExecutionContext";
import { UnsupportedAnalysisError } from "../execution-context/analysis-failure";
import { getProperties, writeProperty } from "../execution-context/Heap";
import { BranchResult, evaluateBranches } from "../execution-context/branches";
import { mapCompletions } from "../evaluate";
import { choiceOf } from "../symbolic";
import { readModuleSyntax } from "./module-syntax";
import { ModuleFormat, ModuleResolver } from "./resolution";

function stop(reason: string): never {
  throw new UnsupportedAnalysisError("CommonJS loading of ES modules: " + reason);
}

function targetFor(source: string, filename: string, resolver: ModuleResolver) {
  let syntax;
  try {
    syntax = readModuleSyntax(source);
  } catch (error) {
    if (error instanceof UnsupportedAnalysisError) return stop(error.message);
    throw error;
  }
  const { imports, exports } = syntax;
  if (imports.length !== 1 || !exports.some(e => e.name === "module.exports" && e.kind === "local") ||
      !exports.every(e => e.binding === imports[0] &&
        (e.name === "module.exports" || e.name === "default"))) {
    return stop("expected one default import forwarded as module.exports");
  }
  const specifier = imports[0].source;
  // A relative ESM URL must not pick up extension or index lookup from require.
  if (!/^\.\/[A-Za-z0-9_-][A-Za-z0-9._-]*\.c?js$/.test(specifier)) return stop("unsupported import URL");
  const path = join(dirname(filename), specifier);
  if (!resolver.isFile(path)) return stop("expected an exact sibling file");
  return path;
}

type Initialize = (filename: string, source: string, format: ModuleFormat,
  context: TExecutionContext, nested: boolean) => BranchResult;

function lookup(table: TESObject, key: string, context: TExecutionContext,
  visit: (value: Any, branch: TExecutionContext) => BranchResult): BranchResult {
  function select(value: Any, branch: TExecutionContext): BranchResult {
    const choice = choiceOf(value);
    if (!choice) return visit(value, branch);
    return evaluateBranches(choice.condition, branch,
      yes => select(choice.consequent, yes), no => select(choice.alternate, no));
  }
  const entries = getProperties(table, context);
  return select(Object.prototype.hasOwnProperty.call(entries, key) ? entries[key] : Undefined, context);
}

export function createForwarder(resolver: ModuleResolver, cache: TESObject, snapshots: TESObject, initialize: Initialize) {
  // CommonJS can replace its exports or retry after failure. The ES module
  // retains its original result independently, including an undefined payload.
  const records = ESObject();
  // A boolean marks an active or failed job. A record holds the default
  // import shared by all successful wrappers of the same child.
  const jobs = ESObject();
  return (filename: string, context: TExecutionContext): BranchResult =>
    lookup(records, filename, context, (record, branch) => {
      if (!isUndefined(record)) {
        const { failed, payload } = getProperties(record as TESObject, branch);
        return [isESBoolean(failed) && failed.value === true ? ThrownValue(payload) : payload, branch];
      }
      const path = targetFor(resolver.readSource(filename), filename, resolver);
      return lookup(jobs, path, branch, (job, current) => {
        if (isESBoolean(job)) return stop("cycle or second wrapper after failure");
        if (!isUndefined(job)) return [getProperties(job as TESObject, current).payload, current];
        return lookup(cache, path, current, (existing, fresh) => {
          if (!isUndefined(existing)) {
            return lookup(snapshots, path, fresh, (snapshot, ready) => {
              if (isUndefined(snapshot)) return stop("cycle through a loading CommonJS child");
              // In pinned Node only undefined falls back to the current
              // export on first ESM access. Later replacements never do.
              return lookup(snapshot as TESObject, "payload", ready, (initial, selected) => {
                const payload = isUndefined(initial)
                  ? getProperties(existing as TESObject, selected).exports : initial;
                return [payload, writeProperty(jobs, path, ESObject({ payload }), selected)];
              });
            });
          }
          const format = resolver.format(path);
          const entered = writeProperty(jobs, path, ESBoolean(true), fresh);
          return mapCompletions(initialize(path, resolver.readSource(path), format, entered, true), (value, after) => {
            const snapshot = ESObject({ failed: ESBoolean(isThrownValue(value)),
              payload: isThrownValue(value) ? value.value : value });
            // A second wrapper may reuse a successful child. A failed ESM
            // job remains distinct even after a direct CommonJS retry.
            const next = isThrownValue(value) ? after : writeProperty(jobs, path, snapshot, after);
            return [value, writeProperty(records, filename, snapshot, next)];
          });
        });
      });
    });
}
