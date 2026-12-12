import { invoke, readMember } from "../ASTResolvers";
import { isObjectValue, withValue } from "../conversion/toString";
import { createError } from "../error/Error";
import { bindNormal } from "../evaluate";
import { captureExecutionBoundary, ExecutionBudgetError } from "../execution-context/analysis-failure";
import { BranchResult } from "../execution-context/branches";
import { TExecutionContext } from "../execution-context/ExecutionContext";
import { ESString } from "../string/String";
import { Any, ESNumber, isArray, isESBoolean, isESNull, isUndefined, ThrownValue, Undefined } from "../types";
import { Array as ESArray, ArrayValue } from "./Array";
import { arrayBoundary } from "./prototype";
import { atIndex, integer, isSearchValue } from "./search";

function typeError(context: TExecutionContext): BranchResult {
  return [ThrownValue(createError("TypeError", ESString())), context];
}

// https://tc39.es/ecma262/2025/multipage/indexed-collections.html#sec-array.prototype.reduce
export function reduce(receiver: Any, args: Any[], context: TExecutionContext): BranchResult {
  const budget = { remaining: 4096 };
  return withValue(receiver, context, (object, branch) => {
    if (isESNull(object) || isUndefined(object)) return typeError(branch);
    if (!isObjectValue(object) || (object as {stringData?:boolean}).stringData) {
      return arrayBoundary("reduce primitive boxing or exotic receiver");
    }
    return bindNormal(readMember(object, "length", branch, { operation: "Array.reduce" }), (length, after) =>
      integer("reduce", length, after, (n, ready) =>
        withValue(args[0] || Undefined, ready, (callback, current) => {
          if (!isSearchValue(callback)) return arrayBoundary("reduce unclassified callback");
          if (!(callback as {function?:object}).function) return typeError(current);
          const count = Math.min(Math.max(n, 0), Number.MAX_SAFE_INTEGER);
          return fold(object, callback, 0, count, args[1], current, budget, 0);
        })));
  });
}

// Host undefined means the accumulator has not been seeded. Guest undefined
// is an ordinary VM value and may be either the seed or any callback result.
// atIndex returns false for a hole. Wrap present results privately so that a
// conditional hole can never be confused with a callback returning false.
function fold(object: Any, callback: Any, start: number, count: number, seed: Any | undefined,
  context: TExecutionContext, budget: { remaining: number }, forks: number): BranchResult {
  let current = context, accumulator = seed;
  for (let i = start; i < count; i++) {
    const prior = accumulator;
    const step = captureExecutionBoundary(current, () => {
      if (budget.remaining-- <= 0) throw new ExecutionBudgetError("Array.reduce exceeds 4096 positions");
      return atIndex(object, i, {
        method: "reduce",
        test: (value, index, state) => prior === undefined ? [ESArray([value]), state] :
          bindNormal(invoke(callback, [prior, value, ESNumber(index), object], state, Undefined),
            (result, after) => [ESArray([result]), after])
      }, current);
    });
    if (isArray(step[0]) || isESBoolean(step[0])) {
      if (isArray(step[0])) accumulator = ((step[0] as ArrayValue).value as Any[])[0];
      current = step[1];
      continue;
    }
    return bindNormal(step, (choice, after) => withValue(choice, after, (selected, branch) => {
      if (forks >= 16) throw new ExecutionBudgetError("Array.reduce exceeds 16 unresolved positions");
      const next = isArray(selected) ? ((selected as ArrayValue).value as Any[])[0] : prior;
      return fold(object, callback, i + 1, count, next, branch, budget, forks + 1);
    }));
  }
  return accumulator === undefined ? typeError(current) : [accumulator, current];
}
