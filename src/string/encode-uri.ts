import { boundedStringBuiltin } from "../conversion/bounded-string";
import { createError } from "../error/Error";
import { ThrownValue } from "../types";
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

function encoder(operation: "encodeURI" | "encodeURIComponent", allowed: string) {
  return boundedStringBuiltin(operation, text => {
    const result = encode(text, allowed);
    return result === undefined ? ThrownValue(createError("URIError", ESString("URI malformed"))) : ESString(result);
  });
}

export const encodeURIGlobal = encoder("encodeURI", unescaped + reserved);
export const encodeURIComponentGlobal = encoder("encodeURIComponent", unescaped);
