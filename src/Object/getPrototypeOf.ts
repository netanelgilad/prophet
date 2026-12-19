import { createReflectApply } from "../Function/apply";
import { isObjectValue, withValue } from "../conversion/toString";
import { createError, isConstructedError, isErrorPrototype } from "../error/Error";
import { markUnsupportedBoundaryObject, UnsupportedAnalysisError } from "../execution-context/analysis-failure";
import { isOpaqueReference, opaqueReference } from "../execution-context/opaque-reference";
import { sloppyBoxPrototypes } from "../Function/boxing";
import { functionDefinition } from "../Function/definition";
import { ESBuiltinFunction } from "../Function/Function";
import { getFunctionPrototype } from "../Function/prototype";
import { ESObject } from "../Object";
import { ESString } from "../string/String";
import { ESNumber, isESBoolean, isESNull, isESNumber, isESString, isUndefined, ThrownValue, Undefined, WithProperties } from "../types";
import { withInternalPrototype } from "./prototype";
import { ordinaryPrototype } from "./setPrototypeOf";
import { symbolDescription } from "./symbol-value";

// Object.getPrototypeOf applies ToObject. Reflect.getPrototypeOf instead
// requires an object. Neither performs a property read on the receiver.
export function prototypeReader(box: boolean) {
  const method = ESBuiltinFunction(function*(_receiver, args, context) {
    return withValue(args[0] || Undefined, context, (target, branch) => {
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
          (isConstructedError(target) || isErrorPrototype(target)) && isOpaqueReference(target) ||
          (!model.modeledPrototype && (model.unknownProperties ||
            (!ordinaryPrototype(target) && !isConstructedError(target) && !isErrorPrototype(target) &&
              !functionDefinition(target) && target !== getFunctionPrototype())))) {
        throw new UnsupportedAnalysisError("getPrototypeOf requires a known prototype link");
      }
      return withInternalPrototype(target, branch, (parent, ready) => [parent, ready]);
    });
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
