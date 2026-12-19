import { ESBuiltinFunction } from "../Function/Function";
import { ESString, TESString } from "./String";
import { Any, ESNumber, isESNull, isUndefined, ThrownValue, Undefined } from "../types";
import { isObjectValue, ordinaryStringHint, toString, withValue } from "../conversion/toString";
import { bindNormal } from "../evaluate";
import { BranchResult } from "../execution-context/branches";
import { TExecutionContext } from "../execution-context/ExecutionContext";
import { ExecutionBudgetError, markUnsupportedBoundaryObject, UnsupportedAnalysisError } from "../execution-context/analysis-failure";
import { readSymbolProtocol } from "../Object/symbol-protocol";
import { toPrimitiveSymbol } from "../Object/wellKnownSymbols";
import { createError } from "../error/Error";
import { readMember } from "../ASTResolvers";

type Decoder = "decodeURI" | "decodeURIComponent";

function convert(input: Any, context: TExecutionContext, operation: Decoder): BranchResult {
  return withValue(input, context, (value, branch) => {
    if (!["undefined", "null", "number", "boolean", "string", "object"].includes((value as { type: string }).type)) {
      throw new UnsupportedAnalysisError(operation + " array/function or exotic operand conversion is not yet supported");
    }
    if (!isObjectValue(value)) return toString(value, branch);
    return bindNormal(readSymbolProtocol(value, toPrimitiveSymbol, branch, operation + " symbol"), (method, after) =>
      withValue(method, after, (hook, ready) => {
        if (!isUndefined(hook) && !isESNull(hook)) {
          throw new UnsupportedAnalysisError(operation + " custom Symbol.toPrimitive conversion is not yet supported");
        }
        // A guest method can return a branch-dependent primitive. Reapply
        // admission before ToString so an unclassified exit keeps its peers.
        return ordinaryStringHint(value, ready, (primitive, current) => convert(primitive, current, operation), 0,
          (object, key, current) => readMember(object, key, current, { operation: operation + " ordinary" }));
      }));
  });
}

// A malformed encoding is a guest URIError. The decoder returns undefined for
// that case, avoiding host exceptions or replacement characters. Raw UTF-16
// units (even lone surrogates) are copied; only percent-encoded bytes use UTF-8.
function decode(text: string, reserved: string): string | undefined {
  const hex = (code: number): number => code >= 48 && code <= 57 ? code - 48 :
    code >= 65 && code <= 70 ? code - 55 : code >= 97 && code <= 102 ? code - 87 : -1;
  const byte = (position: number): number => {
    if (position + 2 >= text.length || text.charCodeAt(position) !== 37) return -1;
    const high = hex(text.charCodeAt(position + 1)), low = hex(text.charCodeAt(position + 2));
    return high < 0 || low < 0 ? -1 : high * 16 + low;
  };
  const output: string[] = [];
  for (let position = 0; position < text.length;) {
    if (text.charCodeAt(position) !== 37) { output.push(text[position++]); continue; }
    const first = byte(position);
    if (first < 0) return undefined;
    if (first < 128) {
      const character = String.fromCharCode(first);
      output.push(reserved.includes(character) ? text.slice(position, position + 3) : character);
      position += 3;
      continue;
    }
    const width = first >= 194 && first <= 223 ? 2 : first >= 224 && first <= 239 ? 3 :
      first >= 240 && first <= 244 ? 4 : 0;
    if (!width) return undefined;
    let scalar = first % (1 << (7 - width));
    for (let offset = 1; offset < width; offset++) {
      const continuation = byte(position + offset * 3);
      if (continuation < 128 || continuation > 191) return undefined;
      scalar = scalar * 64 + continuation - 128;
    }
    if (scalar < (width === 2 ? 128 : width === 3 ? 2048 : 65536) || scalar > 0x10ffff ||
        (scalar >= 0xd800 && scalar <= 0xdfff)) return undefined;
    if (scalar <= 0xffff) output.push(String.fromCharCode(scalar));
    else {
      const pair = scalar - 0x10000;
      output.push(String.fromCharCode(0xd800 + Math.floor(pair / 1024), 0xdc00 + pair % 1024));
    }
    position += width * 3;
  }
  return output.join("");
}

function decoder(operation: Decoder, reserved: string) {
  return markUnsupportedBoundaryObject(Object.assign(ESBuiltinFunction(function*(_self, args, context) {
    return bindNormal(convert(args.length ? args[0] : Undefined, context, operation), (converted, after) =>
      withValue(converted, after, (value, ready) => {
        const text = (value as TESString).value;
        if (typeof text !== "string") throw new UnsupportedAnalysisError(operation + " open symbolic or legacy chunk input is not yet supported");
        // Conversion happens first. Cap before any scan or output allocation;
        // decoder work and output storage are linear in the admitted input.
        if (text.length > 65536) throw new ExecutionBudgetError(operation + " input exceeds 65536 UTF-16 units");
        const decoded = decode(text, reserved);
        return [decoded === undefined ? ThrownValue(createError("URIError", ESString("URI malformed"))) : ESString(decoded), ready];
      }));
  }), {
    properties: { name: ESString(operation), length: ESNumber(1) },
    unknownProperties: operation + " metadata",
    modeledInheritedProperties: ["call", "prototype"],
    unmodeledOwnPropertyInspection: operation + " descriptors",
    unmodeledPropertyReads: ["caller", "arguments"],
    unmodeledPropertyWrites: ["name", "length", "call", "prototype", "caller", "arguments"]
  }));
}

export const decodeURIGlobal = decoder("decodeURI", ";/?:@&=+$,#");
export const decodeURIComponentGlobal = decoder("decodeURIComponent", "");
