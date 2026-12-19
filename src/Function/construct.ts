import { isOpaqueReference } from "../execution-context/opaque-reference";
import { isCollectionIntrinsic } from "../collection/intrinsics";
import { captureExecutionBoundary, UnsupportedAnalysisError, unsupportedPropertyError, withAnalysisFailureContext } from "../execution-context/analysis-failure";
import { Any, WithProperties, FunctionBinding, Type, ThrownValue, isThrownValue, isArray } from "../types";
import { TExecutionContext, setCurrentThisValue } from "../execution-context/ExecutionContext";
import { tuple } from "@deaven/tuple";
import { choiceOf, selectValue, assume, Knowledge } from "../symbolic";
import { ESObject, TESObject, isESObject } from "../Object";
import { evaluateThrowableIterator, mapCompletions, bindNormal } from "../evaluate";
import { evaluateBranches, BranchResult } from "../execution-context/branches";
import { createError } from "../error/Error";
import { ESString } from "../string/String";
import { readMember } from "../ASTResolvers";
import { isObjectValue, withValue } from "../conversion/toString";

export function createNewObjectFromConstructor(
  callee: Any,
  argsTypes: Any[],
  execContext: TExecutionContext
): BranchResult {
  const choice = choiceOf(callee);
  if (choice) return evaluateBranches(choice.condition, execContext,
    branch => createNewObjectFromConstructor(choice.consequent, argsTypes, branch),
    branch => createNewObjectFromConstructor(choice.alternate, argsTypes, branch));
  const calleeType = callee as FunctionBinding;
  if (!calleeType.function) {
    // A symbolic primitive's contents can be unknown while its nonconstructor
    // kind is certain. Unclassified embedding values establish neither fact.
    const kind = (callee as { type?: string }).type;
    if (!["undefined", "null", "boolean", "number", "string", "object", "array"].includes(kind || "")) {
      throw new UnsupportedAnalysisError("Construction of an unclassified value is not yet supported");
    }
    return [ThrownValue(createError("TypeError", ESString())), execContext];
  }
  if ((callee as { nonConstructible?: boolean }).nonConstructible) {
    return [ThrownValue(createError("TypeError", ESString())), execContext];
  }
  const unsupported = (callee as { unmodeledConstruct?: string }).unmodeledConstruct;
  if (unsupported) throw unsupportedPropertyError(callee, unsupported);
  if (calleeType.construct !== undefined) {
    if (typeof calleeType.construct !== "function") throw new Error("Invalid intrinsic construct hook");
    // Unlike ordinary construction, the hook decides when to inspect prototype
    // and allocate. Existing checkpoints retain nested callback failure state.
    const result = captureExecutionBoundary(execContext, () => withAnalysisFailureContext(execContext,
      () => calleeType.construct!(argsTypes, execContext, calleeType)));
    return mapCompletions(result, (value, afterCall) => {
      // mapCompletions intentionally leaves stopped activations/this untouched.
      if (isThrownValue(value)) return [value, setCurrentThisValue(afterCall, execContext.value.thisValue)];
      return withValue(value, afterCall, (selected, branch) => {
        if (!isObjectValue(selected)) throw new Error("Intrinsic construct hook must return an object or guest throw");
        return [selected, setCurrentThisValue(branch, execContext.value.thisValue)];
      });
    });
  }
  return bindNormal(readMember(callee, "prototype", execContext), (selected, afterRead) =>
    withValue(selected, afterRead, (prototype, branch) => {
      // Inherited assignment could otherwise bypass the descriptor guards
      // on partial intrinsics, e.g. read-only function names or collection size.
      const model = prototype as WithProperties;
      if ((prototype as {type:string}).type === "function" && model.unknownProperties &&
          model.unmodeledPropertyWrites && model.unmodeledPropertyWrites.length) {
        throw new UnsupportedAnalysisError("Construction with a partially modeled function prototype");
      }
      if (isOpaqueReference(prototype)) {
        throw new UnsupportedAnalysisError("Construction with an opaque reference as prototype");
      }
      if (isCollectionIntrinsic(prototype)) {
        throw new UnsupportedAnalysisError("Construction with a collection intrinsic as prototype");
      }
      const thisValue = ESObject();
      if (isObjectValue(prototype)) thisValue.prototype = prototype;
      const result = evaluateThrowableIterator(calleeType.function.implementation(
        thisValue, argsTypes, setCurrentThisValue(branch, thisValue)
      ));
      // Explicit object returns replace the receiver; primitives do not.
      return mapCompletions(result, (value, afterCall) => {
        const context = setCurrentThisValue(afterCall, execContext.value.thisValue);
        return tuple(isThrownValue(value) ? value :
          constructorResult(value, thisValue, context.value.knowledge || []), context);
      });
    }));
}

function constructorResult(result: Any, receiver: TESObject, knowledge: Knowledge): Any {
  const choice = choiceOf(result);
  if (choice) return selectValue(choice.condition,
    constructorResult(choice.consequent, receiver, assume(knowledge, choice.condition, true)),
    constructorResult(choice.alternate, receiver, assume(knowledge, choice.condition, false)), knowledge);
  return isESObject(result) || isArray(result) || (result as Type<string>).type === "function"
    ? result : receiver;
}
