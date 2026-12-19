import { Any, isESNull, Undefined, WithProperties } from "../types";
import { TExecutionContext } from "../execution-context/ExecutionContext";
import { BranchResult } from "../execution-context/branches";
import { isObjectValue, withValue } from "../conversion/toString";
import { prototypeOf } from "./prototype";
import { ExecutionBudgetError, UnsupportedAnalysisError } from "../execution-context/analysis-failure";

// Classified symbol lookup for protocols requiring retained stopped siblings.
// Identity-keyed own slots precede explicit absence facts and current prototypes.
// The label affects only diagnostics, never admission or execution semantics.
export function readSymbolProtocol(value: Any, key: { name: string }, context: TExecutionContext, operation: string, seen: Any[] = []): BranchResult {
  return withValue(value, context, (object, branch) => {
    if (seen.length >= 256) throw new ExecutionBudgetError(operation + " lookup exceeds 256 prototype objects");
    if (seen.includes(object)) throw new UnsupportedAnalysisError("Cyclic " + operation + " lookup is not yet supported");
    if (!isObjectValue(object)) throw new UnsupportedAnalysisError(operation + " has an invalid prototype model");
    const model = object as WithProperties;
    if (model.wellKnownSymbols && model.wellKnownSymbols.has(key)) return [model.wellKnownSymbols.get(key)!, branch];
    if (model.unknownProperties && !(model.knownAbsentOwnSymbols && model.knownAbsentOwnSymbols.includes(key))) {
      throw new UnsupportedAnalysisError(`Unmodeled ${operation} ${key.name} read: ${model.unknownProperties}`);
    }
    if (model.unmodeledPrototype || model.unknownProperties && !model.modeledPrototype ||
        (object as {type:string}).type === "array" && !model.modeledPrototype) {
      throw new UnsupportedAnalysisError(operation + " has an unmodeled prototype");
    }
    return withValue(prototypeOf(object, branch), branch, (prototype, after) => isESNull(prototype)
      ? [Undefined, after] : readSymbolProtocol(prototype, key, after, operation, seen.concat([object])));
  });
}
