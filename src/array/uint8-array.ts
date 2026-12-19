import { tuple } from "@deaven/tuple";
import { createError } from "../error/Error";
import { markUnsupportedBoundaryObject, UnsupportedAnalysisError } from "../execution-context/analysis-failure";
import { opaqueReference } from "../execution-context/opaque-reference";
import { ESBuiltinFunction } from "../Function/Function";
import { ESString } from "../string/String";
import { ThrownValue, WithProperties } from "../types";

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
export function createUint8ArrayConstructor() {
  const from = partial(ESBuiltinFunction(function*() {
    throw new UnsupportedAnalysisError("TypedArray.from requires a modeled typed array constructor");
  }), "TypedArray.from");
  const parent = partial(ESBuiltinFunction(function*() {
    throw new UnsupportedAnalysisError("Abstract typed array constructor");
  }), "TypedArray");
  Object.assign(parent, { nonConstructible: false, unmodeledConstruct: "TypedArray construction" });
  Object.assign(parent.properties, { from });

  const constructor = partial(ESBuiltinFunction(function*(_self, _args, context) {
    return tuple(ThrownValue(createError("TypeError", ESString())), context);
  }), "Uint8Array", ["from"]);
  return Object.assign(constructor, {
    prototype: parent, nonConstructible: false, unmodeledConstruct: "Uint8Array construction"
  });
}
