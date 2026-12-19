import { invoke, readMember } from "../ASTResolvers";
import { ArrayValue } from "../array/Array";
import { hasDefaultArrayPrototypeIndexedLookup } from "../array/prototype";
import { ownPropertyPresence } from "../execution-context/Heap";
import { resolveBoolean } from "../symbolic";
import { classifiedNumber } from "../conversion/classifiedNumber";
import { isObjectValue, withValue } from "../conversion/toString";
import { createError } from "../error/Error";
import { bindNormal } from "../evaluate";
import { captureExecutionBoundary, ExecutionBudgetError, markUnsupportedBoundaryObject, UnsupportedAnalysisError } from "../execution-context/analysis-failure";
import { BranchResult } from "../execution-context/branches";
import { isExecutionBoundary, isForkedCompletion } from "../execution-context/Completion";
import { TExecutionContext } from "../execution-context/ExecutionContext";
import { ESString } from "../string/String";
import { Any, ESNumber, FunctionBinding, isArray, isESBoolean, isESNull, isESNumber, isESString, isThrownValue, isUndefined, ThrownValue, Undefined, WithProperties } from "../types";

const operation = "Function.prototype.apply";

function unsupported(detail: string): never {
  throw new UnsupportedAnalysisError(operation + ": " + detail);
}

function typeError(context: TExecutionContext): BranchResult {
  return [ThrownValue(createError("TypeError", ESString())), context];
}

// CreateListFromArrayLike uses Get for every index (including holes), never
// @@iterator. Keep the prefix local to each normal continuation of a fork.
function collect(target: Any, receiver: Any, list: Any, length: number, context: TExecutionContext,
  args: Any[] = [], forks = 0): BranchResult {
  let current = context;
  for (let i = args.length; i < length; ++i) {
    const step = captureExecutionBoundary(current, () => readMember(list, String(i), current, { operation }));
    const value = step[0];
    if (isExecutionBoundary(value) || isThrownValue(value)) return step;
    if (isForkedCompletion(value)) return bindNormal(step, (item, after) => {
      if (forks >= 16) throw new ExecutionBudgetError(operation + " exceeds 16 unresolved reads");
      return collect(target, receiver, list, length, after, args.concat([item]), forks + 1);
    });
    args.push(value);
    current = step[1];
  }
  return invoke(target, args, current, receiver);
}

function apply(self: Any, args: Any[], context: TExecutionContext): BranchResult {
  return withValue(self, context, (target, branch) => {
    if (isUndefined(target) || isESNull(target) || isESBoolean(target) || isESString(target) ||
        isESNumber(target) || isArray(target) || (target as {type?: string}).type === "object") return typeError(branch);
    const binding = target as FunctionBinding;
    if ((target as {type?: string}).type !== "function" || !binding.function ||
        typeof binding.function.implementation !== "function") return unsupported("unclassified callable receiver");
    const receiver = args[0] || Undefined;
    return withValue(args[1] || Undefined, branch, (list, ready) => {
      if (isUndefined(list) || isESNull(list)) return invoke(target, [], ready, receiver);
      if (isESBoolean(list) || isESString(list) || isESNumber(list)) return typeError(ready);
      if (!isObjectValue(list)) return unsupported("unknown argument list kind");
      // A partial intrinsic may omit its real length entirely. It cannot
      // safely use the ordinary missing-length default of zero.
      if ((list as FunctionBinding).function &&
          resolveBoolean(ownPropertyPresence(list as WithProperties, "length", ready), ready.value.knowledge) !== true) {
        return unsupported("missing callable argument list metadata");
      }
      if ((list as {stringData?:boolean}).stringData ||
          ((list as WithProperties).propertyAccess && !hasDefaultArrayPrototypeIndexedLookup(list))) {
        return unsupported("exotic argument list");
      }
      if (isArray(list) && (list as ArrayValue).shape.kind !== "elements") return unsupported("unknown array layout");
      return bindNormal(readMember(list, "length", ready, { operation }), (raw, read) =>
        bindNormal(classifiedNumber(raw, read, operation, unsupported), (length, converted) =>
          withValue(length, converted, (n, after) => {
            if (!isESNumber(n) || typeof n.value !== "number") return unsupported("unknown argument count");
            const count = Math.max(0, Math.trunc(n.value) || 0);
            if (count > 4096) throw new ExecutionBudgetError(operation + " exceeds 4096 arguments");
            return collect(target, receiver, list, count, after);
          })));
    });
  });
}

// Intrinsic-to-intrinsic forwarding can recur without visiting another AST
// node. Bound only synchronous nesting and release the slot on every exit.
let activeCalls = 0;

export function createFunctionApply(): FunctionBinding & { type: "function"; nonConstructible: boolean } {
  return markUnsupportedBoundaryObject({
    type: "function",
    nonConstructible: true,
    properties: { length: ESNumber(2), name: ESString("apply") },
    unknownProperties: "Function.prototype.apply metadata",
    modeledInheritedProperties: ["call", "apply", "bind", "prototype", "constructor"],
    unmodeledPropertyWrites: ["name", "length", "caller", "arguments"],
    unmodeledOwnPropertyInspection: "Function.prototype.apply descriptors",
    function: {
      implementation: function*(self: Any, args, context) {
        if (activeCalls >= 16) throw new ExecutionBudgetError(operation + " exceeds 16 nested calls");
        activeCalls++;
        try {
          return apply(self, args, context);
        } finally {
          activeCalls--;
        }
      }
    }
  });
}
