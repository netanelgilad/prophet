import { tuple } from "@deaven/tuple";
import { createError } from "../error/Error";
import { markUnsupportedBoundaryObject } from "../execution-context/analysis-failure";
import { opaqueReference } from "../execution-context/opaque-reference";
import { ESFunction } from "./Function";
import { hasInstanceSymbol } from "../Object/wellKnownSymbols";
import { ESString } from "../string/String";
import { ESNumber, ThrownValue } from "../types";

type ConstructorName = "ArrayBuffer" | "DataView" | "SharedArrayBuffer" | "FinalizationRegistry";

// These arity-one built-ins require new before inspecting their arguments.
// Construction needs internal slots and effects beyond the identity model.
export function createGuardedConstructor(name: ConstructorName) {
  const ctor = ESFunction(function*(_self, _args, context) {
    return tuple(ThrownValue(createError("TypeError", ESString())), context);
  });
  opaqueReference(markUnsupportedBoundaryObject(Object.assign(ctor.properties.prototype, {
    modeledPrototype: true,
    unknownProperties: name + ".prototype API",
    unmodeledPropertyWrites: ["constructor"],
    unmodeledOwnPropertyInspection: name + ".prototype descriptors"
  })));
  Object.assign(ctor.properties, { name: ESString(name), length: ESNumber(1) });
  return opaqueReference(markUnsupportedBoundaryObject(Object.assign(ctor, {
    modeledPrototype: true, knownAbsentOwnSymbols: [hasInstanceSymbol],
    unmodeledConstruct: name + " allocation",
    unknownProperties: name + " API",
    modeledInheritedProperties: ["call", "apply"],
    unmodeledPropertyWrites: ["prototype", "name", "length", "call", "apply"],
    unmodeledOwnPropertyInspection: name + " descriptors"
  })));
}
