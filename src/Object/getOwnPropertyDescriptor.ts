import { protectedField } from "../execution-context/protected-names";
import { originalInstancePrototype } from "./setPrototypeOf";
import { isGetterSlot } from "./getter";
import { hasIntrinsicMethod } from "./intrinsic-methods";
import { symbolDescription } from "./symbol-value";
import { calleeDescriptor } from "../Function/arguments-callee";
import { ESBoolean } from "../boolean/ESBoolean";
import { withValue } from "../conversion/toString";
import { createError } from "../error/Error";
import { isStackAccessor } from "../error/stack-accessor";
import { bindNormal } from "../evaluate";
import { ExecutionBudgetError, UnsupportedAnalysisError } from "../execution-context/analysis-failure";
import { BranchResult, evaluateBranches } from "../execution-context/branches";
import { TExecutionContext } from "../execution-context/ExecutionContext";
import { isOpaqueReference } from '../execution-context/opaque-reference';
import { choiceOf } from '../symbolic';
import { dataAttributes, getArrayElements, getProperties, isArrayIndex, ownPropertyPresence } from "../execution-context/Heap";
import { functionDefinition } from "../Function/definition";
import { ESObject, isESObject } from "../Object";
import { propertyKey } from "../operators/hasProperty";
import { ESString } from "../string/String";
import { ArrayValue, getArrayPrototype } from "../array/Array";
import { getSymbolicArrayShape } from "../array/symbolic";
import { Any, ESNumber, isArray, isESBoolean, isESNull, isESNumber, isESString, isUndefined,
  ThrownValue, Undefined, WithProperties } from "../types";
import { legacyPrototypeDescriptor } from "./getPrototypeOf";
import { getObjectPrototype } from "./prototype";
import { collectionField } from "../collection/reflection";

function unsupported(reason: string): never {
  throw new UnsupportedAnalysisError("Object.getOwnPropertyDescriptor " + reason);
}

// FromPropertyDescriptor constructs a fresh ordinary snapshot. Do not use
// Get here: it would invoke accessors or select an inherited property.
function inspect(target: Any, name: string, context: TExecutionContext): BranchResult {
  if (name === "__proto__" && target === getObjectPrototype()) return [legacyPrototypeDescriptor(), context];
  const callee = name === "callee" && calleeDescriptor(target);
  if (callee) return [callee, context];
  const data = protectedField(target, name, context);
  if (data === null) return [Undefined, context];
  if (data) return [ESObject({ value: data.value, writable: ESBoolean(true),
    enumerable: ESBoolean(data.enumerable), configurable: ESBoolean(true) }), context];
  const field = collectionField(target, name, context);
  if (field === null) return [Undefined, context];
  if (field) {
    const enumerable = ESBoolean(false);
    return [ESObject("get" in field
      ? {get: field.get, set: Undefined, enumerable, configurable: ESBoolean(true)}
      : {value: field.value, writable: ESBoolean(field.writable), enumerable, configurable: ESBoolean(field.configurable)}
    ), context];
  }
  if (isESNumber(target) || isESBoolean(target)) return [Undefined, context];
  if (isESString(target)) {
    if (name !== "length" && !isArrayIndex(name)) return [Undefined, context];
    if (typeof target.value !== "string") return unsupported("requires known string positions");
    if (name !== "length" && Number(name) >= target.value.length) return [Undefined, context];
    return [ESObject({
      value: name === "length" ? ESNumber(target.value.length) : ESString(target.value[Number(name)]),
      writable: ESBoolean(false), enumerable: ESBoolean(name !== "length"), configurable: ESBoolean(false)
    }), context];
  }

  const model = target as WithProperties;
  const fn = functionDefinition(target);
  const metadata = !!fn && (name === "name" || name === "length");
  if (model.propertyAccess || model.hostSlots || model.unknownProperties || model.wellKnownSymbols ||
      model.unmodeledOwnPropertyInspection || model.unmodeledPrototype ||
      model.unmodeledPropertyReads && model.unmodeledPropertyReads.includes(name) ||
      !metadata && model.unmodeledPropertyWrites && model.unmodeledPropertyWrites.includes(name)) {
    return unsupported("requires a modeled own descriptor");
  }
  if (hasIntrinsicMethod(model, name)) return intrinsicMethodDescriptor(model, name, context);
  if (isArray(target) && name === "length") return arrayLengthDescriptor(target as ArrayValue, context);
  const original = originalInstancePrototype(target) && !isOpaqueReference(target);
  if (fn ? name === "prototype" : !original && (!isESObject(target) || model.ownPropertyModel !== "enumerable-data")) {
    return unsupported("requires a modeled own descriptor");
  }
  return evaluateBranches(ownPropertyPresence(model, name, context), context, present =>
    withValue(getProperties(model, present)[name], present, (value, ready) => {
      if (isStackAccessor(value)) return unsupported("cannot inspect a stack accessor");
      if (metadata) return [ESObject({
        value, writable: ESBoolean(false), enumerable: ESBoolean(false), configurable: ESBoolean(true)
      }), ready];
      const table = dataAttributes(model, ready);
      const attributes = table && table.get(name);
      const enumerable = attributes ? attributes.enumerable : ESBoolean(true);
      const configurable = attributes ? attributes.configurable : ESBoolean(true);
      if (attributes && isGetterSlot(value)) {
        return [ESObject({ get: value.get, set: Undefined, enumerable, configurable }), ready];
      }
      if (original) return unsupported("requires a modeled instance prototype descriptor");
      const writable = attributes ? attributes.writable : ESBoolean(true);
      return [ESObject({ value, writable, enumerable, configurable }), ready];
    }), absent => [Undefined, absent]);
}

