import { withValue } from "../conversion/toString";
import { createHostFunction } from "../effects";
import { createError, getErrorConstructor } from "../error/Error";
import { captureExecutionBoundary, markUnsupportedBoundaryObject, UnsupportedAnalysisError } from "../execution-context/analysis-failure";
import { TExecutionContext } from "../execution-context/ExecutionContext";
import { writeProperty } from "../execution-context/Heap";
import { ESString } from "../string/String";
import { ESNumber, ThrownValue, Undefined } from "../types";
import { createOpaqueHostFunction } from "./opaque";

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
        // A real capture installs a lazy stack accessor. Interpreted ancestry
        // alone cannot supply Node's call sites or the observable hook timing.
        throw new UnsupportedAnalysisError("Error.captureStackTrace requires stack accessor and call site support");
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
