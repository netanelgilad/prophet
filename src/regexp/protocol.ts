import { Any, isESNull, isUndefined, Undefined, WithProperties } from "../types";
import { ESBoolean, coerceToBoolean } from "../boolean/ESBoolean";
import { TExecutionContext } from "../execution-context/ExecutionContext";
import { BranchResult } from "../execution-context/branches";
import { bindNormal } from "../evaluate";
import { isObjectValue, withValue } from "../conversion/toString";
import { matchSymbol, toPrimitiveSymbol } from "../Object/wellKnownSymbols";
import { prototypeOf } from "../Object/prototype";
import { isRegExp } from "./RegExp";
import { ExecutionBudgetError, UnsupportedAnalysisError } from "../execution-context/analysis-failure";

// Operation-local classified lookup preserves stopped siblings for partial
// embeddings. Immutable own slot/absence declarations use key identity; neither
// branding nor an inherited unknown surface establishes an absent property.
export function readRegExpSymbol(value: Any, key: { name: string }, context: TExecutionContext, seen: Any[] = []): BranchResult {
  return withValue(value, context, (object, branch) => {
    if (seen.length >= 256) throw new ExecutionBudgetError("RegExp protocol lookup exceeds 256 prototype objects");
    if (seen.includes(object)) throw new UnsupportedAnalysisError("Cyclic RegExp protocol lookup is not yet supported");
    if (!isObjectValue(object)) throw new UnsupportedAnalysisError("RegExp protocol has an invalid prototype model");
    const model = object as WithProperties;
    if (model.wellKnownSymbols && model.wellKnownSymbols.has(key)) return [model.wellKnownSymbols.get(key)!, branch];
    if (model.unknownProperties && !(model.knownAbsentOwnSymbols && model.knownAbsentOwnSymbols.includes(key))) {
      throw new UnsupportedAnalysisError(`Unmodeled RegExp protocol ${key.name} read: ${model.unknownProperties}`);
    }
    if (model.unmodeledPrototype || model.unknownProperties && !model.modeledPrototype ||
        (object as {type:string}).type === "array" && !model.modeledPrototype) {
      throw new UnsupportedAnalysisError("RegExp protocol has an unmodeled prototype");
    }
    return withValue(prototypeOf(object), branch, (prototype, after) => isESNull(prototype)
      ? [Undefined, after] : readRegExpSymbol(prototype, key, after, seen.concat([object])));
  });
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
