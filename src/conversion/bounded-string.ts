import { classifiedMethod } from "./classifiedNumber";
import { ordinaryStringHint, toString, withValue } from "./toString";
import { bindNormal } from "../evaluate";
import { ExecutionBudgetError, markUnsupportedBoundaryObject, UnsupportedAnalysisError } from "../execution-context/analysis-failure";
import { BranchResult, evaluateBranches } from "../execution-context/branches";
import { TExecutionContext } from "../execution-context/ExecutionContext";
import { ESBuiltinFunction } from "../Function/Function";
import { checkCreationChain } from "../Object/prototype";
import { symbolDescription } from "../Object/symbol-value";
import { readSymbolProtocol } from "../Object/symbol-protocol";
import { toPrimitiveSymbol } from "../Object/wellKnownSymbols";
import { choiceOf } from "../symbolic";
import { Any, ESNumber, isESBoolean, isESNull, isESNumber, isESString, isUndefined, Undefined } from "../types";
import { ESString } from "../string/String";

let active = 0;
// Unary globals that need a concrete string after observable ToString.
// Count active calls across intrinsics so mutually recursive conversions
// consume the same nesting budget and release it on every completion.
export function boundedStringBuiltin(operation: string, transform: (text: string) => Any) {
  function unsupported(detail: string): never {
    throw new UnsupportedAnalysisError(operation + " " + detail);
  }
  const method = ESBuiltinFunction(function*(_self, args, context) {
    if (active >= 16) throw new ExecutionBudgetError(operation + " exceeds 16 nested conversions");
    active++;
    try {
      let remaining = 256;
      function finish(input: Any, branch: TExecutionContext): BranchResult {
        if (!isESString(input) && !isESNumber(input) && !isESBoolean(input) &&
            !isESNull(input) && !isUndefined(input) && symbolDescription(input) === undefined) {
          return unsupported("unclassified primitive conversion");
        }
        return bindNormal(toString(input, branch), (converted, after) =>
          withValue(converted, after, (value, ready) => {
            if (!isESString(value) || typeof value.value !== "string") return unsupported("open or segmented input");
            if (value.value.length > 65536) throw new ExecutionBudgetError(operation + " input exceeds 65536 UTF-16 units");
            return [transform(value.value), ready];
          }));
      }
      function inspect(value: Any, branch: TExecutionContext, depth: number): BranchResult {
        if (--remaining < 0 || depth > 16) throw new ExecutionBudgetError(operation + " exceeds finite choice budget");
        const choice = choiceOf(value);
        if (choice) return evaluateBranches(choice.condition, branch,
          yes => inspect(choice.consequent, yes, depth + 1),
          no => inspect(choice.alternate, no, depth + 1));
        if ((value as {type: string}).type !== "object") return finish(value, branch);
        if ((value as {stringData?: boolean}).stringData) return unsupported("exotic string receiver");
        checkCreationChain(value, branch, false, operation);
        return bindNormal(readSymbolProtocol(value, toPrimitiveSymbol, branch, operation), (method, after) =>
          withValue(method, after, (hook, ready) => {
            if (!isUndefined(hook) && !isESNull(hook)) return unsupported("custom primitive conversion");
            return ordinaryStringHint(value, ready, finish, 0, classifiedMethod(operation, unsupported));
          }));
      }
      return inspect(args[0] || Undefined, context, 0);
    } finally {
      active--;
    }
  });
  Object.assign(method.properties, {name: ESString(operation), length: ESNumber(1)});
  return markUnsupportedBoundaryObject(Object.assign(method, {
    unknownProperties: operation + " metadata",
    modeledInheritedProperties: ["call", "apply", "prototype"],
    unmodeledOwnPropertyInspection: operation + " descriptors",
    unmodeledPropertyReads: ["caller", "arguments"],
    unmodeledPropertyWrites: ["name", "length", "call", "apply", "prototype", "caller", "arguments"]
  }));
}
