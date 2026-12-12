import { readMember } from "../ASTResolvers";
import { isObjectValue, withValue } from "../conversion/toString";
import { createError } from "../error/Error";
import { bindNormal } from "../evaluate";
import { BranchResult } from "../execution-context/branches";
import { TExecutionContext } from "../execution-context/ExecutionContext";
import { ESString } from "../string/String";
import { strictEquality } from "../symbolic";
import { Any, ESNumber, isESNull, isESString, isUndefined, ThrownValue, Undefined } from "../types";
import { arrayBoundary } from "./prototype";
import { integer, isSearchValue, scan } from "./search";

const operation = "Array.indexOf";

function matches(element: Any, search: Any, context: TExecutionContext): BranchResult {
  return withValue(element, context, (v, branch) => {
    if (!isSearchValue(v)) return arrayBoundary("indexOf unclassified element");
    return [strictEquality(v, search, branch.value.knowledge), branch];
  });
}

// https://tc39.es/ecma262/2025/multipage/indexed-collections.html#sec-array.prototype.indexof
export function indexOf(receiver: Any, args: Any[], context: TExecutionContext): BranchResult {
  const budget = { remaining: 4096 };
  return withValue(receiver, context, (object, branch) => {
    if (isESNull(object) || isUndefined(object)) return [ThrownValue(createError("TypeError", ESString())), branch];
    const visit = (length: number, current: TExecutionContext): BranchResult => {
      if (length === 0) return [ESNumber(-1), current];
      return integer("indexOf", args[1] || Undefined, current, (position, ready) => {
        if (position >= length) return [ESNumber(-1), ready];
        const start = position < 0 ? Math.max(length + position, 0) : position;
        return withValue(args[0] || Undefined, ready, (search, after) => {
          if (!isSearchValue(search)) return arrayBoundary("indexOf unclassified search value");
          return scan(object, {
            method: "indexOf", result: ESNumber,
            test: (element, _index, state) => matches(element, search, state)
          }, start, length, after, budget);
        });
      });
    };
    if (isESString(object) && typeof object.value === "string") return visit(object.value.length, branch);
    if (!isObjectValue(object) || (object as {stringData?:boolean}).stringData) {
      return arrayBoundary("indexOf primitive boxing or exotic receiver");
    }
    return bindNormal(readMember(object, "length", branch, { operation }), (length, after) =>
      integer("indexOf", length, after, (n, ready) => visit(Math.min(Math.max(n, 0), Number.MAX_SAFE_INTEGER), ready)));
  });
}
