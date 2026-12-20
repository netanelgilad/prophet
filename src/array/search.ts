import { readMember } from "../ASTResolvers";
import { ESBoolean } from "../boolean/ESBoolean";
import { classifiedNumber } from "../conversion/classifiedNumber";
import { isObjectValue, withValue } from "../conversion/toString";
import { bindNormal } from "../evaluate";
import { captureExecutionBoundary, ExecutionBudgetError } from "../execution-context/analysis-failure";
import { BranchResult, evaluateBranches } from "../execution-context/branches";
import { TExecutionContext } from "../execution-context/ExecutionContext";
import { ownPropertyPresence } from "../execution-context/Heap";
import { prototypeOf } from "../Object/prototype";
import { ESString } from "../string/String";
import { resolveBoolean } from "../symbolic";
import { Any, isArray, isESBoolean, isESNull, isESNumber, isESString, isUndefined, TESBoolean, WithProperties } from "../types";
import { ArrayValue } from "./Array";
import { arrayBoundary, hasDefaultArrayPrototypeIndexedLookup } from "./prototype";

interface IndexedVisitor {
  method: "indexOf" | "some" | "every" | "filter" | "reduce" | "slice";
  test(element: Any, index: number, context: TExecutionContext): BranchResult;
}

interface Search extends IndexedVisitor {
  result(index: number): Any;
}

export function isSearchValue(v: Any) {
  return isObjectValue(v) || isESNumber(v) || isESString(v) || isUndefined(v) || isESNull(v) || isESBoolean(v);
}

export function integer(method: Search["method"] | "splice", value: Any, context: TExecutionContext,
  next: (number: number, after: TExecutionContext) => BranchResult): BranchResult {
  return bindNormal(classifiedNumber(value, context, "Array." + method, detail => arrayBoundary(method + " " + detail)), (number, after) =>
    withValue(number, after, (n, ready) => {
      if (!isESNumber(n) || typeof n.value !== "number") return arrayBoundary(method + " open length or position");
      return next(Math.trunc(n.value) || 0, ready);
    }));
}

// HasProperty followed by Get for ordinary data. A hole only becomes a
// miss after all reachable prototype objects establish own absence.
export function atIndex(receiver: Any, index: number, search: IndexedVisitor, context: TExecutionContext,
  seen: Any[] = []): BranchResult {
  const name = String(index), operation = "Array." + search.method;
  return withValue(receiver, context, (value, branch) => {
    if (isESNull(value)) return [ESBoolean(false), branch];
    if (!isObjectValue(value) || seen.includes(value)) return arrayBoundary(search.method + " invalid or cyclic prototype");
    if (seen.length >= 128) throw new ExecutionBudgetError(operation + " prototype traversal exceeds 128 objects");
    // Joined finite arrays keep per-key presence even if the layouts differ.
    const object = value as WithProperties;
    if (!object.properties || (object.propertyAccess && !hasDefaultArrayPrototypeIndexedLookup(value)) ||
        (object.unmodeledPropertyReads && object.unmodeledPropertyReads.includes(name)) ||
        (isArray(value) && (value as ArrayValue).shape.kind !== 'elements')) {
      return arrayBoundary(search.method + " unmodeled indexed presence");
    }
    return evaluateBranches(ownPropertyPresence(object, name, branch), branch,
      present => bindNormal(readMember(value, name, present, { operation }),
        (element, ready) => search.test(element, index, ready)),
      absent => {
        if (object.unknownProperties || object.unmodeledPrototype || isArray(value) && !object.modeledPrototype) {
          return arrayBoundary(search.method + " unresolved inherited index");
        }
        return atIndex(prototypeOf(value, absent), index, search, absent, seen.concat([value]));
      });
  });
}

export function scan(receiver: Any, search: Search, start: number, length: number, context: TExecutionContext,
  budget: { remaining: number }, forks = 0): BranchResult {
  // Charge visited positions, not declared length. A sparse, long receiver
  // can still yield an immediate match or a short suffix without allocation.
  const operation = "Array." + search.method;
  let current = context;
  for (let i = start; i < length; i++) {
    // A later stop must retain the prefix of already completed callbacks.
    if (budget.remaining-- <= 0) return captureExecutionBoundary(current, () => {
      throw new ExecutionBudgetError(operation + " exceeds 4096 positions");
    });
    const result = captureExecutionBoundary(current, () => isESString(receiver)
      ? search.test(ESString((receiver.value as string).charAt(i)), i, current)
      : atIndex(receiver, i, search, current));
    if (isESBoolean(result[0])) {
      current = result[1];
      const known = resolveBoolean(result[0], current.value.knowledge);
      if (known === true) return [search.result(i), current];
      if (known === false) continue;
    }
    // Continue scanning only where the prefix did not match. Keep a
    // separate bound on nested conditional joins and partial completions.
    return bindNormal(result, (hit, after) => {
      if (forks >= 16) throw new ExecutionBudgetError(operation + " exceeds 16 unresolved positions");
      return evaluateBranches(hit as TESBoolean, after,
        found => [search.result(i), found],
        miss => scan(receiver, search, i + 1, length, miss, budget, forks + 1));
    });
  }
  return [search.result(-1), current];
}
