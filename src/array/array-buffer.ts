import { tuple } from "@deaven/tuple";
import { createError } from "../error/Error";
import { markUnsupportedBoundaryObject } from "../execution-context/analysis-failure";
import { opaqueReference } from "../execution-context/opaque-reference";
import { ESFunction } from "../Function/Function";
import { hasInstanceSymbol } from "../Object/wellKnownSymbols";
import { ESString } from "../string/String";
import { ESNumber, ThrownValue } from "../types";

// ArrayBuffer called without new throws before converting the length. A
// construct call requires allocation and internal slots, even at length zero.
export function createArrayBufferConstructor() {
  const ctor = ESFunction(function*(_self, _args, context) {
    return tuple(ThrownValue(createError("TypeError", ESString())), context);
  });
  opaqueReference(markUnsupportedBoundaryObject(Object.assign(ctor.properties.prototype, {
    modeledPrototype: true,
    unknownProperties: "ArrayBuffer.prototype API",
    unmodeledPropertyWrites: ["constructor"],
    unmodeledOwnPropertyInspection: "ArrayBuffer.prototype descriptors"
  })));
  Object.assign(ctor.properties, { name: ESString("ArrayBuffer"), length: ESNumber(1) });
  return opaqueReference(markUnsupportedBoundaryObject(Object.assign(ctor, {
    modeledPrototype: true, knownAbsentOwnSymbols: [hasInstanceSymbol],
    unmodeledConstruct: "ArrayBuffer allocation",
    unknownProperties: "ArrayBuffer API",
    modeledInheritedProperties: ["call", "apply"],
    unmodeledPropertyWrites: ["prototype", "name", "length", "call", "apply"],
    unmodeledOwnPropertyInspection: "ArrayBuffer descriptors"
  })));
}
