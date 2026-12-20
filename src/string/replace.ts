import { intrinsicExecLayout } from "../regexp/exec";
import { Any, FunctionImplementation, isESNull, isESString, isUndefined, ThrownValue, Undefined, WithProperties, ESNumber } from "../types";
import { ESString, TESString } from "./String";
import { bindNormal } from "../evaluate";
import { isObjectValue, ordinaryStringHint, toString, withValue } from "../conversion/toString";
import { readWellKnownSymbol, toPrimitiveSymbol, replaceSymbol } from "../Object/wellKnownSymbols";
import { readSymbolProtocol } from "../Object/symbol-protocol";
import { createError } from "../error/Error";
import { toNumber } from "../conversion/toNumber";
import { getObjectPrototype, prototypeOf } from "../Object/prototype";
import { getProperties, writeProperty } from "../execution-context/Heap";
import { BranchResult } from "../execution-context/branches";
import { TExecutionContext } from "../execution-context/ExecutionContext";
import { ExecutionBudgetError, UnsupportedAnalysisError, withAnalysisFailureContext } from "../execution-context/analysis-failure";
import { ordinaryRegExpName, isRegExp, hasIntrinsicRegExpPrototype, TESRegExp } from "../regexp/RegExp";
import { invoke, readMember } from "../ASTResolvers";
import { matches, orderedCaptureMatcher } from "../regexp/matcher";


// GetSubstitution for string searches and numbered captures. Without groups, $n and
// $<name> are literal text; $$ escapes a dollar, $& is the matched string,
// $` the preceding text and $' the following text.
type Captures = ReadonlyArray<string | undefined>;
type Span = [number, number, Captures];

function substituteStringPattern(replacement: string, text: string, position: number, matched: string, captures: Captures = []): string {
  let result = "";
  const append = (piece: string) => {
    if (result.length + piece.length > 65536) throw new ExecutionBudgetError("String.replace result exceeds 65536 UTF-16 units");
    result += piece;
  };
  for (let index = 0; index < replacement.length; index++) {
    const char = replacement[index];
    if (char !== "$" || index + 1 >= replacement.length) { append(char); continue; }
    const next = replacement[index + 1];
    if (next === "$") { append("$"); index++; continue; }
    if (next === "&") { append(matched); index++; continue; }
    if (next === "\u0060") { append(text.slice(0, position)); index++; continue; }
    if (next === "'") { append(text.slice(position + matched.length)); index++; continue; }
    // GetSubstitution prefers a valid pair of digits and falls back
    // to a single group. $0 alone is literal, while $01 may select 1.
    if (next >= "0" && next <= "9") {
      const extra = replacement[index + 2];
      const pair = extra >= "0" && extra <= "9" ? Number(next + extra) : 0;
      const usePair = pair > 0 && pair <= captures.length;
      const group = usePair ? pair : Number(next);
      if (group > 0 && group <= captures.length) {
        append(captures[group - 1] || "");
        index += usePair ? 2 : 1;
        continue;
      }
    }
    append(char);
  }
  return result;
}

