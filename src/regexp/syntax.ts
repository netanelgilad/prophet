import { ExecutionBudgetError, UnsupportedAnalysisError } from "../execution-context/analysis-failure";

// regexpp's declarations use newer TypeScript syntax than this repository.
// This adapter exposes only the exact pinned validator API; no host RegExp runs.
const parser: {
  RegExpValidator: new (options: { ecmaVersion: number; strict: boolean }) => {
    validatePattern(source: string, start: number, end: number,
      flags: { unicode: boolean; unicodeSets: boolean }): void;
  };
  RegExpSyntaxError: new (...args: any[]) => Error;
} = require("@eslint-community/regexpp");

export function validRegExpFlags(flags: string): boolean {
  if (flags.length > 8) return false;
  const seen = new Set<string>();
  for (const flag of flags) {
    if (!"dgimsuvy".includes(flag) || seen.has(flag)) return false;
    seen.add(flag);
  }
  return !(seen.has("u") && seen.has("v"));
}

// Conservative admission precedes the recursive validator. Counting raw opening
// markers bounds actual group/set depth even inside escaped or class text. Raw
// named prefixes cannot hide behind legacy '[' or nested v-class parsing. False
// stops on literals/sequential groups remain explicit implementation boundaries.
export function validateRegExpPattern(pattern: string, flags: string): boolean {
  if (pattern.length > 512) throw new ExecutionBudgetError("RegExp construction exceeds 512 UTF-16 source units");
  let openings = 0, names = 0, decimal = 0;
  for (let index = 0; index < pattern.length; index++) {
    const digit = pattern.charCodeAt(index) - 48;
    if (digit >= 0 && digit <= 9) {
      // V8 saturates huge quantifier bounds while regexpp compares them. Keep
      // all admitted raw decimal runs below that divergence, including names,
      // literals and escapes; leading zeroes do not enlarge the numeric value.
      if (decimal > 214748364 || decimal === 214748364 && digit > 7) {
        throw new UnsupportedAnalysisError("RegExp construction raw decimal run exceeds 2147483647");
      }
      decimal = decimal * 10 + digit;
    } else decimal = 0;
    if ((pattern[index] === "(" || pattern[index] === "[") && ++openings > 32) {
      throw new ExecutionBudgetError("RegExp construction exceeds 32 raw opening markers");
    }
    if (pattern[index] === "(" && pattern[index + 1] === "?" && pattern[index + 2] === "<" &&
        pattern[index + 3] !== "=" && pattern[index + 3] !== "!" && ++names > 1) {
      throw new UnsupportedAnalysisError("RegExp construction with multiple potential named captures is not yet supported");
    }
  }
  try {
    new parser.RegExpValidator({ ecmaVersion: 2025, strict: false }).validatePattern(pattern, 0, pattern.length,
      { unicode: flags.includes("u"), unicodeSets: flags.includes("v") });
    return true;
  } catch (error) {
    if (error instanceof parser.RegExpSyntaxError) return false;
    throw error;
  }
}
