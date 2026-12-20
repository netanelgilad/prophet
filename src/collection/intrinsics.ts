import { functionDefinition } from "../Function/definition";
import { symbolDescription } from "../Object/symbol-value";
import { mapOperation } from "./map";
import { withValue } from "../conversion/toString";
import { isOpaqueReference, opaqueReference } from "../execution-context/opaque-reference";
import { createIterator } from "../iterator";
import { hasInstanceSymbol } from "../Object/wellKnownSymbols";
import { prototypeOf } from "../Object/prototype";
import { createError } from "../error/Error";
import { markUnsupportedBoundaryObject, UnsupportedAnalysisError } from "../execution-context/analysis-failure";
import { BranchResult } from "../execution-context/branches";
import { TExecutionContext } from "../execution-context/ExecutionContext";
import { ESBuiltinFunction, ESFunction } from "../Function/Function";
import { ESObject } from "../Object";
import { ordinaryPrototype } from "../Object/setPrototypeOf";
import { ESString } from "../string/String";
import { Any, ESNumber, isArray, isESBoolean, isESNull, isESNumber, isESString, isUndefined, ThrownValue, Undefined, WithProperties } from "../types";
import { registerCollectionFields } from "./reflection";

// Only these identities have the trusted immutable model. A shape match or
// inherited constructor reference cannot establish an intrinsic descriptor.
const sizeGetters = new WeakMap<object, Any>();
const intrinsics = new WeakSet<object>();

// Brands are immutable identities. Mutable Map entries live in the context heap.
type ConstructibleCollection = "Map" | "Set" | "WeakMap";
const instances = new WeakMap<object, WithProperties>();
const iteratorMethods = new WeakMap<object, Any>();

export function collectionIteratorMethod(receiver: Any, context: TExecutionContext) {
  const parent = instances.get(receiver);
  const method = iteratorMethods.get(parent || receiver);
  if (method && ((parent && prototypeOf(receiver, context) !== parent) ||
      (receiver as WithProperties).wellKnownSymbols || (parent && parent.wellKnownSymbols))) {
    throw new UnsupportedAnalysisError("Unresolved collection iterator lookup");
  }
  return method;
}

function emptyCollection(name: ConstructibleCollection, prototype: WithProperties) {
  const object = opaqueReference(markUnsupportedBoundaryObject(Object.assign(ESObject(undefined, "unmodeled"), {
    prototype, modeledPrototype: true,
    unknownProperties: name + " instance API",
    modeledInheritedProperties: ["constructor",
      ...(name === "WeakMap" ? [] : ["keys", "values", "entries", "forEach"]),
      ...(name === "Set" ? [] : ["get", "set", "has", "delete"])],
    unmodeledOwnPropertyInspection: name + " instance descriptors",
    propertyAccess: {
      read(key: string, context: TExecutionContext, receiver?: Any): BranchResult | undefined {
        if (key !== "size" || name === "WeakMap") return;
        if (receiver !== object || prototypeOf(object, context) !== prototype) {
          throw new UnsupportedAnalysisError(name + " size requires the original receiver and prototype");
        }
        return name === "Map" ? mapOperation(object, "get size", [], context) : [ESNumber(0), context];
      },
      write() { throw new UnsupportedAnalysisError(name + " instance mutation"); }
    }
  })));
  instances.set(object, prototype);
  return object;
}

export function isCollectionIntrinsic(value: Any) {
  return intrinsics.has(value);
}

function typeError(context: TExecutionContext): BranchResult {
  return [ThrownValue(createError("TypeError", ESString())), context];
}

