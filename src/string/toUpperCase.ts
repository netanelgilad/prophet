import { readMember } from "../ASTResolvers";
import { ordinaryStringHint, toString, withValue } from "../conversion/toString";
import { createError } from "../error/Error";
import { bindNormal } from "../evaluate";
import { ExecutionBudgetError, UnsupportedAnalysisError } from "../execution-context/analysis-failure";
import { BranchResult } from "../execution-context/branches";
import { TExecutionContext } from "../execution-context/ExecutionContext";
import { readSymbolProtocol } from "../Object/symbol-protocol";
import { toPrimitiveSymbol } from "../Object/wellKnownSymbols";
import { Any, FunctionImplementation, isESBoolean, isESNull, isESNumber, isESString, isUndefined, ThrownValue } from "../types";
import { ESString, getStringPrototype } from "./String";
import { maximumUppercaseExpansion, uppercaseMappings } from "./unicode-uppercase-data";

const mappings = new Map(uppercaseMappings);
const maxInput = 65536;
const maxOutput = maxInput * maximumUppercaseExpansion;

// Unicode 17 has no context-sensitive default uppercase changes. The only
// non-locale condition, Final_Sigma, affects lowercase alone. Iterate code
// points while retaining unpaired surrogates and limiting UTF-16 storage.
function uppercase(text: string) {
  if (text.length > maxInput) throw new ExecutionBudgetError("String.toUpperCase input exceeds 65536 UTF-16 units");
  const output: string[] = [];
  let units = 0;
  for (const character of text) {
    const mapped = mappings.get(character.codePointAt(0)!);
    const piece = mapped === undefined ? character : mapped;
    units += piece.length;
    if (units > maxOutput) throw new ExecutionBudgetError("String.toUpperCase output exceeds 196608 UTF-16 units");
    output.push(piece);
  }
  return output.join("");
}

function finish(primitive: Any, context: TExecutionContext): BranchResult {
  if (!isESString(primitive) && !isESBoolean(primitive) && !isESNumber(primitive) &&
      !isESNull(primitive) && !isUndefined(primitive)) {
    throw new UnsupportedAnalysisError("String.toUpperCase unclassified primitive");
  }
  return bindNormal(toString(primitive, context), (value, after) =>
    withValue(value, after, (text, ready) => {
      if (!isESString(text) || typeof text.value !== "string") {
        throw new UnsupportedAnalysisError("String.toUpperCase open or segmented input");
      }
      return [ESString(uppercase(text.value)), ready];
    }));
}

// https://tc39.es/ecma262/2025/multipage/text-processing.html#sec-string.prototype.touppercase
export const stringToUpperCase: FunctionImplementation = function*(self, _args, context) {
  return withValue(self, context, (receiver, branch) => {
    if (isESNull(receiver) || isUndefined(receiver)) return [ThrownValue(createError(
      "TypeError", ESString("String.prototype.toUpperCase called on null or undefined"))), branch];
    if ((receiver as {type:string}).type !== "object") return finish(receiver, branch);
    if ((receiver as {stringData?:boolean}).stringData && receiver !== getStringPrototype()) {
      throw new UnsupportedAnalysisError("String.toUpperCase exotic string receiver");
    }
    return bindNormal(readSymbolProtocol(receiver, toPrimitiveSymbol, branch, "String.toUpperCase"), (method, after) =>
      withValue(method, after, (hook, ready) => {
        if (!isUndefined(hook) && !isESNull(hook)) {
          throw new UnsupportedAnalysisError("String.toUpperCase custom primitive conversion");
        }
        return ordinaryStringHint(receiver, ready, finish, 0, (object, key, current) =>
          readMember(object, key, current, { operation: "String.toUpperCase" }));
      }));
  });
};
