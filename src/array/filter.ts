import { invoke, readMember } from "../ASTResolvers";
import { coerceToBoolean, ESBoolean } from "../boolean/ESBoolean";
import { isObjectValue, withValue } from "../conversion/toString";
import { createError } from "../error/Error";
import { bindNormal } from "../evaluate";
import { captureExecutionBoundary, ExecutionBudgetError } from "../execution-context/analysis-failure";
import { BranchResult, evaluateBranches } from "../execution-context/branches";
import { TExecutionContext } from "../execution-context/ExecutionContext";
import { ESString } from "../string/String";
import { Any, ESNumber, isArray, isESBoolean, isESNull, isUndefined, ThrownValue, Undefined } from "../types";
import { Array as ESArray, ArrayValue } from "./Array";
import { assertDefaultSpecies } from "./map";
import { arrayBoundary } from "./prototype";
import { atIndex, integer, isSearchValue } from "./search";

// https://tc39.es/ecma262/2025/multipage/indexed-collections.html#sec-array.prototype.filter
export function filter(receiver: Any, args: Any[], context: TExecutionContext): BranchResult {
  const budget = { remaining: 4096 };
  return withValue(receiver, context, (object, branch) => {
    if (isESNull(object) || isUndefined(object)) return [ThrownValue(createError("TypeError", ESString())), branch];
    if (!isObjectValue(object) || (object as {stringData?:boolean}).stringData) {
      return arrayBoundary("filter primitive boxing or exotic receiver");
    }
    return bindNormal(readMember(object, "length", branch, { operation: "Array.filter" }), (length, after) =>
      integer("filter", length, after, (n, ready) =>
        withValue(args[0] || Undefined, ready, (callback, current) => {
          if (!isSearchValue(callback)) return arrayBoundary("filter unclassified callback");
          if (!(callback as {function?:object}).function) return [ThrownValue(createError("TypeError", ESString())), current];
          if (isArray(object)) assertDefaultSpecies(object as ArrayValue, current, "filter");
          const count = Math.min(Math.max(n, 0), Number.MAX_SAFE_INTEGER);
          return collect(object, callback, args[1] || Undefined, 0, count, [], current, budget, 0);
        })));
  });
}

// A miss (including an absent index) contributes false. A hit contributes a
// singleton holding the original pre-callback value, even when it is undefined.
// Only the final result can escape with default species. Keep a private dense
// prefix and copy it before continuing a conditional path.
function collect(object: Any, callback: Any, thisArg: Any, start: number, count: number,
  prefix: Any[], context: TExecutionContext, budget: { remaining: number }, forks: number): BranchResult {
  let current = context;
  const append = (output: Any[], contribution: Any) => {
    if (isArray(contribution)) output.push(((contribution as ArrayValue).value as Any[])[0]);
  };
  for (let i = start; i < count; i++) {
    const step = captureExecutionBoundary(current, () => {
      if (budget.remaining-- <= 0) throw new ExecutionBudgetError("Array.filter exceeds 4096 positions");
      return atIndex(object, i, {
        method: "filter",
        test: (value, index, state) =>
          bindNormal(invoke(callback, [value, ESNumber(index), object], state, thisArg),
            (result, after) => withValue(result, after, (selected, branch) => {
              if (!isSearchValue(selected)) return arrayBoundary("filter unclassified callback result");
              return evaluateBranches(coerceToBoolean(selected, branch.value.knowledge), branch,
                yes => [ESArray([value]), yes], no => [ESBoolean(false), no]);
            }))
      }, current);
    });
    if (isArray(step[0]) || (isESBoolean(step[0]) && step[0].value === false)) {
      append(prefix, step[0]);
      current = step[1];
      continue;
    }
    return bindNormal(step, (choice, after) => withValue(choice, after, (selected, branch) => {
      if (forks >= 16) throw new ExecutionBudgetError("Array.filter exceeds 16 unresolved positions");
      const output = prefix.slice();
      append(output, selected);
      return collect(object, callback, thisArg, i + 1, count, output, branch, budget, forks + 1);
    }));
  }
  return [ESArray(prefix), current];
}
