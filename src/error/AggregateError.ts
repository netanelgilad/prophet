import { markUnsupportedBoundaryObject, UnsupportedAnalysisError } from "../execution-context/analysis-failure";
import { opaqueReference } from "../execution-context/opaque-reference";
import { ESFunction } from "../Function/Function";
import { hasInstanceSymbol } from "../Object/wellKnownSymbols";
import { ESString } from "../string/String";
import { ESNumber } from "../types";
import { getErrorConstructor } from "./Error";

// AggregateError has the NativeError prototype links but a distinct call
// algorithm: consuming the errors iterable may execute arbitrary guest code.
// Expose the intrinsic identity without substituting ordinary Error creation.
export function createAggregateErrorConstructor() {
  const parent = getErrorConstructor("Error");
  const ctor = ESFunction(function*() {
    throw new UnsupportedAnalysisError("AggregateError call requires iterable errors");
  });
  const prototype = ctor.properties.prototype;
  Object.assign(prototype.properties, { name: ESString("AggregateError"), message: ESString("") });
  opaqueReference(markUnsupportedBoundaryObject(Object.assign(prototype, {
    prototype: parent.properties.prototype, modeledPrototype: true,
    unknownProperties: "AggregateError.prototype API",
    modeledInheritedProperties: ["toString"],
    unmodeledPropertyWrites: ["constructor", "name", "message", "toString"],
    unmodeledOwnPropertyInspection: "AggregateError.prototype descriptors"
  })));
  Object.assign(ctor.properties, { name: ESString("AggregateError"), length: ESNumber(2) });
  return opaqueReference(markUnsupportedBoundaryObject(Object.assign(ctor, {
    prototype: parent, modeledPrototype: true, knownAbsentOwnSymbols: [hasInstanceSymbol],
    unmodeledConstruct: "AggregateError construction requires iterable errors",
    unknownProperties: "AggregateError API",
    modeledInheritedProperties: ["call", "apply"],
    unmodeledPropertyWrites: ["prototype", "name", "length", "call", "apply"],
    unmodeledOwnPropertyInspection: "AggregateError descriptors"
  })));
}
