import { markPartialIntrinsic } from "../execution-context/Heap";
import { isOpaqueReference, opaquePrototypeWrites, opaqueStrings } from "../execution-context/opaque-reference";
import { ownPropertyNames } from "./own-names";
import { getOwnPropertyDescriptor } from "./getOwnPropertyDescriptor";
import { defineCreatedProperties, defineProperty } from "./defineProperty";
import { resolveBoolean } from "../symbolic";
import { ExecutionBudgetError, markUnsupportedBoundaryObject, UnsupportedAnalysisError } from "../execution-context/analysis-failure";
import { ESFunction, ESBuiltinFunction } from "../Function/Function";
import { Any, isArray, Undefined, ThrownValue, ESNumber, isUndefined, isESNull, isESString, isESBoolean, isESNumber } from "../types";
import { tuple } from "@deaven/tuple";
import { isObjectValue, withValue } from "../conversion/toString";
import { ESObject, isESObject } from "../Object";
import { checkCreationChain } from "./prototype";
import { ordinaryPrototype, setPrototypeOf } from "./setPrototypeOf";
import { withEnumerableOwnProperties } from "./enumeration";
import { createError, isErrorPrototype, isConstructedError } from "../error/Error";
import { ESString } from "../string/String";
import { arrayOwnKeys } from "../array/own-keys";
import { Array as ESArray, ArrayValue } from "../array/Array";
import { ownPropertyPresence } from "../execution-context/Heap";
import { assumeInContext, BranchResult, evaluateBranches } from "../execution-context/branches";
import { TExecutionContext } from "../execution-context/ExecutionContext";

export const ObjectConstructor = ESFunction(function*(
  _self: Any,
  args: Any[],
  execContext
) {
  return withValue(args[0] || Undefined, execContext, (value, context) => {
    if (isUndefined(value) || isESNull(value)) return tuple(ESObject(), context);
    if (isObjectValue(value)) return tuple(value, context);
    // Returning a primitive would let new Object fall back to an ordinary
    // receiver, incorrectly claiming e.g. a string wrapper has no indexed keys.
    if ((value as {type:string}).type === "symbol") throw new UnsupportedAnalysisError("Object symbol boxing");
    throw new Error("Object primitive wrapper construction is not yet supported");
  });
});

// These primitives box without symbol keys. Ordinary guest data objects
// currently admit only string keys. Partial host tables, including those
// with complete enumerable string lists, cannot establish symbol absence.
const objectSymbols = markUnsupportedBoundaryObject(ESBuiltinFunction(function*(_self, args, context) {
  return withValue(args[0] || Undefined, context, (value, branch) => {
    if (isUndefined(value) || isESNull(value)) {
      return [ThrownValue(createError("TypeError", ESString())), branch];
    }
    const stringKeysOnly = isESObject(value) && !isOpaqueReference(value) &&
      value.ownPropertyModel === "enumerable-data" && ordinaryPrototype(value);
    if (!isESNumber(value) && !isESBoolean(value) && !isESString(value) && !stringKeysOnly) {
      throw new UnsupportedAnalysisError("Object.getOwnPropertySymbols requires known own symbol keys");
    }
    return [ESArray<Any>([]), branch];
  });
}));
Object.assign(objectSymbols.properties, { length: ESNumber(1), name: ESString("getOwnPropertySymbols") });
Object.assign(objectSymbols, {
  unknownProperties: "Object.getOwnPropertySymbols metadata",
  modeledInheritedProperties: ["call", "apply", "prototype"],
  unmodeledOwnPropertyInspection: "Object.getOwnPropertySymbols descriptors",
  unmodeledPropertyWrites: ["name", "length", "call", "apply", "prototype"]
});

const objectNames = markUnsupportedBoundaryObject(ESBuiltinFunction(function*(_self, args, context) {
  return ownPropertyNames(args[0] || Undefined, context);
}));
Object.assign(objectNames.properties, { name: ESString("getOwnPropertyNames"), length: ESNumber(1) });
Object.assign(objectNames, {
  unknownProperties: "Object.getOwnPropertyNames metadata",
  modeledInheritedProperties: ["call", "apply", "bind", "constructor", "prototype"],
  unmodeledOwnPropertyInspection: "Object.getOwnPropertyNames descriptors",
  unmodeledPropertyReads: ["caller", "arguments"],
  unmodeledPropertyWrites: ["name", "length", "prototype", "caller", "arguments"]
});

