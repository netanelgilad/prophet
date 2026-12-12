import { ordinaryNumberHint, toNumber } from "../conversion/toNumber";
import { readMember } from "../ASTResolvers";
import { Any, isESNull, isUndefined } from "../types";
import { ESBoolean, coerceToBoolean } from "../boolean/ESBoolean";
import { TExecutionContext } from "../execution-context/ExecutionContext";
import { BranchResult } from "../execution-context/branches";
import { bindNormal } from "../evaluate";
import { isObjectValue, withValue, ordinaryStringHint, toString } from "../conversion/toString";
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
  kind: "string" | "number", operation = "RegExp.test"): BranchResult {
  const next = kind === "string" ? toString : toNumber;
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
        // Check the result of each interpreted conversion too. An embedding
        // may supply an unclassified value on just one of the return paths.
        const hint = kind === "string" ? ordinaryStringHint : ordinaryNumberHint;
        return hint(input, ready, (primitive, converted) => {
          if (!["undefined", "null", "number", "boolean", "string"].includes((primitive as {type:string}).type)) {
            throw new UnsupportedAnalysisError(operation + " unclassified conversion result");
          }
          return next(primitive, converted);
        }, 0, (object, key, current) => readMember(object, key, current, { operation }));
      }));
  });
}
