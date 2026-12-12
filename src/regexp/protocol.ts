import { Any, isESNull, isUndefined } from "../types";
import { ESBoolean, coerceToBoolean } from "../boolean/ESBoolean";
import { TExecutionContext } from "../execution-context/ExecutionContext";
import { BranchResult } from "../execution-context/branches";
import { bindNormal } from "../evaluate";
import { isObjectValue, withValue } from "../conversion/toString";
import { matchSymbol, toPrimitiveSymbol } from "../Object/wellKnownSymbols";
import { readSymbolProtocol } from "../Object/symbol-protocol";
import { isRegExp } from "./RegExp";
import { UnsupportedAnalysisError } from "../execution-context/analysis-failure";

export function readRegExpSymbol(value: Any, key: { name: string }, context: TExecutionContext, seen: Any[] = []): BranchResult {
  return readSymbolProtocol(value, key, context, "RegExp protocol", seen);
}

export function isRegExpValue(value: Any, context: TExecutionContext): BranchResult {
  return withValue(value, context, (input, branch) => {
    if (!isObjectValue(input)) {
      if (!["undefined", "null", "number", "boolean", "string"].includes((input as {type:string}).type)) {
        throw new UnsupportedAnalysisError("IsRegExp requires a modeled value kind");
      }
      return [ESBoolean(false), branch];
    }
    return bindNormal(readRegExpSymbol(input, matchSymbol, branch), (method, after) =>
      withValue(method, after, (selected, ready) => [isUndefined(selected) ? ESBoolean(isRegExp(input)) :
        coerceToBoolean(selected, ready.value.knowledge), ready]));
  });
}

export function withoutRegExpPrimitive(value: Any, context: TExecutionContext,
  next: (value: Any, context: TExecutionContext) => BranchResult, operation = "RegExp.test"): BranchResult {
  return withValue(value, context, (input, branch) => {
    if (!["undefined", "null", "number", "boolean", "string", "object"].includes((input as {type:string}).type)) {
      const kind = (input as {type:string}).type;
      throw new UnsupportedAnalysisError(operation + " is not yet supported: " +
        (kind === "array" || kind === "function" ? "array/function primitive conversion" : "exotic primitive conversion"));
    }
    if (!isObjectValue(input)) return next(input, branch);
    return bindNormal(readRegExpSymbol(input, toPrimitiveSymbol, branch), (method, after) =>
      withValue(method, after, (hook, ready) => {
        if (!isUndefined(hook) && !isESNull(hook)) {
          throw new UnsupportedAnalysisError(operation + " is not yet supported: custom Symbol.toPrimitive conversion");
        }
        return next(input, ready);
      }));
  });
}
