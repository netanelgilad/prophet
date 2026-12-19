import { invoke } from "../ASTResolvers";
import { Array as ESArray } from "../array/Array";
import { isObjectValue, withValue } from "../conversion/toString";
import { createError } from "../error/Error";
import { bindNormal } from "../evaluate";
import { ExecutionBudgetError, UnsupportedAnalysisError, withAnalysisFailureContext } from "../execution-context/analysis-failure";
import { BranchResult } from "../execution-context/branches";
import { TExecutionContext } from "../execution-context/ExecutionContext";
import { getProperties, writeProperty } from "../execution-context/Heap";
import { ESString } from "../string/String";
import { Any, ESNull, ESNumber, FunctionImplementation, isESBoolean, isESNull, isESNumber, isESString, isUndefined, ThrownValue, Undefined, WithProperties } from "../types";
import { getRegExpExec, intrinsicExecLayout } from "./exec";
import { orderedCaptureMatcher } from "./matcher";
import { withoutRegExpPrimitive } from "./protocol";
import { hasIntrinsicRegExpPrototype, isRegExp, ordinaryRegExpName, TESRegExp } from "./RegExp";

function unsupported(reason: string): never {
  throw new UnsupportedAnalysisError("RegExp Symbol.match " + reason);
}

// Only the intrinsic exec layout can skip repeated lookup. One ordered
// matcher shares its work/capture budgets across the entire global scan.
function globalMatches(re: TESRegExp, input: Any, context: TExecutionContext): BranchResult {
  const {originalSource, originalFlags} = re.regexpData;
  let current = writeProperty(re, "lastIndex", ESNumber(0), context);
  return withAnalysisFailureContext(current, () => {
    if (!isESString(input) || typeof input.value !== "string") return unsupported("open input");
    const text = input.value;
    const match = orderedCaptureMatcher(originalSource, text, originalFlags.includes("i"));
    const result: Any[] = [];
    for (let position = 0; position <= text.length;) {
      const found = withAnalysisFailureContext(current, () => match(position));
      if (!found) {
        if (originalFlags.includes("y")) break;
        position++;
        continue;
      }
      result.push(ESString(text.slice(position, found.end)));
      // AdvanceStringIndex uses one UTF-16 unit in this non-Unicode domain.
      position = found.end === position ? position + 1 : found.end;
      current = writeProperty(re, "lastIndex", ESNumber(position), current);
    }
    return [result.length ? ESArray<Any>(result) : ESNull, writeProperty(re, "lastIndex", ESNumber(0), current)];
  });
}

let active = 0;
export const regexpMatch: FunctionImplementation = function*(self, args, context) {
  if (active >= 16) throw new ExecutionBudgetError("RegExp Symbol.match exceeds 16 nested calls");
  active++;
  try {
    return withValue(self, context, (re, branch) => {
      if (isUndefined(re) || isESNull(re) || isESNumber(re) || isESString(re) || isESBoolean(re)) {
        return [ThrownValue(createError("TypeError", ESString())), branch];
      }
      if (!isObjectValue(re)) return unsupported("unclassified receiver");
      return bindNormal(withoutRegExpPrimitive(args[0] || Undefined, branch, "string", "RegExp Symbol.match"), (text, after) =>
        withValue(text, after, (input, ready) => {
          if (!isRegExp(re) || !hasIntrinsicRegExpPrototype(re)) return unsupported("custom receiver");
          const prototype = re.prototype as WithProperties;
          if (re.propertyAccess || prototype.propertyAccess || re.unmodeledPropertyReads || prototype.unmodeledPropertyReads ||
              re.unmodeledPrototype || !intrinsicExecLayout(prototype, ready) ||
              Object.keys(getProperties(re, ready)).some(key => key !== "lastIndex" && !ordinaryRegExpName(key))) {
            return unsupported("custom flags or exec");
          }
          const flags = re.regexpData.originalFlags;
          if ((flags.includes("g") || flags.includes("y")) && re.unmodeledPropertyWrites &&
              re.unmodeledPropertyWrites.includes("lastIndex")) {
            return unsupported("unmodeled lastIndex write");
          }
          if (!flags.includes("g")) return invoke(getRegExpExec(), [input], ready, re);
          for (const flag of flags) if (!"giy".includes(flag)) return unsupported("global flags beyond giy");
          return globalMatches(re, input, ready);
        }));
    });
  } finally {
    active--;
  }
};