const objectKeys = ESBuiltinFunction(function*(_self, args, context) {
  return withValue(args[0] || Undefined, context, (value, initial) => {
    if (isUndefined(value) || isESNull(value)) {
      return [ThrownValue(createError("TypeError", ESString("Cannot convert undefined or null to object"))), initial];
    }
    if (isArray(value)) return arrayOwnKeys(value as ArrayValue, initial);
    const listed = opaqueStrings(value);
    if (listed) return [ESArray(listed.map(key => ESString(key))), initial];
    let remainingForks = 128;
    return withEnumerableOwnProperties(value, initial, (source, candidates, afterKeys) => {
      // Known presence is linear work even for large dictionaries. Only
      // unresolved keys need separate output buffers and continuations.
      const collect = (start: number, keys: string[], current: TExecutionContext): BranchResult => {
        for (let index = start; index < candidates.length; index++) {
          const key = candidates[index];
          const presence = ownPropertyPresence(source, key, current);
          const known = resolveBoolean(presence, current.value.knowledge);
          if (known === undefined) {
            if (--remainingForks < 0) throw new ExecutionBudgetError("Object.keys exceeds 128 unresolved presence checks");
            return evaluateBranches(presence, current,
              yes => collect(index + 1, keys.concat(key), yes),
              no => collect(index + 1, keys.slice(), no));
          }
          current = assumeInContext(current, presence, known);
          if (known) keys.push(key);
        }
        return [ESArray(keys.map(key => ESString(key))), current];
      };
      return collect(0, [], afterKeys);
    });
  });
});
Object.assign(objectKeys.properties, { name: ESString("keys"), length: ESNumber(1) });
Object.assign(objectKeys, {
  unmodeledPropertyReads: ["caller", "arguments"],
  unmodeledPropertyWrites: ["name", "length", "caller", "arguments"]
});
const objectGetOwnPropertyDescriptor = markUnsupportedBoundaryObject(ESBuiltinFunction(function*(_self, args, context) {
  return getOwnPropertyDescriptor(args, context);
}));
Object.assign(objectGetOwnPropertyDescriptor.properties, { name: ESString("getOwnPropertyDescriptor"), length: ESNumber(2) });
Object.assign(objectGetOwnPropertyDescriptor, {
  unknownProperties: "Object.getOwnPropertyDescriptor metadata",
  modeledInheritedProperties: ["call", "apply", "bind", "constructor", "prototype"],
  unmodeledOwnPropertyInspection: "Object.getOwnPropertyDescriptor descriptors",
  unmodeledPropertyReads: ["caller", "arguments"],
  unmodeledPropertyWrites: ["name", "length", "caller", "arguments"]
});
const objectDefineProperty = markUnsupportedBoundaryObject(ESBuiltinFunction(function*(_self, args, context) {
  return defineProperty(args, context);
}));
Object.assign(objectDefineProperty.properties, { name: ESString("defineProperty"), length: ESNumber(3) });
Object.assign(objectDefineProperty, {
  unknownProperties: "Object.defineProperty metadata",
  modeledInheritedProperties: ["call", "constructor", "prototype"],
  unmodeledOwnPropertyInspection: "Object.defineProperty descriptors",
  unmodeledPropertyReads: ["caller", "arguments"],
  unmodeledPropertyWrites: ["name", "length", "caller", "arguments"]
});

// https://tc39.es/ecma262/multipage/fundamental-objects.html#sec-object.create
// Keep the internal prototype link separate from a property named "prototype".
// Do not inspect inherited fields, copy their values or invoke the prototype.
const objectCreate = markUnsupportedBoundaryObject(ESBuiltinFunction(function*(_self, args, context) {
  return withValue(args[0] || Undefined, context, (proto, branch) => {
    if (isUndefined(proto) || isESBoolean(proto) || isESNumber(proto) || isESString(proto)) {
      return [ThrownValue(createError("TypeError", ESString())), branch];
    }
    if (!isESNull(proto) && !ordinaryPrototype(proto) && !isErrorPrototype(proto) && !isConstructedError(proto) && !opaquePrototypeWrites(proto)) {
      throw new UnsupportedAnalysisError("Object.create requires a null or ordinary prototype");
    }
    checkCreationChain(proto, branch, true);
    return withValue(args[1] || Undefined, branch, (properties, ready) => {
      // ToObject(null) throws. A nonempty string's first enumerable index
      // contains a primitive, which cannot be a property descriptor.
      if (isESNull(properties) || (isESString(properties) && typeof properties.value === "string" && properties.value.length)) {
        return [ThrownValue(createError("TypeError", ESString())), ready];
      }
      const target = Object.assign(ESObject(), { prototype: proto });
      // Boxed numbers, booleans and empty strings have no enumerable keys.
      if (!isUndefined(properties) && !isESBoolean(properties) && !isESNumber(properties) &&
          !(isESString(properties) && properties.value === "")) {
        return defineCreatedProperties(target, properties, ready);
      }
      return [target, ready];
    });
  });
}));
Object.assign(objectCreate.properties, { name: ESString("create"), length: ESNumber(2) });
Object.assign(objectCreate, {
  unknownProperties: "Object.create metadata",
  modeledInheritedProperties: ["call", "constructor", "prototype"],
  unmodeledOwnPropertyInspection: "Object.create descriptors",
  unmodeledPropertyReads: ["caller", "arguments"],
  unmodeledPropertyWrites: ["name", "length", "caller", "arguments"]
});

const objectSetPrototypeOf = markUnsupportedBoundaryObject(ESBuiltinFunction(function*(_self, args, context) {
  return setPrototypeOf(args, context);
}));
Object.assign(objectSetPrototypeOf.properties, { name: ESString("setPrototypeOf"), length: ESNumber(2) });
Object.assign(objectSetPrototypeOf, {
  unknownProperties: "Object.setPrototypeOf metadata",
  modeledInheritedProperties: ["call", "constructor", "prototype"],
  unmodeledOwnPropertyInspection: "Object.setPrototypeOf descriptors",
  unmodeledPropertyReads: ["caller", "arguments"],
  unmodeledPropertyWrites: ["name", "length", "caller", "arguments"]
});
Object.assign(ObjectConstructor.properties, {
  getOwnPropertyNames: objectNames, getOwnPropertySymbols: objectSymbols, getOwnPropertyDescriptor: objectGetOwnPropertyDescriptor,
  create: objectCreate, keys: objectKeys, defineProperty: objectDefineProperty, setPrototypeOf: objectSetPrototypeOf
});
// Object.assign also copies enumerable symbols. A string-only key list
// cannot support it, and a missing property would imply the wrong feature test.
markPartialIntrinsic(ObjectConstructor, "Object", ["assign"]);
