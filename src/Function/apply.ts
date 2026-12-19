import { symbolDescription } from "../Object/symbol-value";
import { checkCreationChain } from "../Object/prototype";
import { ordinaryPrototype } from "../Object/setPrototypeOf";
import { calleeAccessor } from "./arguments-callee";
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

type Operation = "Function.prototype.apply" | "Reflect.apply";

function typeError(context: TExecutionContext): BranchResult {
  return [ThrownValue(createError("TypeError", ESString())), context];
}

// CreateListFromArrayLike uses Get for every index (including holes), never
// @@iterator. Keep the prefix local to each normal continuation of a fork.
function collect(operation: Operation, target: Any, receiver: Any, list: Any, length: number, context: TExecutionContext,
  args: Any[] = [], forks = 0): BranchResult {
  let current = context;
  for (let i = args.length; i < length; ++i) {
    const step = captureExecutionBoundary(current, () => readMember(list, String(i), current, { operation }));
    const value = step[0];
    if (isExecutionBoundary(value) || isThrownValue(value)) return step;
    if (isForkedCompletion(value)) return bindNormal(step, (item, after) => {
      if (forks >= 16) throw new ExecutionBudgetError(operation + " exceeds 16 unresolved reads");
      return collect(operation, target, receiver, list, length, after, args.concat([item]), forks + 1);
    });
    args.push(value);
    current = step[1];
  }
  return invoke(target, args, current, receiver);
}

function apply(operation: Operation, self: Any, receiver: Any, arrayLike: Any, context: TExecutionContext): BranchResult {
  function unsupported(detail: string): never {
    throw new UnsupportedAnalysisError(operation + ": " + detail);
  }
  return withValue(self, context, (target, branch) => {
    if (isUndefined(target) || isESNull(target) || isESBoolean(target) || isESString(target) ||
        isESNumber(target) || symbolDescription(target) !== undefined || isArray(target) || (target as {type?: string}).type === "object") return typeError(branch);
    const binding = target as FunctionBinding;
    if ((target as {type?: string}).type !== "function" || !binding.function ||
        typeof binding.function.implementation !== "function") return unsupported("unclassified callable receiver");
    return withValue(arrayLike, branch, (list, ready) => {
      if (isUndefined(list) || isESNull(list)) {
        return operation === "Reflect.apply" ? typeError(ready) : invoke(target, [], ready, receiver);
      }
      if (isESBoolean(list) || isESString(list) || isESNumber(list) || symbolDescription(list) !== undefined) return typeError(ready);
      if (!isObjectValue(list)) return unsupported("unknown argument list kind");
      // Unmapped arguments carry an opaque poison accessor, unrelated to
      // length and indexed reads. Other opaque links cannot prove absence.
      if (!calleeAccessor(list)) checkCreationChain(list, ready, false, operation);
      if ((list as {type?: string}).type === "object" &&
          !(list as {argumentsData?: boolean}).argumentsData && !ordinaryPrototype(list)) {
        return unsupported("partial argument list");
      }
      // A partial intrinsic may omit its real length entirely. It cannot
      // safely use the ordinary missing-length default of zero.
      if ((list as {type?: string}).type === "function" &&
          (!(list as FunctionBinding).function || resolveBoolean(ownPropertyPresence(list as WithProperties, "length", ready), ready.value.knowledge) !== true)) {
        return unsupported("missing callable argument list metadata");
      }
      if ((list as {stringData?:boolean}).stringData ||
          ((list as WithProperties).propertyAccess && !hasDefaultArrayPrototypeIndexedLookup(list))) {
        return unsupported("exotic argument list");
      }
      if (isArray(list) && (!(list as ArrayValue).shape || (list as ArrayValue).shape.kind !== "elements")) return unsupported("unknown array layout");
      const numericLength = bindNormal(readMember(list, "length", ready, { operation }), (raw, read) =>
        withValue(raw, read, (input, selected) => {
          // A partial chain cannot establish the absence of @@toPrimitive,
          // even when an ordinary own valueOf is visible.
          if (isObjectValue(input)) checkCreationChain(input, selected, false, operation);
          return classifiedNumber(input, selected, operation, unsupported);
        }));
      return bindNormal(numericLength, (length, converted) =>
        withValue(length, converted, (n, after) => {
          if (!isESNumber(n) || typeof n.value !== "number") return unsupported("unknown argument count");
          const count = Math.max(0, Math.trunc(n.value) || 0);
          if (count > 4096) throw new ExecutionBudgetError(operation + " exceeds 4096 arguments");
          return collect(operation, target, receiver, list, count, after);
        }));
    });
  });
}

// Intrinsic-to-intrinsic forwarding can recur without visiting another AST
// node. Bound only synchronous nesting and release the slot on every exit.
let activeCalls = 0;

export function createFunctionApply() { return createApply("Function.prototype.apply"); }
export function createReflectApply() { return createApply("Reflect.apply"); }

function createApply(operation: Operation): FunctionBinding & { type: "function"; nonConstructible: boolean } {
  return markUnsupportedBoundaryObject({
    type: "function",
    nonConstructible: true,
    properties: { length: ESNumber(operation === "Reflect.apply" ? 3 : 2), name: ESString("apply") },
    unknownProperties: operation + " metadata",
    modeledInheritedProperties: ["call", "apply", "bind", "prototype", "constructor"],
    unmodeledPropertyWrites: ["name", "length", "caller", "arguments", "call", "apply", "prototype", "constructor", "bind"],
    unmodeledOwnPropertyInspection: operation + " descriptors",
    function: {
      implementation: function*(self: Any, args, context) {
        if (activeCalls >= 16) throw new ExecutionBudgetError(operation + " exceeds 16 nested calls");
        activeCalls++;
        try {
          return operation === "Reflect.apply"
            ? apply(operation, args[0] || Undefined, args[1] || Undefined, args[2] || Undefined, context)
            : apply(operation, self, args[0] || Undefined, args[1] || Undefined, context);
        } finally {
          activeCalls--;
        }
      }
    }
  });
}
