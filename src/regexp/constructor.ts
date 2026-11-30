import { Any, FunctionBinding, TESBoolean, isUndefined, ThrownValue, Undefined } from "../types";
import { ESFunction } from "../Function/Function";
import { ESString, TESString } from "../string/String";
import { toString, isObjectValue, withValue } from "../conversion/toString";
import { TExecutionContext } from "../execution-context/ExecutionContext";
import { BranchResult, evaluateBranches } from "../execution-context/branches";
import { bindNormal } from "../evaluate";
import { readMember } from "../ASTResolvers";
import { createError } from "../error/Error";
import { isRegExp, getRegExpPrototype, allocateRegExp, initializeRegExp } from "./RegExp";
import { isRegExpValue, withoutRegExpPrimitive } from "./protocol";
import { validRegExpFlags, validateRegExpPattern } from "./syntax";
import { markUnsupportedBoundaryObject, UnsupportedAnalysisError } from "../execution-context/analysis-failure";
import { hasInstanceSymbol } from "../Object/wellKnownSymbols";
import { strictEquality } from "../symbolic";

function syntaxError(context: TExecutionContext): BranchResult {
  return [ThrownValue(createError("SyntaxError", ESString())), context];
}
function initialize(newTarget: FunctionBinding, pattern: Any, flags: Any, context: TExecutionContext): BranchResult {
  return bindNormal(readMember(newTarget, "prototype", context), (prototype, afterPrototype) =>
    withValue(prototype, afterPrototype, (selected, allocated) => {
      // Capture the prototype at allocation time. Materialize fresh immutable
      // objects per completed leaf, since later conversions may fork. The
      // uninitialized identity cannot escape through constructor conversion.
      if (!isObjectValue(selected) && !["undefined", "null", "number", "boolean", "string"].includes((selected as {type:string}).type)) {
        throw new UnsupportedAnalysisError("RegExp construction has an unclassified prototype value");
      }
      const allocatedPrototype = isObjectValue(selected) ? selected : getRegExpPrototype();
      const string = (value: Any, branch: TExecutionContext): BranchResult => withValue(value, branch, (input, ready) =>
        isUndefined(input) ? [ESString(""), ready] : withoutRegExpPrimitive(input, ready, toString, "RegExp construction"));
      return bindNormal(string(pattern, allocated), (patternValue, afterPattern) =>
        bindNormal(string(flags, afterPattern), (flagsValue, afterFlags) =>
          withValue(flagsValue, afterFlags, (flagValue, ready) => {
            const text = (flagValue as TESString).value;
            if (typeof text !== "string") throw new UnsupportedAnalysisError("RegExp construction with open flags is not yet supported");
            if (!validRegExpFlags(text)) return syntaxError(ready);
            return withValue(patternValue, ready, (sourceValue, final) => {
              const source = (sourceValue as TESString).value;
              if (typeof source !== "string") throw new UnsupportedAnalysisError("RegExp construction with open patterns is not yet supported");
              return validateRegExpPattern(source, text) ? [initializeRegExp(allocateRegExp(allocatedPrototype), source, text), final] : syntaxError(final);
            });
          })));
    }));
}
function construct(pattern: Any, flags: Any, context: TExecutionContext, newTarget: FunctionBinding, called: boolean): BranchResult {
  return withValue(pattern, context, (input, branch) => bindNormal(isRegExpValue(input, branch), (classification, after) =>
    evaluateBranches(classification as TESBoolean, after,
      yes => withValue(flags, yes, (selectedFlags, ready) => prepare(input, selectedFlags, ready, newTarget, called, true)),
      no => withValue(flags, no, (selectedFlags, ready) => prepare(input, selectedFlags, ready, newTarget, called, false)))));
}
function prepare(pattern: Any, flags: Any, context: TExecutionContext, newTarget: FunctionBinding, called: boolean, regexp: boolean): BranchResult {
  const allocate = (ready: TExecutionContext): BranchResult => {
    if (isRegExp(pattern)) return initialize(newTarget, ESString(pattern.regexpData.originalSource),
      isUndefined(flags) ? ESString(pattern.regexpData.originalFlags) : flags, ready);
    if (!regexp) return initialize(newTarget, pattern, flags, ready);
    return bindNormal(readMember(pattern, "source", ready), (source, afterSource) => isUndefined(flags)
      ? bindNormal(readMember(pattern, "flags", afterSource), (patternFlags, afterFlags) => initialize(newTarget, source, patternFlags, afterFlags))
      : initialize(newTarget, source, flags, afterSource));
  };
  if (called && regexp && isUndefined(flags)) return bindNormal(readMember(pattern, "constructor", context), (constructor, after) =>
    evaluateBranches(strictEquality(constructor, getRegExpConstructor(), after.value.knowledge), after,
      same => [pattern, same], allocate));
  return allocate(context);
}

let constructor: FunctionBinding | undefined;
export function getRegExpConstructor(): FunctionBinding {
  if (!constructor) {
    constructor = markUnsupportedBoundaryObject(Object.assign(ESFunction(function*(_self, args, context) {
      return construct(args[0] || Undefined, args[1] || Undefined, context, getRegExpConstructor(), true);
    }), {
      construct: (args: Any[], context: TExecutionContext, newTarget: FunctionBinding) =>
        construct(args[0] || Undefined, args[1] || Undefined, context, newTarget, false),
      unknownProperties: "RegExp constructor API", modeledInheritedProperties: ["call"], modeledPrototype: true,
      knownAbsentOwnSymbols: [hasInstanceSymbol],
      unmodeledPropertyWrites: ["prototype", "name", "length"],
      unmodeledOwnPropertyInspection: "RegExp constructor descriptors"
    }));
    constructor.properties.prototype = getRegExpPrototype();
    Object.assign(getRegExpPrototype().properties, { constructor });
  }
  return constructor;
}
