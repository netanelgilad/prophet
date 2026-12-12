import { intrinsicExecLayout } from "../regexp/exec";
import { Any, FunctionImplementation, isESBoolean, isESNull, isESNumber, isESString, isUndefined, Undefined, WithProperties } from "../types";
import { ExecutionBudgetError, UnsupportedAnalysisError } from "../execution-context/analysis-failure";
import { TESString, ESString } from "./String";
import { Array as ESArray } from "../array/Array";
import { TExecutionContext } from "../execution-context/ExecutionContext";
import { BranchResult } from "../execution-context/branches";
import { getProperties } from "../execution-context/Heap";
import { toString, withValue } from "../conversion/toString";
import { toNumber } from "../conversion/toNumber";
import { bindNormal } from "../evaluate";
import { orderedCaptureMatcher } from "../regexp/matcher";
import { ordinaryRegExpName, isRegExp, hasIntrinsicRegExpPrototype, TESRegExp } from "../regexp/RegExp";
import { getRegExpConstructor } from "../regexp/constructor";
import { matchSymbol } from "../Object/wellKnownSymbols";

function unsupported(detail: string): never {
  throw new UnsupportedAnalysisError("String.split does not yet support " + detail);
}

// Trusted intrinsic @@split, flags and species are private. Only admit
// the original layout. Do not consult (or coerce) the caller's lastIndex.
function checkSplitter(re: TESRegExp, context: TExecutionContext) {
  const proto = re.prototype as WithProperties;
  const ctor = getRegExpConstructor();
  if (!hasIntrinsicRegExpPrototype(re) || re.propertyAccess || proto.propertyAccess || ctor.propertyAccess ||
      re.unmodeledPrototype || re.unmodeledPropertyReads || proto.unmodeledPropertyReads || ctor.unmodeledPropertyReads ||
      re.wellKnownSymbols || ctor.wellKnownSymbols || !proto.wellKnownSymbols ||
      proto.wellKnownSymbols.size !== 1 || !proto.wellKnownSymbols.has(matchSymbol) ||
      getProperties(ctor, context).prototype !== proto || getProperties(proto, context)["constructor"] !== ctor ||
      Object.keys(getProperties(re, context)).some(key => key !== "lastIndex" && !ordinaryRegExpName(key)) ||
      !intrinsicExecLayout(proto, context)) {
    return unsupported("custom RegExp dispatch or layout");
  }
  for (const flag of re.regexpData.originalFlags) {
    if (!"giy".includes(flag)) return unsupported("RegExp flags other than g, i and y");
  }
}

// https://tc39.es/ecma262/2025/multipage/text-processing.html#sec-regexp.prototype-@@split
function regexpParts(input: string, re: TESRegExp, limit: number) {
  const { originalSource, originalFlags } = re.regexpData;
  const match = orderedCaptureMatcher(originalSource, input, originalFlags.includes("i"));
  if (!input.length) return match(0) === undefined ? [""] : [];
  const parts: (string | undefined)[] = [];
  const append = (piece: string | undefined) => {
    if (parts.length >= 16384) throw new ExecutionBudgetError("String.split exceeds 16384 RegExp pieces");
    parts.push(piece);
    return parts.length === limit;
  };
  let previous = 0, position = 0;
  while (position < input.length) {
    const result = match(position);
    // Empty matches at the previous cut cannot add a piece. Unicode mode
    // is excluded, so AdvanceStringIndex always consumes one code unit.
    if (!result || result.end === previous) { position++; continue; }
    if (append(input.slice(previous, position))) return parts;
    for (const capture of result.captures) if (append(capture)) return parts;
    previous = position = result.end;
  }
  append(input.slice(previous));
  return parts;
}

function withLimit(value: Any, context: TExecutionContext,
  next: (limit: number, context: TExecutionContext) => BranchResult): BranchResult {
  return withValue(value, context, (input, branch) => {
    if (isUndefined(input)) return next(0xffffffff, branch);
    if (!isESNumber(input) && !isESBoolean(input) && !isESNull(input) && !isESString(input)) {
      return unsupported("object or unclassified limits");
    }
    if (isESString(input) && typeof input.value === "string" && input.value.length > 65536) {
      throw new ExecutionBudgetError("String.split limit exceeds 65536 UTF-16 units");
    }
    return bindNormal(toNumber(input, branch), (number, after) =>
      withValue(number, after, (n, ready) => isESNumber(n) && typeof n.value === "number"
        ? next(n.value >>> 0, ready) : unsupported("open limits")));
  });
}

function withSeparator(value: Any, context: TExecutionContext,
  next: (separator: TESRegExp | string | undefined, context: TExecutionContext) => BranchResult): BranchResult {
  return withValue(value, context, (input, branch) => {
    if (isUndefined(input)) return next(undefined, branch);
    if (isRegExp(input)) {
      checkSplitter(input, branch);
      return next(input, branch);
    }
    if (!isESNumber(input) && !isESBoolean(input) && !isESNull(input) && !isESString(input)) {
      return unsupported("unclassified separators");
    }
    return bindNormal(toString(input, branch), (string, after) =>
      withValue(string, after, (s, ready) => isESString(s) && typeof s.value === "string"
        ? next(s.value, ready) : unsupported("open separators")));
  });
}

export const split: FunctionImplementation<TESString> = function*(self, args, context) {
  return withValue(self, context, (receiver, branch) => {
    if (!isESString(receiver)) return unsupported("non-string receivers");
    const text = receiver.value;
    return withSeparator(args[0] || Undefined, branch, (separator, after) =>
      withLimit(args[1] || Undefined, after, (limit, ready) => {
        if (typeof text !== "string") {
          // Preserve legacy segmented character splitting only. A separator
          // spanning segment boundaries cannot be processed independently.
          if (text && separator === "" && limit === 0xffffffff) {
            let remaining = 65536;
            return [ESArray(text.map(part => {
              if (--remaining < 0 || typeof part.value === "string" && (remaining -= part.value.length) < 0) {
                throw new ExecutionBudgetError("String.split segmented operand exceeds 65536 units");
              }
              return typeof part.value === "string"
                ? ESArray(part.value.split("").map(c => ESString(c)), "elements") : ESArray();
            }), "segments"), ready];
          }
          return unsupported("open input strings");
        }
        if (text.length > 65536 || typeof separator === "string" && separator.length > 65536) {
          throw new ExecutionBudgetError("String.split operand exceeds 65536 UTF-16 units");
        }
        const pieces: (string | undefined)[] = !limit ? [] : separator === undefined ? [text] :
          typeof separator === "string" ? text.split(separator, limit) : regexpParts(text, separator, limit);
        return [ESArray<Any>(pieces.map(piece => piece === undefined ? Undefined : ESString(piece)), "elements"), ready];
      }));
  });
};