export const stringReplace: FunctionImplementation = function*(self, args, context) {
  return withValue(self, context, (receiver, branch) => {
    // RequireObjectCoercible precedes ToString; nullish values are guest errors.
    if (isESNull(receiver) || isUndefined(receiver)) return [ThrownValue(createError(
      "TypeError", ESString("String.prototype.replace called on null or undefined"))), branch];
    const preflightSearch = (search: Any, ready: TExecutionContext, proceed: (context: TExecutionContext) => BranchResult): BranchResult => {
      if (isESNull(search) || isUndefined(search)) return proceed(ready);
      const visit = (holder: Any, current: TExecutionContext, seen: Any[]): BranchResult => {
        if (isESNull(holder)) return proceed(current);
        if (seen.length >= 256) throw new ExecutionBudgetError("String.replace symbol lookup exceeds 256 prototype objects");
        if (seen.includes(holder)) throw new UnsupportedAnalysisError("Cyclic String.replace symbol lookup is not yet supported");
        const model = holder as WithProperties;
        if (model.wellKnownSymbols && model.wellKnownSymbols.has(replaceSymbol)) throw new UnsupportedAnalysisError("String.replace custom Symbol.replace dispatch is not yet supported");
        const absent = model.knownAbsentOwnSymbols && model.knownAbsentOwnSymbols.includes(replaceSymbol);
        if (model.propertyAccess || model.unmodeledPrototype ||
            model.unknownProperties && !isRegExp(search) && !(absent && model.modeledPrototype)) {
          throw new UnsupportedAnalysisError("String.replace unknown Symbol.replace dispatch is not yet supported");
        }
        return withValue(prototypeOf(holder, current), current, (parent, after) =>
          visit(parent, after, seen.concat([holder])));
      };
      return visit(search, ready, []);
    };
    const kind = (receiver as {type: string}).type;
    if (kind === "array" || kind === "function") {
      throw new UnsupportedAnalysisError("String.replace array/function receiver conversion is not yet supported");
    }
    const convert = (ready: TExecutionContext): BranchResult =>
      bindNormal(toString(receiver, ready), (string, afterString) =>
        withValue(string, afterString, (textValue, afterText) => {
          const text = (textValue as TESString).value;
          if (typeof text !== "string") {
            throw new UnsupportedAnalysisError("String.replace open symbolic or legacy chunk input is not yet supported");
          }
          return withValue(args.length ? args[0] : Undefined, afterText, (search, afterSearch) => {
            // Bounded string slice: a concrete string search value replaces the
            // first literal occurrence, with the bounded GetSubstitution forms
            // ($$, $&, $`, $'); $n/$< stay literal without capture groups.
            // Literal searches accept a string or a callback with no capture arguments.
            if (isESString(search) && typeof search.value === "string") {
              const searchString = search.value;
              if (text.length > 65536 || searchString.length > 65536) throw new ExecutionBudgetError("String.replace operand exceeds 65536 UTF-16 units");
              return withValue(args.length > 1 ? args[1] : Undefined, afterSearch, (replacement, afterReplacement) => {
                if (isESString(replacement) && typeof replacement.value === "string") {
                  if (replacement.value.length > 65536) throw new ExecutionBudgetError("String.replace replacement exceeds 65536 UTF-16 units");
                  const position = text.indexOf(searchString);
                  if (position === -1) return [ESString(text), afterReplacement];
                  const substitution = substituteStringPattern(replacement.value, text, position, searchString);
                  if (text.length - searchString.length + substitution.length > 65536) throw new ExecutionBudgetError("String.replace result exceeds 65536 UTF-16 units");
                  return [ESString(text.slice(0, position) + substitution + text.slice(position + searchString.length)), afterReplacement];
                }
                if (replacement && (replacement as { type?: string }).type === "function") {
                  const start = text.indexOf(searchString);
                  return runReplacer(replacement, text, start < 0 ? [] : [[start, start + searchString.length, []]], afterReplacement);
                }
                throw new UnsupportedAnalysisError("String.replace non-string replacement values are not yet supported");
              });
            }
            if (!isRegExp(search)) {
              throw new UnsupportedAnalysisError("String.replace non-string search values are not yet supported");
            }
            return replaceRegExp(search, text, args[1] || Undefined, afterSearch);
          });
        }));
    return withValue(args.length ? args[0] : Undefined, branch, (search, beforeSearch) => preflightSearch(search, beforeSearch, afterSearch => {
    if (!isObjectValue(receiver)) return convert(afterSearch);
    // Establish absence through the current prototype chain before delegating
    // to the shared ordinary converter, which does not implement symbol hooks.
    return bindNormal(readWellKnownSymbol(receiver, toPrimitiveSymbol, afterSearch), (method, after) =>
      withValue(method, after, (hook, final) => {
        if (!isUndefined(hook) && !isESNull(hook)) {
          throw new UnsupportedAnalysisError("String.replace custom Symbol.toPrimitive conversion is not yet supported");
        }
        return convert(final);
      }));
    }));
  });
};

