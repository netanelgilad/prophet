import { tuple } from "@deaven/tuple";
import { ESBoolean } from "../boolean/ESBoolean";
import { createError } from "../error/Error";
import { markUnsupportedBoundaryObject } from "../execution-context/analysis-failure";
import { opaqueReference } from "../execution-context/opaque-reference";
import { ESObject } from "../Object";
import { ESString } from "../string/String";
import { Any, ESNumber, ThrownValue, WithProperties } from "../types";
import { ESBuiltinFunction } from "./Function";

// %ThrowTypeError% is shared within this VM's single realm. Initialize it
// lazily because the Function intrinsic imports parameter initialization.
let thrower: WithProperties | undefined;
const unmapped = new WeakSet<Any>();

export function installCalleeAccessor(target: WithProperties) {
  if (!thrower) {
    const fn = ESBuiltinFunction(function*(_receiver, _args, context) {
      return tuple(ThrownValue(createError("TypeError", ESString())), context);
    });
    Object.assign(fn.properties, { name: ESString(""), length: ESNumber(0) });
    thrower = markUnsupportedBoundaryObject(Object.assign(fn, {
      modeledPrototype: true,
      unknownProperties: "%ThrowTypeError% metadata",
      modeledInheritedProperties: ["call", "apply", "prototype"],
      unmodeledPropertyWrites: ["name", "length", "call", "apply", "prototype"],
      unmodeledOwnPropertyInspection: "%ThrowTypeError% descriptors"
    }));
  }
  // The graph records both accessor identities. Only VM-created unmapped
  // objects have this behavior, even if a guest supplies a similar data slot.
  target.properties.callee = { type: "arguments-accessor", get: thrower, set: thrower };
  // Do not let new F() with F.prototype = arguments bypass the setter
  // through an inherited write on an otherwise ordinary object.
  unmapped.add(opaqueReference(target));
}

export function calleeAccessor(target: Any) {
  return unmapped.has(target) ? thrower : undefined;
}

export function calleeDescriptor(target: Any) {
  const fn = calleeAccessor(target);
  return fn && ESObject({
    get: fn, set: fn, enumerable: ESBoolean(false), configurable: ESBoolean(false)
  });
}
