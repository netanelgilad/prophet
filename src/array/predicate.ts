import { invoke, readMember } from "../ASTResolvers";
import { coerceToBoolean, ESBoolean } from "../boolean/ESBoolean";
import { isObjectValue, withValue } from "../conversion/toString";
import { createError } from "../error/Error";
import { bindNormal } from "../evaluate";
import { BranchResult } from "../execution-context/branches";
import { TExecutionContext } from "../execution-context/ExecutionContext";
import { negate } from "../symbolic";
import { ESString } from "../string/String";
import { Any, ESNumber, isESNull, isUndefined, ThrownValue, Undefined } from "../types";
import { arrayBoundary } from "./prototype";
import { integer, isSearchValue, scan } from "./search";

// https://tc39.es/ecma262/2025/multipage/indexed-collections.html#sec-array.prototype.some
// https://tc39.es/ecma262/2025/multipage/indexed-collections.html#sec-array.prototype.every
export function arrayPredicate(method: "some" | "every", receiver: Any, args: Any[], context: TExecutionContext): BranchResult {
  // some stops on a witness, every on a counterexample. Only invert actual
  // callback results, since absent indices must continue for both methods.
  const every = method === "every";
  const budget = { remaining: 4096 };
  return withValue(receiver, context, (object, branch) => {
    if (isESNull(object) || isUndefined(object)) return [ThrownValue(createError("TypeError", ESString())), branch];
    // A boxed primitive would have to be observable as the third argument.
    if (!isObjectValue(object) || (object as {stringData?:boolean}).stringData) {
      return arrayBoundary(method + " primitive boxing or exotic receiver");
    }
    // Length conversion can mutate the receiver or throw before IsCallable.
    return bindNormal(readMember(object, "length", branch, { operation: "Array." + method }), (length, after) =>
      integer(method, length, after, (n, ready) =>
        withValue(args[0] || Undefined, ready, (callback, current) => {
          if (!isSearchValue(callback)) return arrayBoundary(method + " unclassified callback");
          if (!(callback as {function?:object}).function) return [ThrownValue(createError("TypeError", ESString())), current];
          const count = Math.min(Math.max(n, 0), Number.MAX_SAFE_INTEGER);
          return scan(object, {
            method,
            result: index => ESBoolean(every ? index < 0 : index >= 0),
            test: (value, index, state) =>
              bindNormal(invoke(callback, [value, ESNumber(index), object], state, args[1] || Undefined),
                (result, next) => withValue(result, next, (v, end) => {
                  if (!isSearchValue(v)) return arrayBoundary(method + " unclassified callback result");
                  const truth = coerceToBoolean(v, end.value.knowledge);
                  return [every ? negate(truth, end.value.knowledge) : truth, end];
                }))
          }, 0, count, current, budget);
        })));
  });
}