// https://tc39.es/ecma262/2025/multipage/text-processing.html#sec-regexp.prototype-@@replace
// Get flags and exec only after replacement conversion. The intrinsic layout
// is the proof that neither read invokes guest code during the match loop.
function replaceRegExp(search: TESRegExp, text: string, replacement: Any, context: TExecutionContext): BranchResult {
  function finish(converted: Any | undefined, current: TExecutionContext, callback?: Any): BranchResult {
    const prototype = search.prototype as WithProperties;
    if (!hasIntrinsicRegExpPrototype(search) || search.propertyAccess || prototype.propertyAccess ||
        search.unmodeledPropertyReads || prototype.unmodeledPropertyReads || search.unmodeledPrototype ||
        Object.keys(getProperties(search, current)).some(key => key !== "lastIndex" && !ordinaryRegExpName(key)) ||
        !intrinsicExecLayout(prototype, current) ||
        Object.prototype.hasOwnProperty.call(getProperties(getObjectPrototype(), current), "exec")) {
      throw new UnsupportedAnalysisError("String.replace custom exec dispatch or regexp layout is not yet supported");
    }
    const { originalFlags: flags, originalSource: source } = search.regexpData;
    if (flags !== "" && flags !== "g" && flags !== "i" && flags !== "gi" && flags !== "ig") {
      throw new UnsupportedAnalysisError("String.replace regexp flags other than g and i are not yet supported");
    }
    const global = flags.includes("g"), ignoreCase = flags.includes("i");
    const prepared = global ? writeProperty(search, "lastIndex", ESNumber(0), current) : current;
    return bindNormal(readMember(search, "lastIndex", prepared), (lastIndex, afterRead) =>
      withValue(lastIndex, afterRead, (selectedIndex, selectedContext) => {
        if (!["undefined", "null", "number", "boolean", "string"].includes((selectedIndex as {type: string}).type)) {
          throw new UnsupportedAnalysisError("String.replace object or exotic lastIndex conversion is not yet supported");
        }
        return bindNormal(toNumber(selectedIndex, selectedContext), (_index, afterIndex) => {
          // Preserve the existing no-match proof even for capturing groups.
          // Only the ordered matcher can supply observable match boundaries.
          if (!matches(source, text, ignoreCase)) return [ESString(text), afterIndex];
          const match = orderedCaptureMatcher(source, text, ignoreCase);
          const spans: Span[] = [];
          let state = afterIndex;
          for (let position = 0; position <= text.length;) {
            const found = withAnalysisFailureContext(state, () => match(position));
            if (found === undefined) { position++; continue; }
            const { end, captures } = found;
            spans.push([position, end, captures]);
            if (!global) break;
            // AdvanceStringIndex moves one UTF-16 unit after an empty match.
            position = end === position ? end + 1 : end;
            state = writeProperty(search, "lastIndex", ESNumber(position), state);
          }
          // The final failed global exec resets lastIndex before substitutions
          // or callbacks run. Non-global, non-sticky exec never writes it.
          if (global) state = writeProperty(search, "lastIndex", ESNumber(0), state);
          return withAnalysisFailureContext(state, () => {
            if (callback) return runReplacer(callback, text, spans, state);
            if (!converted || !isESString(converted) || typeof converted.value !== "string") {
              throw new UnsupportedAnalysisError("String.replace open replacement text is not yet supported");
            }
            return [ESString(substituteMatches(converted.value, text, spans)), state] as BranchResult;
          });
        });
      }));
  }
  return withValue(replacement, context, (value, branch) => {
    if ((value as {function?: unknown}).function) return finish(undefined, branch, value);
    return replacementText(value, branch, finish);
  });
}

