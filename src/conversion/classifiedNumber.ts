import { readMember } from "../ASTResolvers";
import { bindNormal } from "../evaluate";
import { BranchResult } from "../execution-context/branches";
import { TExecutionContext } from "../execution-context/ExecutionContext";
import { readSymbolProtocol } from "../Object/symbol-protocol";
import { toPrimitiveSymbol } from "../Object/wellKnownSymbols";
import { Any, isESBoolean, isESNull, isESNumber, isESString, isUndefined } from "../types";
import { ordinaryNumberHint, toNumber } from "./toNumber";
import { withValue } from "./toString";

const primitive = (v: Any) => isESNumber(v) || isESString(v) || isUndefined(v) || isESNull(v) || isESBoolean(v);

// Opt-in ToNumber for built-ins requiring classified lookups and explicit
// stops for unsupported conversion hooks and primitive kinds.
export function classifiedNumber(value: Any, context: TExecutionContext,
  operation: string, boundary: (detail: string) => never): BranchResult {
  return withValue(value, context, (v, branch) => {
    if (primitive(v)) return toNumber(v, branch);
    if ((v as {type:string}).type !== "object" || (v as {stringData?: boolean}).stringData) {
      return boundary("exotic numeric conversion");
    }
    return bindNormal(readSymbolProtocol(v, toPrimitiveSymbol, branch, operation), (method, next) =>
      withValue(method, next, (hook, ready) => {
        if (!isUndefined(hook) && !isESNull(hook)) return boundary("custom primitive conversion");
        return ordinaryNumberHint(v, ready, (result, after) => {
          if (!primitive(result)) return boundary("unclassified numeric primitive");
          return toNumber(result, after);
        }, 0, (object, key, current) => readMember(object, key, current, { operation }));
      }));
  });
}
