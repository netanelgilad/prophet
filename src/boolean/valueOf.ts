import { registerOrdinaryNames } from "../Object/ordinary-names";
import { withValue } from "../conversion/toString";
import { createError } from "../error/Error";
import { markUnsupportedBoundaryObject, UnsupportedAnalysisError } from "../execution-context/analysis-failure";
import { boxedPrimitive } from "../Function/boxing";
import { ESBuiltinFunction } from "../Function/Function";
import { ordinaryPrototype } from "../Object/setPrototypeOf";
import { ESString } from "../string/String";
import { ESNumber, isESBoolean, isESNull, isESNumber, isESString, isUndefined, ThrownValue } from "../types";
import { ESBoolean, ESBooleanConstructor } from "./ESBoolean";

export function installBooleanValueOf() {
  const prototype = ESBooleanConstructor.properties.prototype;
  // Fresh wrappers and primitive reads share this prototype, but writes
  // to a wrapper never add an own field to the underlying primitive.
  const reserved = new Set(["constructor", "valueOf", "toString", "toLocaleString",
    "hasOwnProperty", "propertyIsEnumerable", "isPrototypeOf", "__proto__",
    "__defineGetter__", "__defineSetter__", "__lookupGetter__", "__lookupSetter__"]);
  registerOrdinaryNames(prototype, key => !reserved.has(key), false);
  const method = ESBuiltinFunction(function*(self, _args, context) {
    return withValue(self, context, (value, branch) => {
      if (isESBoolean(value)) return [value, branch];
      if (value === prototype) return [ESBoolean(false), branch];
      const slot = boxedPrimitive(value);
      if (slot && isESBoolean(slot)) return [slot, branch];
      if (slot || isESNull(value) || isUndefined(value) || isESNumber(value) ||
          isESString(value) || ordinaryPrototype(value)) {
        return [ThrownValue(createError("TypeError", ESString())), branch];
      }
      throw new UnsupportedAnalysisError("Unclassified Boolean.prototype.valueOf receiver");
    });
  });
  Object.assign(method.properties, { name: ESString("valueOf"), length: ESNumber(0) });
  markUnsupportedBoundaryObject(Object.assign(method, {
    unknownProperties: "Boolean.prototype.valueOf API", modeledInheritedProperties: ["call", "apply", "prototype"],
    unmodeledPropertyWrites: ["name", "length", "call", "apply", "prototype"],
    unmodeledOwnPropertyInspection: "Boolean.prototype.valueOf descriptors"
  }));
  Object.assign(prototype.properties, { valueOf: method });
  Object.assign(prototype, { unmodeledPropertyWrites: ["valueOf"] });
}