function replacementText(value: Any, branch: TExecutionContext,
  finish: (text: Any, after: TExecutionContext) => BranchResult): BranchResult {
  const convert = (primitive: Any, ready: TExecutionContext) => {
    if (!["undefined", "null", "number", "boolean", "string"].includes((primitive as {type:string}).type)) {
      throw new UnsupportedAnalysisError("String.replace unclassified replacement primitive");
    }
    return bindNormal(toString(primitive, ready), (string, after) => withValue(string, after, finish));
  };
  if (!isObjectValue(value)) return convert(value, branch);
  if ((value as {type:string}).type !== "object" || (value as {stringData?:boolean}).stringData) {
    throw new UnsupportedAnalysisError("String.replace exotic replacement conversion is not yet supported");
  }
  return bindNormal(readSymbolProtocol(value, toPrimitiveSymbol, branch, "String.replace"), (hook, after) =>
    withValue(hook, after, (resolved, final) => {
      if (!isUndefined(resolved) && !isESNull(resolved)) {
        throw new UnsupportedAnalysisError("String.replace custom replacement conversion is not yet supported");
      }
      return ordinaryStringHint(value, final, convert, 0, (object, key, current) =>
        readMember(object, key, current, { operation: "String.replace" }));
    }));
}

// RegExp matching completes before the first call. The resulting list
// is fixed even when guest code mutates lastIndex or throws.
function runReplacer(callback: Any, text: string, spans: Span[], context: TExecutionContext): BranchResult {
  const original = ESString(text);
  let remaining = 128;
  function step(i: number, offset: number, prefix: string, current: TExecutionContext): BranchResult {
    if (i === spans.length) {
      if (prefix.length + text.length - offset > 65536) throw new ExecutionBudgetError("String.replace output budget");
      return [ESString(prefix + text.slice(offset)), current];
    }
    if (i >= 64 || --remaining < 0) throw new ExecutionBudgetError("String.replace callback budget");
    const [start, end, captures] = spans[i];
    const args: Any[] = [ESString(text.slice(start, end))];
    for (const group of captures) args.push(group === undefined ? Undefined : ESString(group));
    args.push(ESNumber(start), original);
    return bindNormal(invoke(callback, args, current, Undefined), (result, after) =>
      withValue(result, after, (selected, branch) => replacementText(selected, branch, (piece, ready) => {
        if (!isESString(piece) || typeof piece.value !== "string") {
          throw new UnsupportedAnalysisError("String.replace open callback result");
        }
        if (prefix.length + start - offset + piece.value.length > 65536) {
          throw new ExecutionBudgetError("String.replace output budget");
        }
        return step(i + 1, end, prefix + text.slice(offset, start) + piece.value, ready);
      })));
  }
  return step(0, 0, "", context);
}

function substituteMatches(replacement: string, text: string, spans: Span[]) {
  if (replacement.length > 65536) throw new ExecutionBudgetError("String.replace replacement exceeds 65536 UTF-16 units");
  // Output size alone does not bound work: $& may expand to an empty string.
  if (spans.length * replacement.length > 200000) throw new ExecutionBudgetError("String.replace exceeded substitution scan budget");
  let result = "", previous = 0;
  for (const [start, end, captures] of spans) {
    const piece = substituteStringPattern(replacement, text, start, text.slice(start, end), captures);
    if (result.length + start - previous + piece.length > 65536) {
      throw new ExecutionBudgetError("String.replace result exceeds 65536 UTF-16 units");
    }
    result += text.slice(previous, start) + piece;
    previous = end;
  }
  if (result.length + text.length - previous > 65536) {
    throw new ExecutionBudgetError("String.replace result exceeds 65536 UTF-16 units");
  }
  return result + text.slice(previous);
}
