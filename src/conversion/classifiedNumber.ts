import { readMember } from "../ASTResolvers";
import { bindNormal } from "../evaluate";
import { BranchResult } from "../execution-context/branches";
import { TExecutionContext } from "../execution-context/ExecutionContext";
import { symbolDescription } from "../Object/symbol-value";
import { readSymbolProtocol } from "../Object/symbol-protocol";
import { toPrimitiveSymbol } from "../Object/wellKnownSymbols";
import { Any, FunctionBinding, isESBoolean, isESNull, isESNumber, isESString, isUndefined } from "../types";
import { ordinaryNumberHint, toNumber } from "./toNumber";
import { isObjectValue, withValue } from "./toString";

const primitive = (v: Any) => isESNumber(v) || isESString(v) || isUndefined(v) || isESNull(v) || isESBoolean(v);

// Opt-in ToNumber for built-ins requiring classified lookups and explicit
// stops for unsupported conversion hooks and primitive kinds.
export function classifiedNumber(value: Any, context: TExecutionContext,
  operation: string, boundary: (detail: string) => never,
  onSymbol?: (context: TExecutionContext) => BranchResult): BranchResult {
  return withValue(value, context, (v, branch) => {
    if (primitive(v)) return toNumber(v, branch);
    if (onSymbol && symbolDescription(v) !== undefined) return onSymbol(branch);
    if ((v as {type:string}).type !== "object" || (v as {stringData?: boolean}).stringData) {
      return boundary("exotic numeric conversion");
    }
    return bindNormal(readSymbolProtocol(v, toPrimitiveSymbol, branch, operation), (method, next) =>
      withValue(method, next, (hook, ready) => {
        if (!isUndefined(hook) && !isESNull(hook)) return boundary("custom primitive conversion");
        return ordinaryNumberHint(v, ready, (result, after) => {
          if (onSymbol && symbolDescription(result) !== undefined) return onSymbol(after);
          if (!primitive(result)) return boundary("unclassified numeric primitive");
          return toNumber(result, after);
        }, 0, classifiedMethod(operation, boundary));
      }));
  });
}

// Both primitive hints need the same classified lookup. An opaque method
// could be callable, so silently falling back would discard possible effects.
export function classifiedMethod(operation: string, boundary: (detail: string) => never) {
  return (object: Any, key: string, current: TExecutionContext): BranchResult =>
    bindNormal(readMember(object, key, current, { operation }), (method, afterRead) =>
      withValue(method, afterRead, (candidate, selected) => {
        if (!primitive(candidate) && !isObjectValue(candidate)) return boundary("unclassified " + key);
        const binding = candidate as FunctionBinding;
        if ((candidate as {type:string}).type === "function" &&
            (!binding.function || typeof binding.function.implementation !== "function")) {
          return boundary("unmodeled " + key);
        }
        return [candidate, selected];
      }));
}
