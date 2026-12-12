import { Any, isESNumber, isESString, isESBoolean, isESNull, isUndefined } from "../types";
import { TESString } from "../string/String";
import { TExecutionContext } from "../execution-context/ExecutionContext";
import { BranchResult } from "../execution-context/branches";
import { bindNormal } from "../evaluate";
import { toString, withValue } from "../conversion/toString";
import { ordinaryNumberHint, toNumber } from "../conversion/toNumber";
import { readSymbolProtocol } from "../Object/symbol-protocol";
import { toPrimitiveSymbol } from "../Object/wellKnownSymbols";
import { UnsupportedAnalysisError } from "../execution-context/analysis-failure";
import { concatenateStrings } from "../string/concat";
import { plus } from "../operators";
import { readMember } from "../ASTResolvers";

function primitive(value: Any): boolean {
  return isESNumber(value) || isESString(value) || isESBoolean(value) || isUndefined(value) || isESNull(value);
}

function defaultPrimitive(value: Any, context: TExecutionContext): BranchResult {
  return withValue(value, context, (input, branch) => {
    if (primitive(input)) return [input, branch];
    if ((input as {type:string}).type !== "object" || (input as {stringData?:boolean}).stringData) {
      throw new UnsupportedAnalysisError("Addition primitive conversion for this value kind is not yet supported");
    }
    return bindNormal(readSymbolProtocol(input, toPrimitiveSymbol, branch, "Addition primitive-hook"), (hook, after) => withValue(hook, after, (method, ready) => {
      if (!isUndefined(method) && !isESNull(method)) {
        throw new UnsupportedAnalysisError("Addition custom Symbol.toPrimitive conversion is not yet supported");
      }
      return ordinaryNumberHint(input, ready, (result, final) => {
        if (!primitive(result)) throw new UnsupportedAnalysisError("Addition conversion returned an unsupported primitive kind");
        return [result, final];
      }, 0, (object, name, afterRead) => readMember(object, name, afterRead, { operation: "Addition conversion method" }));
    }));
  });
}

export function addValues(left: Any, right: Any, context: TExecutionContext): BranchResult {
  // Keep the established pure numeric lifting/solver path intact. It can carry
  // recursive numeric choices without introducing effectful branch contexts.
  if (isESNumber(left) && isESNumber(right)) return [plus(left, right, context), context];
  return bindNormal(defaultPrimitive(left, context), (a, afterLeft) =>
    bindNormal(defaultPrimitive(right, afterLeft), (rightPrimitive, afterRight) =>
      withValue(a, afterRight, (a, selectedLeft) => withValue(rightPrimitive, selectedLeft, (b, ready) => {
      // Both ToPrimitive operations finish before the dispatch decision. In
      // particular, a left string never changes the right object's hint.
      if (isESString(a) || isESString(b)) return bindNormal(toString(a, ready), (x, afterX) =>
        bindNormal(toString(b, afterX), (y, afterY) => [concatenateStrings(x as TESString, y as TESString), afterY]));
      return bindNormal(toNumber(a, ready), (x, afterX) =>
        bindNormal(toNumber(b, afterX), (y, afterY) => [plus(x, y, afterY), afterY]));
    }))));
}
