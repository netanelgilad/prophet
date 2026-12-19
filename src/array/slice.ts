import { readMember } from "../ASTResolvers";
import { isObjectValue, withValue } from "../conversion/toString";
import { createError } from "../error/Error";
import { bindNormal } from "../evaluate";
import { captureExecutionBoundary, ExecutionBudgetError } from "../execution-context/analysis-failure";
import { BranchResult } from "../execution-context/branches";
import { TExecutionContext } from "../execution-context/ExecutionContext";
import { ESString } from "../string/String";
import { tuple } from "@deaven/tuple";
import { getArrayElements } from "../execution-context/Heap";
import { assertNoInheritedArrayElements } from "./inherited-elements";
import { ESNumber, TESNumber, Any, isArray, isESBoolean, isESNull, isESNumber, isESString, isUndefined, ThrownValue, Undefined, WithProperties } from "../types";
import { Array as ESArray, ArrayValue, TArray } from "./Array";
import { assertDefaultSpecies } from "./map";
import { arrayBoundary, hasDefaultArrayPrototypeIndexedLookup } from "./prototype";
import { atIndex, integer } from "./search";
import { assertSymbolicIndexedLookup, getSymbolicArrayShape, sliceSymbolicArray } from "./symbolic";

function clamp(index: number, length: number) {
  return index < 0 ? Math.max(length + index, 0) : Math.min(index, length);
}

// ECMA-262 Array.prototype.slice. Snapshot length before either conversion.
// Read positions only after both bounds and the species check.
export function sliceArrayLike(receiver: Any, args: Any[], context: TExecutionContext): BranchResult {
  const budget = { remaining: 4096 };
  return withValue(receiver, context, (object, branch) => {
    if (isESNull(object) || isUndefined(object)) return [ThrownValue(createError("TypeError", ESString())), branch];
    if (isArray(object) && getSymbolicArrayShape(object, branch)) {
      return bindNormal(readMember(object, "length", branch, {operation: "Array.slice"}), (_, current) =>
        integer("slice", args[0] || Undefined, current, (start, after) =>
          withValue(args[1] || Undefined, after, (end, ready) => {
            if (!isUndefined(end)) return integer("slice", end, ready, () =>
              arrayBoundary("Symbolic Array.slice does not yet support an end bound"));
            if (start < 0) return arrayBoundary("Symbolic Array.slice requires a nonnegative start");
            assertDefaultSpecies(object as ArrayValue, ready, "slice");
            assertSymbolicIndexedLookup(object, undefined, ready);
            return slice(object as ArrayValue, [ESNumber(start)], ready).next().value;
          })));
    }
    const bounds = (length: number, current: TExecutionContext): BranchResult =>
      integer("slice", args[0] || Undefined, current, (start, afterStart) => {
        const first = clamp(start, length);
        const finish = (end: number, after: TExecutionContext): BranchResult => {
          if (isArray(object)) assertDefaultSpecies(object as ArrayValue, after, "slice");
          const count = Math.max(clamp(end, length) - first, 0);
          if (count > 0xffffffff) return [ThrownValue(createError("RangeError", ESString())), after];
          // The snapshot helper can copy a known dense range directly. Only
          // use it after the conversion effects, with no holes to expose
          // inherited values and no instrumented or restricted reads.
          if (isArray(object) && !after.value.validateRead && !(object as WithProperties).unmodeledPropertyReads &&
              count <= budget.remaining) {
            const elements = getArrayElements(object as ArrayValue, after);
            if (elements && elements.length >= first + count && elements.length <= 4096 &&
                Object.keys(elements).length === elements.length) {
              budget.remaining -= count;
              return slice(object as ArrayValue, [ESNumber(first), ESNumber(first + count)], after).next().value;
            }
          }
          return copy(object, first, first + count, [], after, budget, 0);
        };
        return withValue(args[1] || Undefined, afterStart, (end, after) =>
          isUndefined(end) ? finish(length, after) : integer("slice", end, after, finish));
      });
    if (isESString(object) && typeof object.value === "string") return bounds(object.value.length, branch);
    if (!isObjectValue(object) || (object as {stringData?:boolean}).stringData ||
        ((object as WithProperties).propertyAccess && !hasDefaultArrayPrototypeIndexedLookup(object))) {
      return arrayBoundary("slice primitive boxing or exotic receiver");
    }
    if (isArray(object) && (object as ArrayValue).shape.kind !== "elements") {
      return arrayBoundary("Array.slice requires known element positions");
    }
    return bindNormal(readMember(object, "length", branch, {operation: "Array.slice"}), (length, after) =>
      integer("slice", length, after, (n, ready) => bounds(Math.min(Math.max(n, 0), Number.MAX_SAFE_INTEGER), ready)));
  });
}

// A singleton marks a present element even for false or undefined. A miss
// advances length without creating an own property. Copy only at forks.
function copy(object: Any, start: number, end: number, output: Any[], context: TExecutionContext,
  budget: {remaining: number}, forks: number): BranchResult {
  const append = (target: Any[], item: Any) => {
    if (isArray(item)) target.push(((item as ArrayValue).value as Any[])[0]);
    else target.length++;
  };
  let current = context;
  for (let i = start; i < end; i++) {
    const step = captureExecutionBoundary(current, () => {
      if (budget.remaining-- <= 0) throw new ExecutionBudgetError("Array.slice exceeds 4096 positions");
      if (isESString(object)) return [ESArray([ESString((object.value as string).charAt(i))]), current];
      return atIndex(object, i, {
        method: "slice", test: (value, _index, ready) => [ESArray([value]), ready]
      }, current);
    });
    if (isArray(step[0]) || (isESBoolean(step[0]) && step[0].value === false)) {
      append(output, step[0]);
      current = step[1];
      continue;
    }
    return bindNormal(step, (item, after) => withValue(item, after, (selected, ready) => {
      if (forks >= 16) throw new ExecutionBudgetError("Array.slice exceeds 16 unresolved positions");
      const next = output.slice();
      append(next, selected);
      return copy(object, i + 1, end, next, ready, budget, forks + 1);
    }));
  }
  return [ESArray(output), current];
}

// Low-level snapshot helper for known dense ranges and symbolic suffixes.
type SliceResult = TArray<any> & {
  type: string;
  properties: {
    [name: string]: Any;
    [index: number]: Any;
    length: TESNumber;
  };
};

export function* slice(
  self: TArray<any>,
  args: Any[],
  execContext: TExecutionContext
): Generator<never, [SliceResult, TExecutionContext], unknown> {
  if (getSymbolicArrayShape(self, execContext)) {
    const start = concreteBound(args[0]);
    const end = concreteBound(args[1]);
    if (end !== undefined) {
      throw new Error("Symbolic Array.slice does not yet support an end bound");
    }
    return tuple(sliceSymbolicArray(self, start === undefined ? 0 : start, execContext), execContext);
  }
  const elements = getArrayElements(self, execContext);
  if (elements === undefined) {
    throw new Error("Array.slice requires an array with known element positions");
  }
  assertNoInheritedArrayElements(self, elements, execContext);

  const start = concreteBound(args[0]);
  const end = concreteBound(args[1]);
  return tuple(ESArray(elements.slice(start, end), "elements"), execContext);
}

function concreteBound(bound: Any | undefined): number | undefined {
  if (bound === undefined || isUndefined(bound)) {
    return undefined;
  }
  if (isESNumber(bound) && bound.value !== undefined) {
    return bound.value;
  }
  throw new Error("Array.slice requires concrete numeric bounds");
}
