import { createReflectApply } from "../Function/apply";
import { isObjectValue, withValue } from "../conversion/toString";
import { createError, isConstructedError, isErrorPrototype } from "../error/Error";
import { markUnsupportedBoundaryObject, UnsupportedAnalysisError } from "../execution-context/analysis-failure";
import { opaqueReference, isOpaqueReference } from "../execution-context/opaque-reference";
import { sloppyBoxPrototypes } from "../Function/boxing";
import { functionDefinition } from "../Function/definition";
import { ESBuiltinFunction } from "../Function/Function";
import { getFunctionPrototype } from "../Function/prototype";
import { ESObject } from "../Object";
import { ESString } from "../string/String";
import { Any, ESNumber, isESBoolean, isESNull, isESNumber, isESString, isUndefined, ThrownValue, Undefined, WithProperties } from "../types";
import { withInternalPrototype } from "./prototype";
import { ordinaryPrototype, originalInstancePrototype } from "./setPrototypeOf";
import { symbolDescription } from "./symbol-value";
import { ESBoolean } from "../boolean/ESBoolean";
import { TExecutionContext } from "../execution-context/ExecutionContext";

function readPrototype(value: Any, context: TExecutionContext, box: boolean) {
  return withValue(value, context, (target, branch) => {
    const primitive = isESBoolean(target) ? sloppyBoxPrototypes.boolean :
      isESString(target) ? sloppyBoxPrototypes.string :
      isESNumber(target) ? sloppyBoxPrototypes.number :
      symbolDescription(target) !== undefined ? (target as WithProperties).prototype : undefined;
    if (primitive && box) return [primitive, branch];
    if (primitive || isESNull(target) || isUndefined(target)) {
      return [ThrownValue(createError("TypeError", ESString())), branch];
    }
    const model = target as WithProperties;
    if (!isObjectValue(target) || model.unmodeledPrototype ||
        (!model.modeledPrototype && (isOpaqueReference(target) || model.unknownProperties ||
          (!ordinaryPrototype(target) && !originalInstancePrototype(target) && !isConstructedError(target) && !isErrorPrototype(target) &&
            !functionDefinition(target) && target !== getFunctionPrototype())))) {
      throw new UnsupportedAnalysisError("getPrototypeOf requires a known prototype link");
    }
    return withInternalPrototype(target, branch, (parent, ready) => [parent, ready]);
  });
}

// Object.getPrototypeOf applies ToObject. Reflect.getPrototypeOf instead
// requires an object. Neither performs a property read on the receiver.
export function prototypeReader(box: boolean) {
  const method = ESBuiltinFunction(function*(_receiver, args, context) {
    return readPrototype(args[0] || Undefined, context, box);
  });
  Object.assign(method.properties, { name:ESString("getPrototypeOf"), length:ESNumber(1) });
  return markUnsupportedBoundaryObject(Object.assign(method, {
    unknownProperties:"getPrototypeOf metadata", modeledInheritedProperties:["call","apply","prototype"],
    unmodeledPropertyWrites:["length","name","call","apply","prototype"],
    unmodeledOwnPropertyInspection:"getPrototypeOf descriptors"
  }));
}

export function createReflect() {
  return opaqueReference(markUnsupportedBoundaryObject(Object.assign(
    ESObject({ apply:createReflectApply(), getPrototypeOf:prototypeReader(false) }, "unmodeled"), {
      unknownProperties:"Reflect API", unmodeledPropertyWrites:["apply","getPrototypeOf"],
      unmodeledOwnPropertyInspection:"Reflect descriptors"
    })));
}

// Annex B.2.2.1. Descriptor objects are fresh, while their functions are
// shared across observations within the realm.
function legacyMethod(getter: boolean) {
  const fn = ESBuiltinFunction(function*(receiver, _args, context) {
    if (!getter) throw new UnsupportedAnalysisError("Object.prototype.__proto__ setter");
    return readPrototype(receiver, context, true);
  });
  Object.assign(fn.properties, {
    name: ESString(getter ? "get __proto__" : "set __proto__"), length: ESNumber(getter ? 0 : 1)
  });
  return markUnsupportedBoundaryObject(Object.assign(fn, {
    unknownProperties: "__proto__ accessor metadata",
    modeledInheritedProperties: ["call", "apply", "bind", "constructor", "prototype"],
    unmodeledPropertyWrites: ["name", "length", "call", "apply", "bind", "constructor", "prototype"],
    unmodeledOwnPropertyInspection: "__proto__ accessor descriptors"
  }));
}

let accessor: {type: string; get: WithProperties; set: WithProperties} | undefined;
export function legacyPrototypeAccessor() {
  if (!accessor) accessor = { type: "prototype-accessor", get: legacyMethod(true), set: legacyMethod(false) };
  return accessor;
}

export function legacyPrototypeDescriptor() {
  const { get, set } = legacyPrototypeAccessor();
  return ESObject({ get, set, enumerable: ESBoolean(false), configurable: ESBoolean(true) });
}
