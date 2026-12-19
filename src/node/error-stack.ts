import { readMember } from "../ASTResolvers";
import { ESBoolean } from "../boolean/ESBoolean";
import { stackAccessor } from "../error/stack-accessor";
import { bindNormal } from "../evaluate";
import { isESObject, TESObject } from "../Object";
import { getObjectPrototype } from "../Object/prototype";
import { resolveBoolean } from "../symbolic";
import { withValue } from "../conversion/toString";
import { createHostFunction } from "../effects";
import { createError, getErrorConstructor } from "../error/Error";
import { BranchResult, evaluateBranches } from "../execution-context/branches";
import { ExecutionBudgetError, captureExecutionBoundary, markUnsupportedBoundaryObject, UnsupportedAnalysisError } from "../execution-context/analysis-failure";
import { TExecutionContext } from "../execution-context/ExecutionContext";
import { defineDataProperty, getProperties, ownPropertyPresence, writeProperty } from "../execution-context/Heap";
import { ESString } from "../string/String";
import { ESNumber, isESNumber, ThrownValue, Undefined } from "../types";
import { createOpaqueHostFunction } from "./opaque";

// A joined property table includes keys absent on some paths. Reject
// nonempty targets only on the branches where an own key is present.
function installEmptyStack(target: TESObject, current: TExecutionContext): BranchResult {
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
      absent => [Undefined, defineDataProperty(target, "stack", stackAccessor(), {
        writable: ESBoolean(true), enumerable: ESBoolean(false), configurable: ESBoolean(true)
      }, absent)]);
  };
  return check(0, current, 0);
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
        // No call sites can escape a zero-frame capture. Other limits
        // still require actual Node/V8 frame provenance and filtering.
        return bindNormal(readMember(error, "stackTraceLimit", branch), (limit, after) =>
          withValue(limit, after, (count, ready) => {
            if (!isESNumber(count) || count.value !== 0) {
              throw new UnsupportedAnalysisError("Error.captureStackTrace requires call site support outside zero-frame captures");
            }
            if (call.args.length !== 1 || !isESObject(target) || target.ownPropertyModel !== "enumerable-data" ||
                target.prototype || target.propertyAccess || target.unknownProperties || target.unmodeledPrototype ||
                target.hostSlots || target.wellKnownSymbols || target.unmodeledPropertyReads ||
                target.unmodeledPropertyWrites || target.unmodeledOwnPropertyInspection) {
              throw new UnsupportedAnalysisError("Error.captureStackTrace requires an ordinary target and no constructor filter");
            }
            return installEmptyStack(target, ready);
          }));
      }))), {
    properties: {name: ESString("captureStackTrace"), length: ESNumber(2)},
    unknownProperties: "Error.captureStackTrace metadata",
    modeledInheritedProperties: ["call"],
    unmodeledPropertyWrites: ["call", "name", "length"],
    unmodeledOwnPropertyInspection: "Error.captureStackTrace descriptors"
  }));
  const limited = writeProperty(error, "stackTraceLimit", ESNumber(10), context);
  const prepared = writeProperty(error, "prepareStackTrace", prepare, limited);
  return writeProperty(error, "captureStackTrace", capture, prepared);
}
