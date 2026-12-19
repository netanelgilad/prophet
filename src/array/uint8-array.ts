import { tuple } from "@deaven/tuple";
import { createError } from "../error/Error";
import { markUnsupportedBoundaryObject, UnsupportedAnalysisError } from "../execution-context/analysis-failure";
import { opaqueReference } from "../execution-context/opaque-reference";
import { ESBuiltinFunction } from "../Function/Function";
import { ESString } from "../string/String";
import { ESNumber, ThrownValue, WithProperties } from "../types";

function partial(fn: WithProperties, label: string, inherited: string[] = []) {
  return opaqueReference(markUnsupportedBoundaryObject(Object.assign(fn, {
    unknownProperties: label + " API",
    modeledPrototype: true,
    unmodeledOwnPropertyInspection: label + " descriptors",
    modeledInheritedProperties: ["call", ...inherited],
    unmodeledPropertyWrites: ["call", "from"]
  })));
}

// Keep %TypedArray%.from on the internal parent. No array data, instance
// prototype or writable descriptor is inferred from these function identities.
export function createTypedArrayConstructors() {
  const from = partial(ESBuiltinFunction(function*() {
    throw new UnsupportedAnalysisError("TypedArray.from requires a modeled typed array constructor");
  }), "TypedArray.from");
  const parent = partial(ESBuiltinFunction(function*() {
    throw new UnsupportedAnalysisError("Abstract typed array constructor");
  }), "TypedArray");
  Object.assign(parent, { nonConstructible: false, unmodeledConstruct: "TypedArray construction" });
  Object.assign(parent.properties, { from });

  function concrete(name: string) {
    const constructor = partial(ESBuiltinFunction(function*(_self, _args, context) {
      return tuple(ThrownValue(createError("TypeError", ESString())), context);
    }), name, ["from"]);
    Object.assign(constructor.properties, { name: ESString(name), length: ESNumber(3) });
    return Object.assign(constructor, {
      prototype: parent, nonConstructible: false, unmodeledConstruct: name + " construction",
      unmodeledPropertyWrites: ["call", "from", "name", "length"]
    });
  }

  return {
    Int8Array: concrete("Int8Array"),
    Uint8Array: concrete("Uint8Array"),
    Uint8ClampedArray: concrete("Uint8ClampedArray"),
    Int16Array: concrete("Int16Array"),
    Uint16Array: concrete("Uint16Array"),
    Int32Array: concrete("Int32Array"),
    Uint32Array: concrete("Uint32Array"),
    Float16Array: concrete("Float16Array"),
    Float32Array: concrete("Float32Array"),
    Float64Array: concrete("Float64Array"),
    BigInt64Array: concrete("BigInt64Array"),
    BigUint64Array: concrete("BigUint64Array")
  };
}
