// String initialization can register a partial intrinsic while the heap is loading.
import { markUnsupportedBoundaryObject, unsupportedPropertyError, UnsupportedAnalysisError } from "./analysis-failure";
import { MapData } from "../collection/map-data";
import { Any, WithProperties, ESNumber, TESBoolean, isArray } from "../types";
import { ESBoolean } from "../boolean/ESBoolean";
import { isESObject } from "../Object";
import { isOpaqueReference } from "./opaque-reference";
import { SymbolicArrayShape, symbolicOwnIndexPresence } from "../array/symbolic";
import { TArray } from "../array/Array";
import { ExecutionContext, TExecutionContext } from "./ExecutionContext";
import assert from "assert";
import { resolveBoolean } from "../symbolic";
import { PropertyKeys, appendPropertyKey, isArrayIndex } from "./PropertyKeys";
export { isArrayIndex } from "./PropertyKeys";

// Only explicitly defined ordinary data properties need an override.
// Assignment-created properties have all three attributes set to true.
export type DataAttributes = {
  writable: TESBoolean;
  enumerable: TESBoolean;
  configurable: TESBoolean;
};

export type HeapEntry = {
  mapData?: MapData;
  // Internal [[Prototype]] override, never the constructor's own "prototype" key.
  functionPrototype?: Any;
  attributes?: ReadonlyMap<string, DataAttributes>;
  properties: { [name: string]: Any };
  // A property created on only one path is not an own undefined property on
  // the other path: lookup must still reach its prototype there.
  presence?: { [name: string]: TESBoolean };
  keyOrder?: PropertyKeys;
  // Undefined on an array means its element structure is no longer known.
  elements?: Any[];
  // Current immutable sequence snapshot for a symbolic array with persistent stores.
  symbolicArray?: SymbolicArrayShape;
};

export type Heap = Map<object, HeapEntry>;

// A closed intrinsic can have known standard own names whose values are not
// implemented yet. Keep that knowledge private, separate from guest properties
// and mutable heap presence. A current own replacement can implement such a name.
// Lazy initialization permits intrinsic registration during module cycles.
var partialIntrinsics: WeakMap<object, { label: string; deferred: ReadonlySet<string> }> | undefined;
export function markPartialIntrinsic<T extends WithProperties>(
  value: T, label: string, deferred: ReadonlyArray<string>
): T {
  if (!partialIntrinsics) partialIntrinsics = new WeakMap();
  partialIntrinsics.set(value, { label, deferred: new Set(deferred) });
  return markUnsupportedBoundaryObject(value);
}

// Call only on an absent-own branch. Testing before the presence split would
// discard the usable side of a conditional replacement. Low-level heap presence
// describes modeled storage, not completeness of an intrinsic's JS surface.
export function assertModeledOwnAbsence(value: WithProperties, name: string): void {
  const partial = partialIntrinsics && partialIntrinsics.get(value);
  if (partial && partial.deferred.has(name)) {
    throw unsupportedPropertyError(value, `${partial.label}.${name} is not yet supported`);
  }
}

export function getProperties(value: WithProperties, context: TExecutionContext): { [name: string]: Any } {
  const entry = context.value.heap && context.value.heap.get(value);
  return entry ? entry.properties : value.properties;
}

export function ownPropertyPresence(value: WithProperties, name: string, context: TExecutionContext): TESBoolean {
  if (isArrayIndex(name)) {
    const symbolic = symbolicOwnIndexPresence(value, Number(name), context);
    if (symbolic) return symbolic;
  }
  const entry = context.value.heap && context.value.heap.get(value);
  if (entry && entry.presence && Object.prototype.hasOwnProperty.call(entry.presence, name)) return entry.presence[name];
  return ESBoolean(Object.prototype.hasOwnProperty.call(getProperties(value, context), name));
}

export function dataAttributes(value: WithProperties, context: TExecutionContext) {
  const entry = context.value.heap && context.value.heap.get(value);
  return entry && entry.attributes;
}

