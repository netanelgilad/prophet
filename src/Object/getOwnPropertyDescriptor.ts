import { collectionSizeDescriptor } from "../collection/intrinsics";
import { ESBoolean } from "../boolean/ESBoolean";
import { withValue } from "../conversion/toString";
import { createError } from "../error/Error";
import { isStackAccessor } from "../error/stack-accessor";
import { bindNormal } from "../evaluate";
import { ExecutionBudgetError, UnsupportedAnalysisError } from "../execution-context/analysis-failure";
import { BranchResult, evaluateBranches } from "../execution-context/branches";
import { TExecutionContext } from "../execution-context/ExecutionContext";
import { dataAttributes, getProperties, isArrayIndex, ownPropertyPresence } from "../execution-context/Heap";
import { functionDefinition } from "../Function/definition";
import { ESObject, isESObject } from "../Object";
import { propertyKey } from "../operators/hasProperty";
import { ESString } from "../string/String";
import { Any, ESNumber, isESBoolean, isESNull, isESNumber, isESString, isUndefined,
  ThrownValue, Undefined, WithProperties } from "../types";

function unsupported(reason: string): never {
  throw new UnsupportedAnalysisError("Object.getOwnPropertyDescriptor " + reason);
}

// FromPropertyDescriptor constructs a fresh ordinary snapshot. Do not use
// Get here: it would invoke accessors or select an inherited property.
function inspect(target: Any, name: string, context: TExecutionContext): BranchResult {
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
      !metadata && model.unmodeledPropertyWrites && model.unmodeledPropertyWrites.includes(name) ||
      (fn ? name === "prototype" : !isESObject(target) || model.ownPropertyModel !== "enumerable-data")) {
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
