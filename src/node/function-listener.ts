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
import { resolveBoolean } from "../symbolic";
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
  if (!entry) return unsupported();

  // Writes copy storage. Check raw tables and selection metadata without
  // invoking supplied JavaScript accessors, including those on other keys.
  let work = 65536;
  function charge() {
    if (--work < 0) throw new ExecutionBudgetError("EventEmitter function storage budget");
  }
  function data(object: object, key: string) {
    charge();
    if (!object || typeof object !== "object") return unsupported();
    const slot = Object.getOwnPropertyDescriptor(object, key);
    if (!slot) return key in object ? unsupported() : undefined;
    if (!slot.enumerable || !("value" in slot)) return unsupported();
    return slot.value;
  }
  function keys(object: object) {
    if (!object || typeof object !== "object" || Object.getOwnPropertySymbols(object).length) return unsupported();
    const proto = Object.getPrototypeOf(object);
    if (proto !== null && proto !== Object.prototype) return unsupported();
    return Object.getOwnPropertyNames(object);
  }
  function inspect(value: Any, depth = 0): void {
    if (depth > 32 || typeof data(value,"type") !== "string") return unsupported();
    const literal = data(value,"value");
    if (isESBoolean(value) && literal !== undefined && typeof literal !== "boolean") return unsupported();
    const expression = data(value,"expression");
    if (!expression) return;
    for (const key of keys(expression)) {
      const part = data(expression,key);
      if (part && typeof part === "object") inspect(part,depth + 1);
    }
    if (expression.kind === "select" && (!expression.condition || !isESBoolean(expression.condition) ||
        !expression.consequent || !expression.alternate)) return unsupported();
  }
  function validate(value: Any, boolean = false) {
    inspect(value);
    if (boolean && !isESBoolean(value)) return unsupported();
    assertJoinedExpression(value, charge, unsupported);
  }
  for (const key of keys(entry)) data(entry,key);
  if (!entry.properties || entry.elements || entry.symbolicArray || entry.mapData ||
      entry.attributes && (Object.getPrototypeOf(entry.attributes) !== Map.prototype ||
        Reflect.ownKeys(entry.attributes).length)) return unsupported();
  if (entry.attributes) {
    // A bare Object.create(Map.prototype) lacks Map internal slots.
    try { Map.prototype.has.call(entry.attributes, "_events"); }
    catch { return unsupported(); }
  }
  for (const key of keys(entry.properties)) {
    const slot = data(entry.properties,key);
    if (!slot || typeof slot !== "object") return unsupported();
  }
  if (entry.presence) for (const key of keys(entry.presence)) {
    validate(data(entry.presence,key), true);
  }
  const stored = entry.properties;
  const order = getPropertyKeys(target, context);
  function checkOrder(node: PropertyKeys, depth: number): void {
    charge();
    if (depth > 16 || !node) return unsupported();
    for (const key of keys(node)) data(node,key);
    if (node.kind === "keys" && Array.isArray(node.keys)) {
      // appendPropertyKey and Set consume the supplied array through its
      // methods and iterator. Require only dense own indices and length.
      if (Object.getPrototypeOf(node.keys) !== Array.prototype ||
          Reflect.ownKeys(node.keys).length !== node.keys.length + 1) return unsupported();
      const names = new Set<string>();
      for (let i=0; i<node.keys.length; i++) {
        const name = data(node.keys,String(i));
        if (typeof name !== "string" || names.has(name) || !Object.prototype.hasOwnProperty.call(stored, name)) return unsupported();
        names.add(name);
      }
      return;
    }
    if (node.kind !== "choice") return unsupported();
    validate(node.condition, true);
    checkOrder(node.consequent, depth + 1);
    checkOrder(node.alternate, depth + 1);
  }
  checkOrder(order, 0);
  const required: TESBoolean[] = [];
  for (const key of fields) {
    if (!Object.prototype.hasOwnProperty.call(entry.properties, key)) return unsupported();
    const value = entry.properties[key];
    validate(value);
    required.push(ownPropertyPresence(target, key, context));
    const attrs = entry.attributes && entry.attributes.get(key);
    if (!attrs && entry.attributes && entry.attributes.has(key)) return unsupported();
    if (attrs) {
      for (const field of ["writable", "enumerable", "configurable"]) {
        required.push(data(attrs,field));
      }
    }
  }
  for (const bit of required) validate(bit, true);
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
  return withKeyOrder(order, context, (ordered, branch) => {
    const present = new Set(ordered);
    for (const name of Object.keys(stored)) {
      charge();
      if (!present.has(name) && resolveBoolean(ownPropertyPresence(target, name, branch), branch.value.knowledge) !== false) {
        return unsupported();
      }
    }
    return fields.every(name => present.has(name)) ? register(0, branch) : unsupported();
  });
}
