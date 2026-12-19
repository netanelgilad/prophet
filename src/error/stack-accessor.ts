import { invoke, readMember } from "../ASTResolvers";
import { Array as ESArray } from "../array/Array";
import { isObjectValue, withValue } from "../conversion/toString";
import { bindNormal, mapCompletions } from "../evaluate";
import { UnsupportedAnalysisError } from "../execution-context/analysis-failure";
import { BranchResult } from "../execution-context/branches";
import { ExecutionContext, TExecutionContext } from "../execution-context/ExecutionContext";
import { writeProperty } from "../execution-context/Heap";
import { isESFunction } from "../Function/Function";
import { Any, WithProperties, isThrownValue } from "../types";

// Explicit internal heap storage, never a guest value or host getter. The
// absent cache is distinct from the VM's undefined value. A conditional
// heap merge can select this slot, an ordinary value or an absent property.
type StackAccessor = { type: "stack-accessor"; frameCount: 0; cached?: Any };

export function stackAccessor(cached?: Any): StackAccessor {
  return cached === undefined ? { type: "stack-accessor", frameCount: 0 } :
    { type: "stack-accessor", frameCount: 0, cached };
}

export function isStackAccessor(value: Any): value is StackAccessor {
  return (value as StackAccessor).type === "stack-accessor";
}

export function readStackAccessor(target: WithProperties, slot: StackAccessor,
  current: TExecutionContext): BranchResult {
  if (slot.cached !== undefined) return [slot.cached, current];
  if (current.value.formattingStack) throw new UnsupportedAnalysisError("Unsupported recursive stack formatting");
  // V8 uses the current global Error object, independent of lexical
  // bindings and of the intrinsic that supplied captureStackTrace.
  return bindNormal(readMember(current.value.global, "Error", current), (globalError, after) =>
    withValue(globalError, after, (error, branch) => {
      if (!isObjectValue(error)) throw new UnsupportedAnalysisError("Non-object global Error fallback formatting");
      return formatStack(target, error, branch);
    }));
}

function formatStack(target: WithProperties, error: Any, current: TExecutionContext): BranchResult {
  return bindNormal(readMember(error, "prepareStackTrace", current, {operation:"Error.prepareStackTrace"}), (hook, after) =>
    withValue(hook, after, (prepare, branch) => {
      if (!isESFunction(prepare)) throw new UnsupportedAnalysisError("Non-callable Error.prepareStackTrace fallback formatting");
      const active = ExecutionContext({ ...branch.value, formattingStack: target });
      const result = invoke(prepare, [target, ESArray([])], active, error);
      return mapCompletions(result, (value, done) => {
        const restored = ExecutionContext({ ...done.value, formattingStack: undefined });
        // A failed formatting attempt preserves hook effects and retries
        // against the current hook on the next read.
        if (isThrownValue(value)) return [value, restored];
        return [value, writeProperty(target, "stack", stackAccessor(value), restored)];
      });
    }));
}
