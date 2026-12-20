import { installCallSitePrototype } from "../error/call-site";
import { CapturedSite, synchronousSites } from "../execution-context/source-sites";
import { readMember } from "../ASTResolvers";
import { ESBoolean } from "../boolean/ESBoolean";
import { stackAccessor } from "../error/stack-accessor";
import { bindNormal } from "../evaluate";
import { isESObject, TESObject } from "../Object";
import { getObjectPrototype, prototypeOf } from "../Object/prototype";
import { resolveBoolean } from "../symbolic";
import { withValue } from "../conversion/toString";
import { createHostFunction } from "../effects";
import { isOpaqueReference } from "../execution-context/opaque-reference";
import { functionDefinition } from "../Function/definition";
import { createError, getErrorConstructor, isNativeError } from "../error/Error";
import { BranchResult, evaluateBranches } from "../execution-context/branches";
import { ExecutionBudgetError, captureExecutionBoundary, markUnsupportedBoundaryObject, UnsupportedAnalysisError } from "../execution-context/analysis-failure";
import { TExecutionContext } from "../execution-context/ExecutionContext";
import { dataAttributes, defineDataProperty, getProperties, ownPropertyPresence, writeProperty } from "../execution-context/Heap";
import { ESString } from "../string/String";
import { Any, ESNumber, isESNumber, ThrownValue, Undefined } from "../types";
import { createOpaqueHostFunction } from "./opaque";

// A joined property table includes keys absent on some paths. Reject
// nonempty targets only on the branches where an own key is present.
function installStack(target: TESObject, sites: CapturedSite[], current: TExecutionContext): BranchResult {
  const keys = Object.keys(getProperties(target, current));
  const reject = (): never => {
    throw new UnsupportedAnalysisError("Error.captureStackTrace requires an empty ordinary target without inherited stack");
  };
  const check = (start: number, branch: TExecutionContext, splits: number): BranchResult => {
    for (let i = start; i < keys.length; i++) {
      const present = ownPropertyPresence(target, keys[i], branch);
      const known = resolveBoolean(present, branch.value.knowledge);
      if (known) return reject();
      if (known === undefined) {
        if (splits >= 32) throw new ExecutionBudgetError("Error.captureStackTrace exceeds 32 conditional target keys");
        return evaluateBranches(present, branch, reject, absent => check(i + 1, absent, splits + 1));
      }
    }
    return evaluateBranches(ownPropertyPresence(getObjectPrototype(), "stack", branch), branch, reject,
      // The writable bit admits the setter. The slot itself records
      // accessor semantics, including across assignment and caching.
      absent => [Undefined, defineDataProperty(target, "stack", stackAccessor(sites), {
        writable: ESBoolean(true), enumerable: ESBoolean(false), configurable: ESBoolean(true)
      }, absent)]);
  };
  return check(0, current, 0);
}

// A constructor filter can remove an unknown number of frames. Record
// the pending capture itself, without treating the limit as a frame count.
// Native Error objects already guard stack access, assignment and reflection.
const filteredSlots = new WeakMap<Any, TESObject>();
function installFilteredStack(target: TESObject, filter: Any, limit: number, current: TExecutionContext): BranchResult {
  if (target.ownPropertyModel !== "unmodeled" || target.unmodeledPrototype ||
      isOpaqueReference(target) || target.propertyAccess || target.unknownProperties || target.hostSlots ||
      target.wellKnownSymbols || target.unmodeledOwnPropertyInspection ||
      !target.unmodeledPropertyReads || !target.unmodeledPropertyReads.includes("stack") ||
      !target.unmodeledPropertyWrites || !target.unmodeledPropertyWrites.includes("stack") ||
      current.value.formattingStack === target) {
    throw new UnsupportedAnalysisError("Error.captureStackTrace requires a native Error with a guarded stack");
  }
  return withValue(filter, current, (constructorOpt, branch) => {
    if (!functionDefinition(constructorOpt) || isOpaqueReference(constructorOpt) ||
        (constructorOpt as { nonConstructible?: boolean }).nonConstructible) {
      throw new UnsupportedAnalysisError("Error.captureStackTrace requires an interpreted constructor filter");
    }
    // Recapture replaces the previous lazy slot on this path only, without
    // consulting Error.prepareStackTrace or invoking the filter.
    const pending = Object.freeze({ type: "filtered-stack-accessor", constructorOpt, limit });
    filteredSlots.set(pending, target);
    return evaluateBranches(ownPropertyPresence(target, "stack", branch), branch, present =>
      withValue(getProperties(target, present).stack, present, (prior, ready) => {
        const attributes = dataAttributes(target, ready);
        const descriptor = attributes && attributes.get("stack");
        if (filteredSlots.get(prior) !== target || !descriptor ||
            resolveBoolean(descriptor.configurable, ready.value.knowledge) !== true ||
            resolveBoolean(descriptor.enumerable, ready.value.knowledge) !== false ||
            resolveBoolean(descriptor.writable, ready.value.knowledge) !== true) {
          throw new UnsupportedAnalysisError("Error.captureStackTrace cannot replace a custom stack");
        }
        return [Undefined, writeProperty(target, "stack", pending, ready)];
      }), absent => [Undefined, defineDataProperty(target, "stack", pending, {
        writable: ESBoolean(true), enumerable: ESBoolean(false), configurable: ESBoolean(true)
      }, absent)]);
  });
}

