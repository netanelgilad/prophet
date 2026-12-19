import { calleeDescriptor } from "../Function/arguments-callee";
import { collectionSizeDescriptor } from "../collection/intrinsics";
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

function unsupported(reason: string): never {
  throw new UnsupportedAnalysisError("Object.getOwnPropertyDescriptor " + reason);
}

// FromPropertyDescriptor constructs a fresh ordinary snapshot. Do not use
// Get here: it would invoke accessors or select an inherited property.
function inspect(target: Any, name: string, context: TExecutionContext): BranchResult {
  if (name === "__proto__" && target === getObjectPrototype()) return [legacyPrototypeDescriptor(), context];
  const callee = name === "callee" && calleeDescriptor(target);
  if (callee) return [callee, context];
  const size = name === "size" && collectionSizeDescriptor(target);
  if (size) return [size, context];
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
  if (isArray(target) && name === "length") return arrayLengthDescriptor(target as ArrayValue, context);
  if (fn ? name === "prototype" : !isESObject(target) || model.ownPropertyModel !== "enumerable-data") {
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
      const slot = value as {type: string; get: Any};
      if (slot.type === "function-getter") {
        return [ESObject({ get: slot.get, set: Undefined, enumerable, configurable }), ready];
      }
      const writable = attributes ? attributes.writable : ESBoolean(true);
      return [ESObject({ value, writable, enumerable, configurable }), ready];
    }), absent => [Undefined, absent]);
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
