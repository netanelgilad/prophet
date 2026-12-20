import { markUnsupportedBoundaryObject } from "../execution-context/analysis-failure";
import { ESFunction, ESBuiltinFunction } from "../Function/Function";
import { ESObject, TESObject } from "../Object";
import { Any, Undefined, ThrownValue, isUndefined, ESNumber } from "../types";
import { ESString, TESString } from "../string/String";
import { concatenateStrings } from "../string/concat";
import { bindNormal } from "../evaluate";
import { readMember } from "../ASTResolvers";
import { isObjectValue, toString, withValue } from "../conversion/toString";
import { BranchResult, evaluateBranches } from "../execution-context/branches";
import { TExecutionContext } from "../execution-context/ExecutionContext";
import { strictEquality } from "../symbolic";
import { ESBoolean } from "../boolean/ESBoolean";
import { defineDataProperty } from "../execution-context/Heap";
import { tuple } from "@deaven/tuple";

export type ErrorName = "Error" | "EvalError" | "RangeError" | "ReferenceError" | "SyntaxError" | "TypeError" | "URIError";
const prototypes = new Map<ErrorName, TESObject>();
const constructors = new Map<ErrorName, ReturnType<typeof ESFunction>>();

// Prototype inheritance and copied metadata cannot confer the native brand.
const nativeErrors = new WeakSet<Any>();
export function isNativeError(value: Any): boolean {
  return nativeErrors.has(value);
}

// Host adapters also allocate native Error objects. A Node coded error may
// have an extra prototype layer. Only standard constructor results have
// the exact link needed by reflection and prototype reassignment here.
const constructedErrors = new WeakSet<Any>();
export function isConstructedError(value: Any): boolean {
  return constructedErrors.has(value);
}

export function createError(name: ErrorName, message?: Any): TESObject {
  const error = Object.assign(ESObject(message === undefined ? {} : { message }, "unmodeled"), {
    prototype: getErrorPrototype(name), errorData: true,
    unmodeledPropertyReads: ["stack"], unmodeledPropertyWrites: ["stack"]
  });
  nativeErrors.add(error);
  return markUnsupportedBoundaryObject(error);
}

export function isErrorPrototype(value: Any): boolean {
  for (const prototype of prototypes.values()) if (prototype === value) return true;
  return false;
}

function getErrorPrototype(name: ErrorName): TESObject {
  const existing = prototypes.get(name);
  if (existing) return existing;
  const prototype = ESObject({ name: ESString(name), message: ESString("") }, "unmodeled");
  prototypes.set(name, prototype);
  if (name !== "Error") prototype.prototype = getErrorPrototype("Error");
  else Object.assign(prototype.properties, { toString: ESBuiltinFunction(errorToString) });
  return prototype;
}

function defaultString(value: Any, fallback: string, context: TExecutionContext): BranchResult {
  return withValue(value, context, (input, branch) =>
    isUndefined(input) ? [ESString(fallback), branch] : toString(input, branch));
}

function formatError(nameValue: Any, messageValue: Any, context: TExecutionContext): BranchResult {
  return withValue(nameValue, context, (name, afterName) =>
    withValue(messageValue, afterName, (message, afterMessage) =>
      evaluateBranches(strictEquality(name, ESString(""), afterMessage.value.knowledge), afterMessage,
        branch => [message, branch],
        branch => evaluateBranches(strictEquality(message, ESString(""), branch.value.knowledge), branch,
          leaf => [name, leaf], leaf => [concatenateStrings(
            concatenateStrings(name as TESString, ESString(": ")), message as TESString), leaf]))));
}

function* errorToString(self: Any, _args: Any[], context: TExecutionContext) {
  if (!isObjectValue(self)) return tuple(ThrownValue(createError("TypeError", ESString("Error.prototype.toString requires an object"))), context);
  // Read message only after name conversion: a user method may change it.
  return bindNormal(readMember(self, "name", context), (nameValue, afterName) =>
    bindNormal(defaultString(nameValue, "Error", afterName), (name, afterNameString) =>
      bindNormal(readMember(self, "message", afterNameString), (messageValue, afterMessage) =>
        bindNormal(defaultString(messageValue, "", afterMessage), (message, afterMessageString) =>
          formatError(name, message, afterMessageString)))));
}

// Standard errors have an exact prototype link, unlike coded Node errors.
// Register the individual identity before symbolic alternatives can rejoin.
function standardError(name: ErrorName, context: TExecutionContext, message?: Any): BranchResult {
  const instance = createError(name, message);
  constructedErrors.add(instance);
  if (message === undefined) return [instance, context];
  return [instance, defineDataProperty(instance, "message", message, {
    writable: ESBoolean(true), configurable: ESBoolean(true), enumerable: ESBoolean(false)
  }, context)];
}

export function nullishReadError(context: TExecutionContext): BranchResult {
  // Diagnostic text can depend on the expression and key. Do not coerce it.
  const [error, after] = standardError("TypeError", context, ESString());
  return [ThrownValue(error), after];
}

export function getErrorConstructor(name: ErrorName) {
  const existing = constructors.get(name);
  if (existing) return existing;
  const constructor = ESFunction(function*(_self, args, context) {
    return bindNormal(withValue(args[0] || Undefined, context, (message, branch) =>
      isUndefined(message) ? standardError(name, branch) :
        bindNormal(toString(message, branch), (text, after) => standardError(name, after, text))), (error, afterMessage) =>
      withValue(args[1] || Undefined, afterMessage, (options, after) => {
        if (isObjectValue(options)) throw new Error("Error cause options are not yet supported");
        return [error, after];
      }));
  });
  constructors.set(name, constructor);
  // NativeError constructors inherit from Error itself, whereas their instance
  // prototypes inherit from Error.prototype. These are distinct chains.
  if (name !== "Error") Object.assign(constructor, { prototype: getErrorConstructor("Error") });
  constructor.properties.prototype = getErrorPrototype(name);
  Object.assign(constructor.properties, { name: ESString(name), length: ESNumber(1) });
  // Descriptor mutation needs a separate model; do not treat the non-writable
  // intrinsic prototype property as an ordinary mutable data property.
  Object.assign(constructor, { modeledPrototype: true, unmodeledPropertyWrites: ["prototype", "name", "length"] });
  Object.assign(constructor.properties.prototype.properties, { constructor });
  return constructor;
}
