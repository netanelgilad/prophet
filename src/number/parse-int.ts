import { ESBuiltinFunction } from "../Function/Function";
import { ExecutionBudgetError, markUnsupportedBoundaryObject, UnsupportedAnalysisError } from "../execution-context/analysis-failure";
import { TExecutionContext } from "../execution-context/ExecutionContext";
import { Any, ESNumber, isESBoolean, isESNull, isESNumber, isESString, isUndefined, Undefined } from "../types";
import { ESString } from "../string/String";
import { ordinaryStringHint, toString, withValue } from "../conversion/toString";
import { BranchResult } from "../execution-context/branches";
import { readMember } from "../ASTResolvers";
import { classifiedNumber } from "../conversion/classifiedNumber";
import { bindNormal } from "../evaluate";
import { readSymbolProtocol } from "../Object/symbol-protocol";
import { toPrimitiveSymbol } from "../Object/wellKnownSymbols";

function unsupported(detail: string): never {
  throw new UnsupportedAnalysisError("parseInt " + detail);
}

function primitive(value: Any) {
  return isESString(value) || isESNumber(value) || isESBoolean(value) || isESNull(value) || isUndefined(value);
}

function inputString(value: Any, context: TExecutionContext): BranchResult {
  return withValue(value, context, (input, branch) => {
    if (primitive(input)) return toString(input, branch);
    if ((input as {type:string}).type !== "object" || (input as {stringData?:boolean}).stringData) {
      return unsupported("exotic string conversion");
    }
    return bindNormal(readSymbolProtocol(input, toPrimitiveSymbol, branch, "parseInt"), (method, after) =>
      withValue(method, after, (hook, ready) => {
        if (!isUndefined(hook) && !isESNull(hook)) return unsupported("custom primitive conversion");
        return ordinaryStringHint(input, ready, (result, current) => {
          if (!primitive(result)) return unsupported("unclassified string primitive");
          return toString(result, current);
        }, 0, (object, key, current) => readMember(object, key, current, { operation: "parseInt" }));
      }));
  });
}

// https://tc39.es/ecma262/2025/multipage/global-object.html#sec-parseint-string-radix
// Run the observable conversions in order before checking digit precision or
// budget. Only primitive strings and numbers reach native ToInt32 and parsing.
export const parseIntGlobal = markUnsupportedBoundaryObject({
  ...ESBuiltinFunction(function*(_self: Any, args: Any[], context: TExecutionContext): Generator<never, BranchResult, never> {
    return bindNormal(inputString(args[0] || Undefined, context), (text, afterInput) =>
      withValue(text, afterInput, (input, branch) =>
        bindNormal(classifiedNumber(args[1] || Undefined, branch, "parseInt", unsupported), (number, afterRadix) =>
          withValue(number, afterRadix, (radix, ready) => {
            if (!isESString(input) || typeof input.value !== "string") return unsupported("open input string");
            if (!isESNumber(radix) || typeof radix.value !== "number") return unsupported("open radix");
            if (input.value.length > 65536) throw new ExecutionBudgetError("parseInt input exceeds 65536 UTF-16 units");
            return [ESNumber(parseInt(input.value, radix.value)), ready];
          }))));
  }),
  properties: { length: ESNumber(2), name: ESString("parseInt") },
  unknownProperties: "parseInt metadata",
  modeledInheritedProperties: ["call", "prototype"],
  unmodeledPropertyReads: ["caller", "arguments"],
  unmodeledPropertyWrites: ["length", "name"]
});
