import { stringUnit } from "../ASTResolvers";
import { classifiedMethod, classifiedNumber } from "../conversion/classifiedNumber";
import { ordinaryStringHint, toString, withValue } from "../conversion/toString";
import { createError } from "../error/Error";
import { bindNormal } from "../evaluate";
import { ExecutionBudgetError, UnsupportedAnalysisError } from "../execution-context/analysis-failure";
import { BranchResult } from "../execution-context/branches";
import { TExecutionContext } from "../execution-context/ExecutionContext";
import { readSymbolProtocol } from "../Object/symbol-protocol";
import { toPrimitiveSymbol } from "../Object/wellKnownSymbols";
import { Any, FunctionImplementation, isESBoolean, isESNull, isESNumber, isESString, isUndefined, ThrownValue, Undefined } from "../types";
import { ESString, getStringPrototype } from "./String";

const operation = "String.prototype.charAt";
function unsupported(detail: string): never {
  throw new UnsupportedAnalysisError(operation + " " + detail);
}

function primitive(value: Any, context: TExecutionContext): BranchResult {
  if (!isESString(value) && !isESBoolean(value) && !isESNumber(value) && !isESNull(value) && !isUndefined(value)) {
    return unsupported("unclassified string conversion");
  }
  return toString(value, context);
}

function receiverString(receiver: Any, context: TExecutionContext): BranchResult {
  if ((receiver as {type:string}).type !== "object") return primitive(receiver, context);
  if ((receiver as {stringData?:boolean}).stringData && receiver !== getStringPrototype()) {
    return unsupported("exotic string receiver");
  }
  return bindNormal(readSymbolProtocol(receiver, toPrimitiveSymbol, context, operation), (method, after) =>
    withValue(method, after, (hook, ready) => {
      if (!isUndefined(hook) && !isESNull(hook)) return unsupported("custom primitive conversion");
      return ordinaryStringHint(receiver, ready, primitive, 0, classifiedMethod(operation, unsupported));
    }));
}

// ECMA-262 String.prototype.charAt. Convert the position even on empty or
// unknown text, then select one UTF-16 unit without consulting inherited keys.
let activeCalls = 0;
export const stringCharAt: FunctionImplementation = function*(self, args, context) {
  if (activeCalls >= 16) throw new ExecutionBudgetError(operation + " exceeds 16 nested calls");
  activeCalls++;
  try {
    return withValue(self, context, (receiver, branch) => {
      if (isESNull(receiver) || isUndefined(receiver)) return [ThrownValue(createError(
        "TypeError", ESString(operation + " called on null or undefined"))), branch];
      return bindNormal(receiverString(receiver, branch), (converted, afterReceiver) =>
        bindNormal(classifiedNumber(args[0] || Undefined, afterReceiver, operation, unsupported), (pos, afterPos) =>
          withValue(converted, afterPos, (text, selected) =>
            withValue(pos, selected, (number, ready) => {
              if (!isESString(text) || !isESNumber(number)) return unsupported("unclassified operands");
              if (text.value === "") return [ESString(""), ready];
              if (typeof number.value !== "number") return unsupported("open position");
              const index = Math.trunc(number.value) || 0;
              if (index < 0 || index >= Number.MAX_SAFE_INTEGER) return [ESString(""), ready];
              return [stringUnit(text, index) || ESString(""), ready];
            }))));
    });
  } finally {
    activeCalls--;
  }
};