export function getPropertyKeys(value: WithProperties, context: TExecutionContext): PropertyKeys {
  const entry = context.value.heap && context.value.heap.get(value);
  return entry && entry.keyOrder || { kind: "keys", keys: Object.keys(getProperties(value, context)) };
}

export function getArrayElements(
  value: TArray<any>,
  context: TExecutionContext
): Any[] | undefined {
  const entry = context.value.heap && context.value.heap.get(value);
  if (entry) return entry.elements;
  return value.shape.kind === "elements" ? value.value as Any[] : undefined;
}

function writeEntry(
  value: object,
  entry: HeapEntry,
  context: TExecutionContext
): TExecutionContext {
  const heap = new Map<object, HeapEntry>(context.value.heap || []);
  heap.set(value, entry);
  return ExecutionContext({ ...context.value, heap });
}

export function writeMapData(target: WithProperties, mapData: MapData, context: TExecutionContext) {
  const prior = context.value.heap && context.value.heap.get(target);
  return writeEntry(target, { ...prior, properties: getProperties(target, context), mapData }, context);
}

// For ordinary objects, interpreted functions, their prototypes and native Errors. The
// caller checks admission and cycles on this path before setting the link.
export function writeInternalPrototype(
  target: WithProperties, parent: Any, context: TExecutionContext
): TExecutionContext {
  const prior = context.value.heap && context.value.heap.get(target);
  return writeEntry(target, { ...prior, properties: getProperties(target, context), functionPrototype: parent }, context);
}

// Keep the original internal name for existing constructor and Error callers.
export const writeFunctionPrototype = writeInternalPrototype;

export const maxArrayVectorLength = 65536;

export function writeArrayElements(
  value: TArray<any>,
  elements: Any[],
  context: TExecutionContext
): TExecutionContext {
  const properties = { ...getProperties(value as TArray<any> & WithProperties, context) };
  Object.keys(properties).forEach(name => {
    if (isArrayIndex(name)) delete properties[name];
  });
  elements.forEach((element, index) => { properties[index] = element; });
  properties.length = ESNumber(elements.length);
  const prior = context.value.heap && context.value.heap.get(value);
  const presence: { [name: string]: TESBoolean } = { ...(prior && prior.presence) };
  Object.keys(presence).forEach(name => { if (isArrayIndex(name) || name === "length") delete presence[name]; });
  // A common index layout does not imply a common order of named keys.
  // Replace only the sorted index prefix on each existing order branch.
  let keyOrder: PropertyKeys | undefined;
  if (prior && prior.keyOrder && prior.keyOrder.kind === "choice") {
    const indices = Object.keys(elements);
    let work = 0;
    const replaceIndices = (order: PropertyKeys, depth: number): PropertyKeys => {
      work += order.kind === "keys" ? 1 + order.keys.length + indices.length : 1;
      if (depth > 32 || work > maxArrayVectorLength) {
        throw new UnsupportedAnalysisError("Array vector key order exceeds the supported work limit");
      }
      if (order.kind === "choice") return {
        ...order, consequent: replaceIndices(order.consequent, depth + 1),
        alternate: replaceIndices(order.alternate, depth + 1)
      };
      return { kind: "keys", keys: indices.concat(order.keys.filter(key => !isArrayIndex(key))) };
    };
    keyOrder = replaceIndices(prior.keyOrder, 0);
  }
  return writeEntry(value, { properties, presence, keyOrder, elements: elements.slice() }, context);
}

