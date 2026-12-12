import { Any, ESNumber, FunctionImplementation, isESNumber, isESString, isUndefined, Undefined } from "../types";
import { classifiedNumber } from "../conversion/classifiedNumber";
import { withValue } from "../conversion/toString";
import { bindNormal } from "../evaluate";
import { ExecutionBudgetError, UnsupportedAnalysisError } from "../execution-context/analysis-failure";
import { BranchResult } from "../execution-context/branches";
import { ESString, TESString } from "./String";

function unsupported(detail: string): never {
  throw new UnsupportedAnalysisError("String.substr does not yet support " + detail);
}

function integer(value: Any): number {
  if (!isESNumber(value) || typeof value.value !== "number") return unsupported("open positions");
  return Math.trunc(value.value) || 0;
}

function concrete(text: string, start: number, count: number) {
  const from = start < 0 ? Math.max(text.length + start, 0) : Math.min(start, text.length);
  return text.slice(from, from + count);
}

function extract(receiver: TESString, start: number, count: number): string {
  const value = receiver.value;
  if (typeof value === "string") {
    if (value.length > 65536) throw new ExecutionBudgetError("String.substr receiver exceeds 65536 UTF-16 units");
    return concrete(value, start, count);
  }
  if (!value) return unsupported("open input strings");
  // Legacy segments have no guaranteed length at an unknown leaf. Collect
  // only the concrete edges. A negative offset is relative to the full end.
  if (value.length > 4096) throw new ExecutionBudgetError("String.substr exceeds 4096 segments");
  let known = 0, open = false;
  const prefix: string[] = [], suffix: string[] = [];
  for (const part of value) {
    if (!part || !isESString(part) || part.value !== undefined && typeof part.value !== "string") return unsupported("nested or unclassified segments");
    if (part.value === undefined) {
      open = true;
      suffix.length = 0;
    } else {
      known += part.value.length;
      if (known > 65536) throw new ExecutionBudgetError("String.substr receiver exceeds 65536 UTF-16 units");
      (open ? suffix : prefix).push(part.value);
    }
  }
  if (count === 0 || start === Infinity) return "";
  const head = prefix.join("");
  if (!open) return concrete(head, start, count);
  if (start === -Infinity) start = 0;
  if (start >= 0 && start + count <= head.length) return head.slice(start, start + count);
  const tail = suffix.join("");
  if (start < 0 && -start <= tail.length) return tail.slice(tail.length + start, tail.length + start + count);
  return unsupported("positions crossing an open segment");
}

// https://tc39.es/ecma262/2025/multipage/additional-ecmascript-features-for-web-browsers.html#sec-string.prototype.substr
// Primitive receivers use the VM's legacy method entry. Convert both arguments
// before checking precision, since length can throw even when start is open.
export const substr: FunctionImplementation<TESString> = function*(self, args, context) {
  return withValue(self, context, (receiver, branch) => {
    if (!isESString(receiver)) return unsupported("non-string receivers");
    return bindNormal(classifiedNumber(args[0] || Undefined, branch, "String.substr", unsupported), (start, after) =>
      withValue(args[1] || Undefined, after, (length, current) => {
        // Undefined defaults only when supplied directly, never as the
        // primitive result of a length object's valueOf or toString.
        const converted: BranchResult = isUndefined(length) ? [ESNumber(Infinity), current] :
          classifiedNumber(length, current, "String.substr", unsupported);
        return bindNormal(converted, (count, ready) =>
          withValue(start, ready, (from, chosen) =>
            withValue(count, chosen, (n, final) =>
              [ESString(extract(receiver, integer(from), Math.max(integer(n), 0))), final])));
      }));
  });
};
