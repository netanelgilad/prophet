import { withValue } from "../conversion/toString";
import { createError } from "../error/Error";
import { markUnsupportedBoundaryObject, UnsupportedAnalysisError } from "../execution-context/analysis-failure";
import { TExecutionContext } from "../execution-context/ExecutionContext";
import { getProperties } from "../execution-context/Heap";
import { isOpaqueReference, opaqueReference } from "../execution-context/opaque-reference";
import { ESBuiltinFunction } from "../Function/Function";
import { createIterator } from "../iterator";
import { getObjectPrototype, prototypeOf } from "../Object/prototype";
import { Any, ESNumber, isESNull, isESString, isUndefined, ThrownValue, WithProperties } from "../types";
import { ESString, getStringPrototype } from "./String";

let method: Any | undefined;

function checkString(value: Any, context: TExecutionContext) {
  const prototype = getStringPrototype();
  if ((value !== prototype && (!isESString(value) || prototypeOf(value, context) !== prototype)) ||
      prototypeOf(prototype, context) !== getObjectPrototype() ||
      !isESNull(prototypeOf(getObjectPrototype(), context))) {
    throw new UnsupportedAnalysisError("String iterator requires a known string receiver");
  }
  for (const link of [value, prototype, getObjectPrototype()] as WithProperties[]) {
    if (isOpaqueReference(link) || link.hostSlots || link.propertyAccess ||
        link.unmodeledPrototype || link.unknownProperties || link.modeledPrototype === false ||
        link.wellKnownSymbols && link.wellKnownSymbols.size) {
      throw new UnsupportedAnalysisError("String iterator requires an ordinary symbol lookup");
    }
  }
}

export function stringIteratorMethod(value: Any, context: TExecutionContext) {
  if (!isESString(value) && value !== getStringPrototype()) return;
  checkString(value, context);
  if (!method) {
    const fn = ESBuiltinFunction(function*(self, _args, branch) {
      return withValue(self, branch, (receiver, current) => {
        if (isUndefined(receiver) || isESNull(receiver)) {
          return [ThrownValue(createError("TypeError", ESString())), current];
        }
        checkString(receiver, current);
        // The prototype is itself a boxed empty string. Unlike a primitive,
        // its conversion can execute a guest replacement or throw.
        const prototype = getStringPrototype();
        if (receiver === prototype && getProperties(prototype, current).toString !== prototype.properties.toString) {
          throw new UnsupportedAnalysisError("String iterator requires the original prototype conversion");
        }
        return [createIterator("String"), current];
      });
    });
    Object.assign(fn.properties, {name: ESString("[Symbol.iterator]"), length: ESNumber(0)});
    method = opaqueReference(markUnsupportedBoundaryObject(Object.assign(fn, {
      modeledPrototype: true, unknownProperties: "String iterator method metadata",
      modeledInheritedProperties: ["call", "apply", "prototype"],
      unmodeledOwnPropertyInspection: "String iterator method descriptors",
      unmodeledPropertyWrites: ["call", "apply", "prototype", "length", "name"]
    })));
  }
  return method;
}