// Only ordinary assignment is supported for registered methods. Deletion and
// redefinition require separate tracking of the current property attributes.
function intrinsicMethodDescriptor(model: WithProperties, name: string, context: TExecutionContext): BranchResult {
  const table = dataAttributes(model, context);
  const current = getProperties(model, context);
  if (isOpaqueReference(model) || table && table.has(name) ||
      ownPropertyPresence(model, name, context).value !== true ||
      !Object.prototype.hasOwnProperty.call(current, name) || !current[name]) {
    return unsupported("requires ordinary intrinsic method storage");
  }
  return withValue(current[name], context, (value, ready) => {
    // Never expose a VM accessor record or unclassified slot as guest data.
    if (!isESString(value) && !isESNumber(value) && !isESBoolean(value) && !isESNull(value) &&
        !isUndefined(value) && !isArray(value) && !isESObject(value) &&
        (value as {type:string}).type !== "function" && symbolDescription(value) === undefined) {
      return unsupported("requires a data value for an intrinsic method");
    }
    return [ESObject({ value, writable: ESBoolean(true), enumerable: ESBoolean(false),
      configurable: ESBoolean(true) }), ready];
  });
}

// A sparse or branch-joined array may no longer have an elements vector.
// Copy its current length slot, preserving any guarded value in the snapshot.
function arrayLengthDescriptor(array: ArrayValue, context: TExecutionContext): BranchResult {
  const attributes = dataAttributes(array, context);
  if (isOpaqueReference(array) || !array.shape || !array.properties || array.prototype !== getArrayPrototype() ||
      !array.modeledPrototype || array.ownPropertyModel !== "unmodeled" ||
      attributes && attributes.has("length") || ownPropertyPresence(array, "length", context).value !== true) {
    return unsupported("requires a modeled array length");
  }
  const value = getProperties(array, context).length;
  const symbolic = getSymbolicArrayShape(array, context);
  if (!value || !isESNumber(value) || (symbolic ? symbolic.length !== value :
      array.shape.kind !== "elements" || !Array.isArray(array.value) ||
      !array.properties.length || !Object.is(array.properties.length.value, array.value.length))) {
    return unsupported("requires ordinary or symbolic array length storage");
  }
  if (!symbolic) {
    // Initial array storage can differ from the current heap after a write.
    // A joined sparse representation has no vector but every leaf must
    // still be a valid array length.
    const elements = getArrayElements(array, context);
    const pending: Any[] = [value];
    let visits = 0;
    while (pending.length) {
      if (++visits > 256) throw new ExecutionBudgetError("Array length descriptor exceeds 256 choice nodes");
      const length = pending.pop()!;
      const choice = choiceOf(length);
      if (choice) {
        pending.push(choice.consequent, choice.alternate);
        continue;
      }
      if (!isESNumber(length) || typeof length.value !== "number" || !Number.isInteger(length.value) ||
          length.value < 0 || length.value > 0xffffffff || Object.is(length.value, -0) ||
          (elements !== undefined && (!Array.isArray(elements) || elements.length !== length.value))) {
        return unsupported("requires coherent current array length storage");
      }
    }
  }
  return [ESObject({
    value, writable: ESBoolean(true), enumerable: ESBoolean(false), configurable: ESBoolean(false)
  }), context];
}

// Key coercion can synchronously re-enter the intrinsic through guest code.
let activeCalls = 0;
export function getOwnPropertyDescriptor(args: Any[], context: TExecutionContext): BranchResult {
  if (activeCalls >= 16) throw new ExecutionBudgetError("Object.getOwnPropertyDescriptor exceeds 16 nested calls");
  activeCalls++;
  try {
    return withValue(args[0] || Undefined, context, (target, branch) => {
      if (isUndefined(target) || isESNull(target)) {
        return [ThrownValue(createError("TypeError", ESString())), branch];
      }
      return bindNormal(propertyKey(args[1] || Undefined, branch, "Object.getOwnPropertyDescriptor"),
        (key, converted) => withValue(key, converted, (name, ready) => {
          if (!isESString(name) || typeof name.value !== "string") return unsupported("requires a concrete key");
          return inspect(target, name.value, ready);
        }));
    });
  } finally {
    activeCalls--;
  }
}
