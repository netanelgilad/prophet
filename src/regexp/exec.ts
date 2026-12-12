import { Any, ESNumber, ESNull, isESNumber, isESString, ThrownValue, Undefined, WithProperties } from "../types";
import { ESBoolean } from "../boolean/ESBoolean";
import { ESString } from "../string/String";
import { Array as ESArray } from "../array/Array";
import { ESBuiltinFunction } from "../Function/Function";
import { toString, withValue } from "../conversion/toString";
import { toNumber } from "../conversion/toNumber";
import { readMember } from "../ASTResolvers";
import { bindNormal } from "../evaluate";
import { createError } from "../error/Error";
import { getProperties, writeProperty } from "../execution-context/Heap";
import { markUnsupportedBoundaryObject, UnsupportedAnalysisError } from "../execution-context/analysis-failure";
import { withoutRegExpPrimitive } from "./protocol";
import { BranchResult } from "../execution-context/branches";
import { TExecutionContext } from "../execution-context/ExecutionContext";
import { isRegExp, TESRegExp } from "./RegExp";
import { orderedCaptureMatcher } from "./matcher";

export function intrinsicExecLayout(prototype: WithProperties, context: TExecutionContext) {
  const props = getProperties(prototype, context);
  return props.exec === getRegExpExec() &&
    Object.keys(props).every(key => key === "exec" || key === "test" || key === "constructor");
}

// RegExpBuiltinExec after the observable input and lastIndex conversions.
// The ordered matcher shares its work allowance across all start positions.
export function executeAt(re: TESRegExp, string: Any, number: Any, context: TExecutionContext, booleanOnly: boolean): BranchResult {
  const { originalSource: source, originalFlags: flags } = re.regexpData;
  const sticky = flags.includes("y"), update = sticky || flags.includes("g");
  for (const flag of flags) if (!"giy".includes(flag)) throw new UnsupportedAnalysisError("RegExp.exec flags beyond giy");
  if (!isESString(string) || typeof string.value !== "string") throw new UnsupportedAnalysisError("RegExp.exec open input");
  let start = 0;
  if (update) {
    if (!isESNumber(number) || typeof number.value !== "number") throw new UnsupportedAnalysisError("RegExp.exec open lastIndex");
    // ToLength. Inputs are shorter than MAX_SAFE_INTEGER.
    start = number.value > 0 ? Math.min(Math.floor(number.value), Number.MAX_SAFE_INTEGER) : 0;
  }
  const text = string.value;
  if (start <= text.length) {
    const match = orderedCaptureMatcher(source, text, flags.includes("i"));
    for (let position = start; position <= text.length; position++) {
      const found = match(position);
      if (!found) {
        if (sticky) break;
        continue;
      }
      const after = update ? writeProperty(re, "lastIndex", ESNumber(found.end), context) : context;
      if (booleanOnly) return [ESBoolean(true), after];
      const elements: Any[] = [ESString(text.slice(position, found.end))];
      for (const capture of found.captures) elements.push(capture === undefined ? Undefined : ESString(capture));
      const result = ESArray<Any>(elements);
      Object.assign(result.properties, { index: ESNumber(position), input: string, groups: Undefined });
      return [result, after];
    }
  }
  return [booleanOnly ? ESBoolean(false) : ESNull, update ? writeProperty(re, "lastIndex", ESNumber(0), context) : context];
}

let intrinsic: ReturnType<typeof ESBuiltinFunction> | undefined;
export function getRegExpExec() {
  if (intrinsic) return intrinsic;
  intrinsic = markUnsupportedBoundaryObject(Object.assign(ESBuiltinFunction(function*(self, args, context) {
    return withValue(self, context, (re, branch) => {
      if (!isRegExp(re)) return [ThrownValue(createError("TypeError", ESString("RegExp.exec requires a RegExp"))), branch];
      return bindNormal(withoutRegExpPrimitive(args[0] || Undefined, branch, toString, "RegExp.exec"), (string, after) =>
        withValue(string, after, (input, ready) =>
          bindNormal(readMember(re, "lastIndex", ready), (lastIndex, current) =>
            bindNormal(withoutRegExpPrimitive(lastIndex, current, toNumber, "RegExp.exec"), (number, converted) =>
              withValue(number, converted, (index, final) => executeAt(re, input, index, final, false))))));
    });
  }), {
    properties: { name: ESString("exec"), length: ESNumber(1) },
    unknownProperties: "RegExp.exec metadata",
    modeledInheritedProperties: ["call", "prototype"],
    unmodeledOwnPropertyInspection: "RegExp.exec descriptors",
    unmodeledPropertyReads: ["caller", "arguments"],
    unmodeledPropertyWrites: ["name", "length", "call", "prototype", "caller", "arguments"]
  }));
  return intrinsic;
}