// Node launch defaults belong to this heap. Error and its subclass constructors
// are shared intrinsics, so writing directly to their properties leaks launches.
export function installErrorStackHooks(context: TExecutionContext): TExecutionContext {
  const error = getErrorConstructor("Error");
  const prepare = createOpaqueHostFunction("Error.prepareStackTrace");
  Object.assign(prepare.properties, {name: ESString("ErrorPrepareStackTrace"), length: ESNumber(2)});
  prepare.unmodeledPropertyWrites = ["call", "name", "length"];

  const capture = markUnsupportedBoundaryObject(Object.assign(createHostFunction("Error.captureStackTrace",
    (call, current) => withValue(call.args[0] || Undefined, current, (target, branch) =>
      captureExecutionBoundary(branch, () => {
        const type = (target as {type?: string}).type;
        if (type && ["undefined", "null", "number", "string", "boolean"].includes(type)) {
          return [ThrownValue(createError("TypeError", ESString("invalid_argument"))), branch];
        }
        // The host hook is live only on the original dispatch context.
        // Snapshot the requested prefix now, before the formatter can run.
        return bindNormal(readMember(error, "stackTraceLimit", branch), (limit, after) =>
          withValue(limit, after, (count, ready) => {
            if (!isESNumber(count) || typeof count.value !== "number" || !Number.isSafeInteger(count.value) ||
                count.value < 0 || count.value > 32) {
              throw new UnsupportedAnalysisError("Error.captureStackTrace requires an integer limit from 0 to 32");
            }
            if (call.args.length === 2 && isESObject(target) && isNativeError(target)) {
              return installFilteredStack(target, call.args[1], count.value, ready);
            }
            const prefix = synchronousSites(current, count.value);
            // Pinned Node exposes at least seven additional frames for a
            // fresh nested CommonJS load. Only their identities are known.
            const sites: CapturedSite[] = prefix.sites.slice();
            const remaining = count.value - sites.length;
            if (prefix.nestedLoader && remaining <= 7) {
              while (sites.length < count.value) sites.push({opaque: true});
            }
            if (sites.length !== count.value) {
              throw new UnsupportedAnalysisError("Error.captureStackTrace exceeds known synchronous source sites: " + prefix.tail);
            }
            if (call.args.length !== 1 || !isESObject(target) || target.ownPropertyModel !== "enumerable-data" ||
                target.prototype || target.propertyAccess || target.unknownProperties || target.unmodeledPrototype ||
                target.hostSlots || target.wellKnownSymbols || target.unmodeledPropertyReads ||
                target.unmodeledPropertyWrites || target.unmodeledOwnPropertyInspection) {
              throw new UnsupportedAnalysisError("Error.captureStackTrace requires an ordinary target and no constructor filter");
            }
            return withValue(prototypeOf(target, ready), ready, (parent, selected) => {
              if (parent !== getObjectPrototype()) {
                throw new UnsupportedAnalysisError("Error.captureStackTrace requires the default ordinary prototype");
              }
              return installStack(target, sites, selected);
            });
          }));
      }))), {
    properties: {name: ESString("captureStackTrace"), length: ESNumber(2)},
    unknownProperties: "Error.captureStackTrace metadata",
    modeledInheritedProperties: ["call"],
    unmodeledPropertyWrites: ["call", "name", "length"],
    unmodeledOwnPropertyInspection: "Error.captureStackTrace descriptors"
  }));
  const limited = writeProperty(error, "stackTraceLimit", ESNumber(10), installCallSitePrototype(context));
  const prepared = writeProperty(error, "prepareStackTrace", prepare, limited);
  return writeProperty(error, "captureStackTrace", capture, prepared);
}
