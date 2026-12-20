import { protectedNames } from "../execution-context/protected-names";
import { Array as ESArray, ArrayValue } from "../array/Array";
import { assertJoinedExpression } from "../array/joined-write";
import { arrayOwnKeys } from "../array/own-keys";
import { withValue } from "../conversion/toString";
import { withKeyObservation } from "../effects";
import { createError } from "../error/Error";
import { ExecutionBudgetError, UnsupportedAnalysisError } from "../execution-context/analysis-failure";
import { assumeInContext, BranchResult, evaluateBranches } from "../execution-context/branches";
import { TExecutionContext } from "../execution-context/ExecutionContext";
import { getProperties, getPropertyKeys, isArrayIndex, maxArrayVectorLength, ownPropertyPresence } from "../execution-context/Heap";
import { isOpaqueReference } from "../execution-context/opaque-reference";
import { PropertyKeys } from "../execution-context/PropertyKeys";
import { isESObject } from "../Object";
import { ESString } from "../string/String";
import { resolveBoolean } from "../symbolic";
import { Any, isArray, isESBoolean, isESNull, isESNumber, isESString, isUndefined, ThrownValue, WithProperties } from "../types";
import { ordinaryPrototype } from "./setPrototypeOf";
import { symbolDescription } from "./symbol-value";

function incomplete(): never {
  throw new UnsupportedAnalysisError("Object.getOwnPropertyNames requires complete own string keys");
}

function snapshot(keys: ReadonlyArray<string>) {
  if (keys.length > maxArrayVectorLength) throw new ExecutionBudgetError("Object.getOwnPropertyNames exceeds result budget");
  return ESArray(keys.map(key => ESString(key)));
}

// Never perform Get, inspect inherited values, or apply the enumerable filter.
// The current order can differ by branch even when every key is present.
function ordinaryNames(target: WithProperties, context: TExecutionContext): BranchResult {
  return withKeyObservation(target, context, (started, finish) => {
    let work = 262144, forks = 128;
    function charge() {
      if (--work < 0) throw new ExecutionBudgetError("Object.getOwnPropertyNames exceeds storage budget");
    }
    const table = getProperties(target, started);
    if (!table || typeof table !== "object") return incomplete();
    const stored = Object.getOwnPropertyNames(table);
    for (const key of stored) {
      charge();
      // VM accessors are values in the property table. A host getter is not.
      const descriptor = Object.getOwnPropertyDescriptor(table, key)!;
      if (!descriptor.enumerable || !descriptor.value) return incomplete();
    }
    const entry = started.value.heap && started.value.heap.get(target);
    if (entry && entry.presence) {
      for (const key of Object.getOwnPropertyNames(entry.presence)) {
        charge();
        const present = Object.getOwnPropertyDescriptor(entry.presence, key)!.value;
        if (!present || !isESBoolean(present)) return incomplete();
        assertJoinedExpression(present, charge, incomplete);
        if (!Object.prototype.hasOwnProperty.call(table, key) &&
            resolveBoolean(present, started.value.knowledge) !== false) return incomplete();
      }
    }
    function visit(order: PropertyKeys, current: TExecutionContext, depth: number): BranchResult {
      if (!order) return incomplete();
      if (order.kind === "choice") {
        if (!order.condition || !isESBoolean(order.condition)) return incomplete();
        assertJoinedExpression(order.condition, charge, incomplete);
        if (depth >= 16 || --forks < 0) throw new ExecutionBudgetError("Object.getOwnPropertyNames exceeds order budget");
        return evaluateBranches(order.condition, current,
          yes => visit(order.consequent, yes, depth + 1), no => visit(order.alternate, no, depth + 1));
      }
      if (order.kind !== "keys" || !Array.isArray(order.keys)) return incomplete();
      const seen = new Set<string>();
      let last = -1;
      for (const key of order.keys) {
        charge();
        if (typeof key !== "string" || seen.has(key) || !Object.prototype.hasOwnProperty.call(table, key)) return incomplete();
        seen.add(key);
        if (isArrayIndex(key)) {
          if (Number(key) <= last) return incomplete();
          last = Number(key);
        } else last = Infinity;
      }
      // The merged table can also hold keys from unselected branches.
      for (const key of stored) {
        charge();
        if (!seen.has(key) && resolveBoolean(ownPropertyPresence(target, key, current), current.value.knowledge) !== false) {
          return incomplete();
        }
      }
      const collect = (start: number, keys: string[], branch: TExecutionContext): BranchResult => {
        for (let i = start; i < order.keys.length; i++) {
          charge();
          const key = order.keys[i];
          const present = ownPropertyPresence(target, key, branch);
          const known = resolveBoolean(present, branch.value.knowledge);
          if (known === undefined) {
            if (--forks < 0) throw new ExecutionBudgetError("Object.getOwnPropertyNames exceeds presence budget");
            return evaluateBranches(present, branch,
              yes => collect(i + 1, keys.concat(key), yes),
              no => collect(i + 1, keys.slice(), no));
          }
          branch = assumeInContext(branch, present, known);
          if (known) keys.push(key);
        }
        const result = snapshot(keys);
        return [result, finish(result, branch)];
      };
      return collect(0, [], current);
    }
    return visit(getPropertyKeys(target, started), started, 0);
  });
}

// https://tc39.es/ecma262/multipage/fundamental-objects.html#sec-object.getownpropertynames
export function ownPropertyNames(input: Any, context: TExecutionContext): BranchResult {
  return withValue(input, context, (target, branch) => {
    if (isESNull(target) || isUndefined(target)) {
      return [ThrownValue(createError("TypeError", ESString("Cannot convert undefined or null to object"))), branch];
    }
    if (isOpaqueReference(target)) return incomplete();
    if (isESNumber(target) || isESBoolean(target) || symbolDescription(target) !== undefined) {
      return [snapshot([]), branch];
    }
    if (isESString(target)) {
      if (typeof target.value !== "string") return incomplete();
      if (target.value.length >= maxArrayVectorLength) throw new ExecutionBudgetError("Object.getOwnPropertyNames exceeds string budget");
      const keys: string[] = [];
      for (let i = 0; i < target.value.length; i++) keys.push(String(i));
      keys.push("length");
      return [snapshot(keys), branch];
    }
    if (isArray(target)) return arrayOwnKeys(target as ArrayValue, branch, "Object.getOwnPropertyNames");
    const names = protectedNames(target, branch);
    if (names) return withKeyObservation(target, branch, (started, finish) => {
      const result = snapshot(names);
      return [result, finish(result, started)];
    });
    if (!isESObject(target) || target.ownPropertyModel !== "enumerable-data" || !ordinaryPrototype(target)) return incomplete();
    return ordinaryNames(target, branch);
  });
}
