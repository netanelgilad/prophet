import { invoke } from "../ASTResolvers";
import { isObjectValue, withValue } from "../conversion/toString";
import { createError } from "../error/Error";
import { bindNormal } from "../evaluate";
import { ExecutionBudgetError, UnsupportedAnalysisError } from "../execution-context/analysis-failure";
import { BranchResult } from "../execution-context/branches";
import { TExecutionContext } from "../execution-context/ExecutionContext";
import { prototypeOf } from "../Object/prototype";
import { matchSymbol } from "../Object/wellKnownSymbols";
import { readRegExpSymbol, withoutRegExpPrimitive } from "../regexp/protocol";
import { createRegExpLiteral } from "../regexp/RegExp";
import { validateRegExpPattern } from "../regexp/syntax";
import { Any, FunctionBinding, isESBoolean, isESNull, isESNumber, isESString, isUndefined, ThrownValue, Undefined } from "../types";
import { ESString } from "./String";

function unsupported(reason: string): never {
  throw new UnsupportedAnalysisError("String.prototype.match " + reason);
}

function dispatch(pattern: Any, receiver: Any, context: TExecutionContext, fallback?: (context: TExecutionContext) => BranchResult): BranchResult {
  const holder = isObjectValue(pattern) ? pattern : prototypeOf(pattern, context);
  if (isESNull(holder) && fallback) return fallback(context);
  return bindNormal(readRegExpSymbol(holder, matchSymbol, context), (method, after) =>
    withValue(method, after, (hook, ready) => {
      if (fallback && (isUndefined(hook) || isESNull(hook))) return fallback(ready);
      if ((hook as FunctionBinding).function) return invoke(hook, [receiver], ready, pattern);
      if ((hook as {type:string}).type === "function" ||
          !isObjectValue(hook) && !isESString(hook) && !isESNumber(hook) && !isESBoolean(hook)) {
        return unsupported("unclassified Symbol.match hook");
      }
      return [ThrownValue(createError("TypeError", ESString())), ready];
    }));
}

// RegExpCreate(pattern, undefined) converts the original pattern after the
// receiver. It does not call a replaced global RegExp or reuse the pattern.
function create(receiver: Any, pattern: Any, context: TExecutionContext): BranchResult {
  return bindNormal(withoutRegExpPrimitive(receiver, context, "string", "String.match"), (input, after) =>
    bindNormal(withoutRegExpPrimitive(isUndefined(pattern) ? ESString("") : pattern, after, "string", "String.match"), (value, converted) =>
      withValue(value, converted, (source, final) => {
        if (!isESString(source) || typeof source.value !== "string") return unsupported("open pattern");
        if (!validateRegExpPattern(source.value, "")) return [ThrownValue(createError("SyntaxError", ESString())), final];
        return dispatch(createRegExpLiteral(source.value, ""), input, final);
      })));
}

let active = 0;
// String.prototype may capture this implementation during a circular import.
export function* stringMatch(self: Any, args: Any[], context: TExecutionContext) {
  if (active >= 16) throw new ExecutionBudgetError("String.prototype.match exceeds 16 nested calls");
  active++;
  try {
    return withValue(self, context, (receiver, branch) => {
      if (isESNull(receiver) || isUndefined(receiver)) return [ThrownValue(createError("TypeError", ESString())), branch];
      return withValue(args[0] || Undefined, branch, (pattern, ready) => {
        if (isUndefined(pattern) || isESNull(pattern)) return create(receiver, pattern, ready);
        if (!isObjectValue(pattern) && !isESString(pattern) && !isESBoolean(pattern) && !isESNumber(pattern)) {
          return unsupported("unclassified pattern");
        }
        return dispatch(pattern, receiver, ready, after => create(receiver, pattern, after));
      });
    });
  } finally {
    active--;
  }
}