// Drop the own value, descriptor, presence and key-order entry together.
// Guest callers handle strict and sloppy rejection before reaching storage.
export function removeProperty(
  value: WithProperties,
  name: string,
  context: TExecutionContext
): TExecutionContext {
  const properties = getProperties(value, context);
  const prior = context.value.heap && context.value.heap.get(value);
  let attributes = prior && prior.attributes;
  if (attributes && attributes.has(name)) {
    if (resolveBoolean(attributes.get(name)!.configurable, context.value.knowledge) !== true) {
      throw new UnsupportedAnalysisError("Direct removal requires a configurable data property");
    }
    const retained = new Map(attributes);
    retained.delete(name);
    attributes = retained.size ? retained : undefined;
  }
  const nextProperties = { ...properties };
  delete nextProperties[name];
  const nextPresence: { [name: string]: TESBoolean } = { ...(prior && prior.presence) };
  delete nextPresence[name];
  const filterOrder = (order: PropertyKeys): PropertyKeys => {
    if (order.kind === "choice") {
      return { ...order, consequent: filterOrder(order.consequent), alternate: filterOrder(order.alternate) };
    }
    return { kind: "keys", keys: order.keys.filter(key => key !== name) };
  };
  return writeEntry(value, {
    ...prior && prior.functionPrototype && { functionPrototype: prior.functionPrototype },
    ...attributes && { attributes },
    properties: nextProperties,
    presence: nextPresence,
    keyOrder: filterOrder(getPropertyKeys(value, context)),
    elements: isArray(value)
      ? getArrayElements(value as WithProperties & TArray<any>, context)
      : undefined
  }, context);
}

export function writeProperty(
  value: WithProperties,
  name: string,
  assigned: Any,
  context: TExecutionContext
): TExecutionContext {
  const properties = getProperties(value, context);
  assert(properties, "Cannot assign a property of null or undefined");
  const prior = context.value.heap && context.value.heap.get(value);
  const attributes = prior && prior.attributes;
  const descriptor = attributes && attributes.get(name);
  if (descriptor && resolveBoolean(descriptor.writable, context.value.knowledge) !== true) {
    throw new UnsupportedAnalysisError("Direct write requires a writable data property");
  }
  const updated = { ...properties, [name]: assigned };
  // With no overrides, the own table already supplies both presence and
  // ECMAScript key order. Keep a fresh table per write, but avoid retaining
  // two redundant copies of its keys at every observed heap snapshot.
  if (isESObject(value) && value.ownPropertyModel === "enumerable-data" &&
      !value.unknownProperties && !value.propertyAccess && !value.hostSlots &&
      !value.wellKnownSymbols && !isOpaqueReference(value) &&
      !(prior && (prior.presence || prior.keyOrder || prior.functionPrototype || attributes || prior.mapData))) {
    return writeEntry(value, { properties: updated }, context);
  }
  return writeEntry(value, {
    ...prior && prior.functionPrototype && { functionPrototype: prior.functionPrototype },
    ...attributes && { attributes },
    properties: updated,
    presence: { ...(prior && prior.presence), [name]: ESBoolean(true) },
    keyOrder: appendPropertyKey(getPropertyKeys(value, context), name),
    elements: isArray(value)
      ? getArrayElements(value as WithProperties & TArray<any>, context)
      : undefined
  }, context);
}

// A redefinition checks configurability, not writability. The caller has
// selected an existing ordinary data slot after descriptor conversion.
// Preserve key order and presence, including the surrounding conditional heap.
export function replaceConfigurableData(
  value: WithProperties, name: string, assigned: Any, descriptor: DataAttributes, context: TExecutionContext
): TExecutionContext {
  const prior = context.value.heap && context.value.heap.get(value);
  const attributes = new Map<string, DataAttributes>(prior && prior.attributes || []);
  const old = attributes.get(name);
  if (resolveBoolean(ownPropertyPresence(value, name, context), context.value.knowledge) !== true ||
      old && resolveBoolean(old.configurable, context.value.knowledge) !== true) {
    throw new UnsupportedAnalysisError("Data redefinition requires a configurable own property");
  }
  attributes.set(name, descriptor);
  const properties = { ...getProperties(value, context), [name]: assigned };
  return writeEntry(value, { ...prior, properties, attributes }, context);
}

// The caller has proved own absence. Keep the immutable key order and value
// update from ordinary storage, then attach the new attributes in this heap.
export function defineDataProperty(
  value: WithProperties, name: string, assigned: Any, descriptor: DataAttributes, context: TExecutionContext
): TExecutionContext {
  const after = writeProperty(value, name, assigned, context);
  const entry = after.value.heap!.get(value)!;
  const attributes = new Map<string, DataAttributes>(entry.attributes || []);
  attributes.set(name, descriptor);
  return writeEntry(value, { ...entry, attributes }, after);
}

