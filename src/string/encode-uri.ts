import { classifiedMethod } from "../conversion/classifiedNumber";
import { ordinaryStringHint, toString, withValue } from "../conversion/toString";
import { createError } from "../error/Error";
import { bindNormal } from "../evaluate";
import { ExecutionBudgetError, markUnsupportedBoundaryObject, UnsupportedAnalysisError } from "../execution-context/analysis-failure";
import { BranchResult, evaluateBranches } from "../execution-context/branches";
import { TExecutionContext } from "../execution-context/ExecutionContext";
import { ESBuiltinFunction } from "../Function/Function";
import { checkCreationChain } from "../Object/prototype";
import { symbolDescription } from "../Object/symbol-value";
import { readSymbolProtocol } from "../Object/symbol-protocol";
import { toPrimitiveSymbol } from "../Object/wellKnownSymbols";
import { choiceOf } from "../symbolic";
import { Any, ESNumber, isESBoolean, isESNull, isESNumber, isESString, isUndefined, ThrownValue, Undefined } from "../types";
import { ESString } from "./String";

const hex = "0123456789ABCDEF";
const unescaped = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_.!~*'()";
const reserved = ";/?:@&=+$,#";

// ECMA-262 Encode. A valid pair contributes one scalar and four UTF-8 bytes.
// A lone surrogate stays visible during iteration, unlike replacement-based
// UTF-8 conversions. Each input code unit contributes at most nine characters.
function encode(text: string, allowed: string): string | undefined {
  const output: string[] = [];
  function byte(n: number) {
    output.push("%" + hex[n >> 4] + hex[n & 15]);
  }
  for (const character of text) {
    const point = character.codePointAt(0)!;
    if (point >= 0xd800 && point <= 0xdfff) return undefined;
    if (point < 0x80) {
      if (allowed.includes(character)) output.push(character);
      else byte(point);
    } else {
      if (point < 0x800) byte(0xc0 | (point >> 6));
      else {
        if (point < 0x10000) byte(0xe0 | (point >> 12));
        else {
          byte(0xf0 | (point >> 18));
          byte(0x80 | ((point >> 12) & 0x3f));
        }
        byte(0x80 | ((point >> 6) & 0x3f));
      }
      byte(0x80 | (point & 0x3f));
    }
  }
  return output.join("");
}

let active = 0;
function encoder(operation: "encodeURI" | "encodeURIComponent", allowed: string) {
  function unsupported(detail: string): never {
    throw new UnsupportedAnalysisError(operation + " " + detail);
  }
  const method = ESBuiltinFunction(function*(_self, args, context) {
    if (active >= 16) throw new ExecutionBudgetError(operation + " exceeds 16 nested conversions");
    active++;
    try {
      let remaining = 256;
      function finish(input: Any, branch: TExecutionContext): BranchResult {
        if (!isESString(input) && !isESNumber(input) && !isESBoolean(input) &&
            !isESNull(input) && !isUndefined(input) && symbolDescription(input) === undefined) {
          return unsupported("unclassified primitive conversion");
        }
        return bindNormal(toString(input, branch), (converted, after) =>
          withValue(converted, after, (value, ready) => {
            if (!isESString(value) || typeof value.value !== "string") return unsupported("open or segmented input");
            if (value.value.length > 65536) throw new ExecutionBudgetError(operation + " input exceeds 65536 UTF-16 units");
            const result = encode(value.value, allowed);
            return [result === undefined ? ThrownValue(createError("URIError", ESString("URI malformed"))) : ESString(result), ready];
          }));
      }
      function inspect(value: Any, branch: TExecutionContext, depth: number): BranchResult {
        if (--remaining < 0 || depth > 16) throw new ExecutionBudgetError(operation + " exceeds finite choice budget");
        const choice = choiceOf(value);
        if (choice) return evaluateBranches(choice.condition, branch,
          yes => inspect(choice.consequent, yes, depth + 1),
          no => inspect(choice.alternate, no, depth + 1));
        if ((value as {type: string}).type !== "object") return finish(value, branch);
        if ((value as {stringData?: boolean}).stringData) return unsupported("exotic string receiver");
        checkCreationChain(value, branch, false, operation);
        return bindNormal(readSymbolProtocol(value, toPrimitiveSymbol, branch, operation), (method, after) =>
          withValue(method, after, (hook, ready) => {
            if (!isUndefined(hook) && !isESNull(hook)) return unsupported("custom primitive conversion");
            return ordinaryStringHint(value, ready, finish, 0, classifiedMethod(operation, unsupported));
          }));
      }
      return inspect(args[0] || Undefined, context, 0);
    } finally {
      active--;
    }
  });
  Object.assign(method.properties, {name: ESString(operation), length: ESNumber(1)});
  return markUnsupportedBoundaryObject(Object.assign(method, {
    unknownProperties: operation + " metadata",
    modeledInheritedProperties: ["call", "apply", "prototype"],
    unmodeledOwnPropertyInspection: operation + " descriptors",
    unmodeledPropertyReads: ["caller", "arguments"],
    unmodeledPropertyWrites: ["name", "length", "call", "apply", "prototype", "caller", "arguments"]
  }));
}

export const encodeURIGlobal = encoder("encodeURI", unescaped + reserved);
export const encodeURIComponentGlobal = encoder("encodeURIComponent", unescaped);