// These prototypes lack the instance slots their methods require. A plain
// guest object cannot acquire those slots by copying or borrowing methods.
// An arbitrary embedding value, however, proves nothing about its slots.
function checkReceiver(receiver: Any, context: TExecutionContext): BranchResult {
  if (instances.has(receiver) || intrinsics.has(receiver) || isUndefined(receiver) || isESNull(receiver) ||
      isESNumber(receiver) || isESBoolean(receiver) || isESString(receiver) ||
      symbolDescription(receiver) !== undefined ||
      (!isOpaqueReference(receiver) && (isArray(receiver) || functionDefinition(receiver) || ordinaryPrototype(receiver)))) return typeError(context);
  throw new UnsupportedAnalysisError("Collection receiver internal slots are not modeled");
}

function metadata(fn: WithProperties, name: string, length: number) {
  intrinsics.add(fn);
  Object.assign(fn.properties, { name: ESString(name), length: ESNumber(length) });
  return markUnsupportedBoundaryObject(Object.assign(fn, {
    unknownProperties: name + " API",
    modeledInheritedProperties: ["call", "apply"],
    unmodeledPropertyWrites: ["call", "apply", "length", "name", "prototype"],
    unmodeledOwnPropertyInspection: name + " descriptors"
  }));
}

export function createCollectionConstructor(name: "Map" | "Set" | "WeakMap" | "WeakSet" | "WeakRef") {
  const ctor = ESFunction(function*(_self, _args, context) {
    // All require new. Valid construction needs actual slots.
    return typeError(context);
  });

  const prototype = ctor.properties.prototype;
  const method = (key: string, length: number) => metadata(ESBuiltinFunction(function*(self, args, context) {
    return withValue(self, context, (receiver, branch) => {
      if (name === "WeakSet" || name === "WeakRef" || instances.get(receiver) !== prototype) {
        return checkReceiver(receiver, branch);
      }
      if (key === "forEach") throw new UnsupportedAnalysisError(name + " iteration callbacks");
      if (name === "Map" || name === "WeakMap") {
        return mapOperation(receiver as WithProperties, key, args, branch, name);
      }
      if (key === "get size") return [ESNumber(0), branch];
      return [createIterator(name), branch];
    });
  }), key, length);
  intrinsics.add(prototype);
  if (name === "Map" || name === "Set" || name === "WeakMap") {
    Object.assign(ctor, {
      modeledPrototype: true, knownAbsentOwnSymbols: [hasInstanceSymbol],
      construct(args: Any[], context: TExecutionContext): BranchResult {
        return withValue(args[0] || Undefined, context, (input, branch) => {
          if (!isUndefined(input) && !isESNull(input)) throw new UnsupportedAnalysisError(name + " iterable initializer");
          return [emptyCollection(name, prototype), branch];
        });
      }
    });
    Object.assign(prototype, {modeledPrototype: true});
    if (name !== "Set") Object.assign(prototype.properties, {
      get: method("get", 1), set: method("set", 2), has: method("has", 1), delete: method("delete", 1)
    });
    if (name !== "WeakMap") {
      sizeGetters.set(prototype, method("get size", 0));
      const entries = method("entries", 0), values = method("values", 0);
      const keys = name === "Set" ? values : method("keys", 0);
      iteratorMethods.set(prototype, name === "Set" ? values : entries);
      Object.assign(prototype.properties, { entries, keys, values, forEach: method("forEach", 1) });
    }
  } else {
    Object.assign(ctor, { unmodeledConstruct: name + " construction" });
    Object.assign(prototype.properties, name === "WeakRef" ? { deref: method("deref", 0) } : { has: method("has", 1) });
  }
  markUnsupportedBoundaryObject(Object.assign(prototype, {
    unknownProperties: name + ".prototype API",
    unmodeledOwnPropertyInspection: name + ".prototype descriptors",
    propertyAccess: {
      read(key: string, context: TExecutionContext) {
        return key === "size" && sizeGetters.has(prototype) ? typeError(context) : undefined;
      },
      write() { throw new UnsupportedAnalysisError(name + ".prototype mutation"); }
    }
  }));
  registerCollectionFields(ctor, prototype, sizeGetters.get(prototype));
  return metadata(ctor, name, name === "WeakRef" ? 1 : 0);
}