// This operation is for complete ordinary array storage whose layout became
// conditional at a join. The caller validates array semantics and length.
export function writeJoinedArrayProperty(
  value: TArray<any> & WithProperties, name: string, assigned: Any, length: Any,
  context: TExecutionContext
): TExecutionContext {
  const prior: HeapEntry = context.value.heap && context.value.heap.get(value) || { properties: value.properties };
  const limit = 4096;
  let work = 0;
  const count = (): void => {
    if (++work > limit) throw new UnsupportedAnalysisError("Joined array storage exceeds the supported work limit");
  };
  // Count before Object.keys, spreads, or recursive key-order copies. Indexed
  // ranges are never enumerated: a large sparse length costs only stored keys.
  for (const key in prior.properties) if (Object.prototype.hasOwnProperty.call(prior.properties, key)) count();
  for (const key in prior.presence) if (Object.prototype.hasOwnProperty.call(prior.presence, key)) count();
  const order = getPropertyKeys(value, context);
  const active = new Set<PropertyKeys>();
  const checkOrder = (current: PropertyKeys, depth: number): void => {
    count();
    if (depth > 32 || active.has(current)) throw new UnsupportedAnalysisError("Joined array key order exceeds the supported work limit");
    if (current.kind === 'keys') { for (let i = 0; i < current.keys.length; i++) count(); return; }
    active.add(current); checkOrder(current.consequent, depth + 1); checkOrder(current.alternate, depth + 1); active.delete(current);
  };
  checkOrder(order, 0);
  const truncates = name === 'length';
  const newLength = (length as ReturnType<typeof ESNumber>).value!;
  const retained = (key: string): boolean => !truncates || !isArrayIndex(key) || Number(key) < newLength;
  const properties: { [key: string]: Any } = Object.create(null);
  const presence: { [key: string]: TESBoolean } = Object.create(null);
  Object.keys(prior.properties).forEach(key => { if (retained(key)) properties[key] = prior.properties[key]; });
  Object.keys(prior.presence || {}).forEach(key => { if (retained(key)) presence[key] = prior.presence![key]; });
  properties.length = length;
  presence.length = ESBoolean(true);
  if (!truncates) { properties[name] = assigned; presence[name] = ESBoolean(true); }
  const updateOrder = (current: PropertyKeys): PropertyKeys => current.kind === 'choice' ? {
    ...current, consequent: updateOrder(current.consequent), alternate: updateOrder(current.alternate)
  } : { kind: 'keys', keys: current.keys.filter(retained) };
  const keyOrder = truncates ? updateOrder(order) : appendPropertyKey(order, name);
  // A length write can remove the last uncertain slot or bring an extreme
  // sparse array back into vector range. Copy stored positions only. A
  // conditional value is fine, but a conditional hole needs the table.
  let elements: Any[] | undefined;
  if (truncates && newLength <= maxArrayVectorLength) {
    const indices = Object.keys(properties).filter(isArrayIndex);
    const present: string[] = [];
    for (const key of indices) {
      const exists = presence[key] ? resolveBoolean(presence[key], context.value.knowledge) : true;
      if (exists === undefined) return writeEntry(value, { properties, presence, keyOrder }, context);
      if (exists) present.push(key);
    }
    elements = new Array<Any>(newLength);
    for (const key of present) elements[Number(key)] = properties[key];
  }
  return writeEntry(value, { properties, presence, keyOrder, elements }, context);
}

export function writeSymbolicArraySnapshot(
  value: WithProperties, shape: SymbolicArrayShape, context: TExecutionContext
): TExecutionContext {
  const prior = context.value.heap && context.value.heap.get(value);
  return writeEntry(value, { ...prior, properties: getProperties(value, context), symbolicArray: shape }, context);
}
