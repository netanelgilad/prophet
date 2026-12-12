import { executeAt, intrinsicExecLayout } from "./exec";
import { Any, ESNumber, ThrownValue, Undefined, WithProperties } from "../types";
import { ESBoolean } from "../boolean/ESBoolean";
import { ESString, TESString } from "../string/String";
import { ESBuiltinFunction } from "../Function/Function";
import { isObjectValue, toString, withValue } from "../conversion/toString";
import { toNumber } from "../conversion/toNumber";
import { readMember } from "../ASTResolvers";
import { bindNormal } from "../evaluate";
import { createError } from "../error/Error";
import { getProperties } from "../execution-context/Heap";
import { markUnsupportedBoundaryObject } from "../execution-context/analysis-failure";
import { withoutRegExpPrimitive } from "./protocol";
import { BranchResult } from "../execution-context/branches";
import { TExecutionContext } from "../execution-context/ExecutionContext";
import { isRegExp, hasIntrinsicRegExpPrototype } from "./RegExp";
import { matches, regexpBoundary } from "./matcher";

function typeError(context: TExecutionContext): BranchResult {
  return [ThrownValue(createError("TypeError", ESString("RegExp.test requires an object with RegExp matching state"))), context];
}

function test(receiver: Any, args: Any[], context: TExecutionContext): BranchResult {
  return withValue(receiver, context, (value, branch) => {
    // Test checks Object before ToString; RegExpExec's brand check follows it.
    if (!isObjectValue(value)) return typeError(branch);
    return bindNormal(withoutRegExpPrimitive(args[0] || Undefined, branch, toString), (string, afterString) => {
      if (!isRegExp(value)) return bindNormal(readMember(value, "exec", afterString), (exec, afterExec) =>
        withValue(exec, afterExec, (method, after) => (method as { function?: object }).function
          ? regexpBoundary("custom exec dispatch") : typeError(after)));
      // Guest writes/descriptor changes/RegExp.prototype exposure are guarded.
      // Also reject embedding-provided custom exec or exotic layouts rather than
      // silently bypass RegExpExec's Get.
      const prototype = value.prototype as WithProperties;
      if (!hasIntrinsicRegExpPrototype(value) || value.propertyAccess || !prototype || prototype.propertyAccess ||
          (value.unmodeledPropertyReads && value.unmodeledPropertyReads.includes("exec")) ||
          Object.prototype.hasOwnProperty.call(getProperties(value, afterString), "exec") ||
          !intrinsicExecLayout(prototype, afterString)) {
        return regexpBoundary("custom exec dispatch or receiver layout");
      }
      return bindNormal(readMember(value, "lastIndex", afterString), (lastIndex, afterRead) =>
        bindNormal(withoutRegExpPrimitive(lastIndex, afterRead, toNumber), (number, afterIndex) => {
          if (value.regexpData.originalFlags !== "" && value.regexpData.originalFlags !== "i") {
            return withValue(string, afterIndex, (input, ready) =>
              withValue(number, ready, (index, final) => executeAt(value, input, index, final, true)));
          }
          // With neither g nor y, ignore the converted index and avoid allocating captures.
          return withValue(string, afterIndex, (input, after) => {
            if (typeof (input as TESString).value !== "string") return regexpBoundary("open symbolic input strings");
            return [ESBoolean(matches(value.regexpData.originalSource, (input as TESString).value as string, value.regexpData.originalFlags === "i")), after];
          });
        }));
    });
  });
}

let intrinsic: ReturnType<typeof ESBuiltinFunction> | undefined;
// Lazy metadata avoids calling String's mutually dependent factory at module load.
export function getRegExpTest() {
  if (intrinsic) return intrinsic;
  intrinsic = markUnsupportedBoundaryObject(Object.assign(ESBuiltinFunction(function*(self, args, context) {
    return test(self, args, context);
  }), {
    properties: { name: ESString("test"), length: ESNumber(1) },
    unknownProperties: "RegExp.test metadata",
    modeledInheritedProperties: ["call", "prototype"],
    unmodeledOwnPropertyInspection: "RegExp.test descriptors",
    unmodeledPropertyReads: ["caller", "arguments"],
    unmodeledPropertyWrites: ["name", "length", "call", "prototype", "caller", "arguments"]
  }));
  return intrinsic;
}
