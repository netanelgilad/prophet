import { assertJoinedExpression } from "../array/joined-write";
import { withValue } from "../conversion/toString";
import { ExecutionBudgetError, UnsupportedAnalysisError } from "../execution-context/analysis-failure";
import { BranchResult, evaluateBranches } from "../execution-context/branches";
import { TExecutionContext } from "../execution-context/ExecutionContext";
import { getPropertyKeys, ownPropertyPresence, writeProperty } from "../execution-context/Heap";
import { isOpaqueReference } from "../execution-context/opaque-reference";
import { PropertyKeys } from "../execution-context/PropertyKeys";
import { ESObject } from "../Object";
import { withKeyOrder } from "../Object/enumeration";
import { Any, ESNull, ESNumber, isESBoolean, isESNumber, isESString, isUndefined, TESBoolean, WithProperties } from "../types";

function unsupported(): never {
  throw new UnsupportedAnalysisError("EventEmitter.on requires pristine writable function fields");
}

const fields = ["_events", "_eventsCount"];

// Node 24.21 first addListener on an interpreted function with copied
// emitter data fields. Public slots are the only state here. Never attach
// private emitter state or mutate the shared function across paths.
export function firstFunctionListener(target: WithProperties, event: Any, listener: Any,
  context: TExecutionContext): BranchResult {
  if (isOpaqueReference(target) || target.propertyAccess || target.hostSlots || target.unknownProperties ||
      target.unmodeledPrototype || target.unmodeledOwnPropertyInspection || target.wellKnownSymbols ||
      fields.some(key => target.unmodeledPropertyReads && target.unmodeledPropertyReads.includes(key) ||
        target.unmodeledPropertyWrites && target.unmodeledPropertyWrites.includes(key))) return unsupported();
  const entry = context.value.heap && context.value.heap.get(target);
  if (!entry || !entry.properties || entry.elements || entry.symbolicArray || entry.mapData ||
      entry.attributes && !(entry.attributes instanceof Map)) return unsupported();

  // writeProperty copies both tables. Reject malformed supplied storage
  // before accessing fields or invoking any host getter.
  let work = 65536;
  function charge() {
    if (--work < 0) throw new ExecutionBudgetError("EventEmitter function storage budget");
  }
  for (const table of [entry.properties, entry.presence]) {
    if (!table) continue;
    for (const key of Object.getOwnPropertyNames(table)) {
      charge();
      const slot = Object.getOwnPropertyDescriptor(table, key)!;
      if (!slot.enumerable || !slot.value || table === entry.presence && !isESBoolean(slot.value)) return unsupported();
    }
  }
  const stored = entry.properties;
  const order = getPropertyKeys(target, context);
  function checkOrder(node: PropertyKeys, depth: number): void {
    charge();
    if (depth > 16 || !node) return unsupported();
    if (node.kind === "keys" && Array.isArray(node.keys)) {
      const names = new Set<string>();
      for (const name of node.keys) {
        charge();
        if (typeof name !== "string" || names.has(name) || !Object.prototype.hasOwnProperty.call(stored, name)) return unsupported();
        names.add(name);
      }
      return;
    }
    if (node.kind !== "choice" || !node.condition || !isESBoolean(node.condition)) return unsupported();
    assertJoinedExpression(node.condition, charge, unsupported);
    checkOrder(node.consequent, depth + 1);
    checkOrder(node.alternate, depth + 1);
  }
  checkOrder(order, 0);
  const required: TESBoolean[] = [];
  for (const key of fields) {
    if (!Object.prototype.hasOwnProperty.call(entry.properties, key)) return unsupported();
    const value = entry.properties[key];
    assertJoinedExpression(value, charge, unsupported);
    required.push(ownPropertyPresence(target, key, context));
    const attrs = entry.attributes && entry.attributes.get(key);
    if (!attrs && entry.attributes && entry.attributes.has(key)) return unsupported();
    if (attrs) {
      for (const field of ["writable", "enumerable", "configurable"]) {
        const flag = Object.getOwnPropertyDescriptor(attrs, field);
        if (!flag || !flag.value || !isESBoolean(flag.value)) return unsupported();
        required.push(flag.value);
      }
    }
  }
  for (const bit of required) assertJoinedExpression(bit, charge, unsupported);
  const register = (index: number, branch: TExecutionContext): BranchResult => {
    if (index < required.length) return evaluateBranches(required[index], branch,
      next => register(index + 1, next), unsupported);
    return withValue(entry.properties._events, branch, (events, empty) => {
      if (!isUndefined(events)) return unsupported();
      return withValue(entry.properties._eventsCount, empty, (count, ready) => {
        if (!isESNumber(count) || count.value !== 0) return unsupported();
        return withValue(event, ready, (name, selected) => {
          if (!isESString(name) || typeof name.value !== "string" ||
              name.value === "newListener" || name.value === "removeListener") return unsupported();
          const table = Object.assign(ESObject(), { prototype: ESNull });
          let after = writeProperty(target, "_events", table, selected);
          after = writeProperty(target, "_eventsCount", ESNumber(0), after);
          after = writeProperty(table, name.value, listener, after);
          return [target, writeProperty(target, "_eventsCount", ESNumber(1), after)];
        });
      });
    });
  };
  return withKeyOrder(order, context, (keys, branch) =>
    fields.every(name => keys.includes(name)) ? register(0, branch) : unsupported());
}
