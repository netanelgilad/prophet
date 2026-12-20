import { hasOrdinaryName } from "../Object/ordinary-names";
import { withPropertyObservation } from "../effects";
import { classifiedMethod } from "../conversion/classifiedNumber";
import { ArrayValue } from "../array/Array";
import { hasDefaultArrayPrototypeIndexedLookup } from "../array/prototype";
import { ESBoolean } from "../boolean/ESBoolean";
import { isObjectValue, ordinaryStringHint, toString, withValue } from "../conversion/toString";
import { createError } from "../error/Error";
import { bindNormal } from "../evaluate";
import { ExecutionBudgetError, UnsupportedAnalysisError } from "../execution-context/analysis-failure";
import { BranchResult, evaluateBranches } from "../execution-context/branches";
import { TExecutionContext } from "../execution-context/ExecutionContext";
import { assertModeledOwnAbsence, isArrayIndex, ownPropertyPresence } from "../execution-context/Heap";
import { functionDefinition } from "../Function/definition";
import { getFunctionPrototype } from "../Function/prototype";
import { checkCreationChain, resumeAtObjectPrototype, getObjectPrototype, prototypeOf } from "../Object/prototype";
import { readSymbolProtocol } from "../Object/symbol-protocol";
import { toPrimitiveSymbol } from "../Object/wellKnownSymbols";
import { ESString } from "../string/String";
import { Any, isArray, isESBoolean, isESNull, isESNumber, isESString, isUndefined,
  ThrownValue, WithProperties } from "../types";
import { collectionField } from "../collection/reflection";

function primitive(value: Any) {
  return isESBoolean(value) || isESNull(value) || isESNumber(value) || isESString(value) || isUndefined(value);
}

function stringKey(value: Any, context: TExecutionContext, operation: string): BranchResult {
  if (!primitive(value)) throw new UnsupportedAnalysisError("Unsupported " + operation + " property key kind");
  return toString(value, context);
}

// ToPropertyKey uses the string hint. Retain ordinary conversion effects and
// guest throws, but do not assume an unknown symbol protocol to be absent.
export function propertyKey(value: Any, context: TExecutionContext, operation = "in operator"): BranchResult {
  return withValue(value, context, (key, branch) => {
    if (primitive(key)) return stringKey(key, branch, operation);
    if ((key as {type:string}).type !== "object" || (key as {stringData?:boolean}).stringData) {
      throw new UnsupportedAnalysisError("Exotic " + operation + " key conversion is not yet supported");
    }
    // A list of enumerable strings cannot rule out an opaque own or
    // inherited @@toPrimitive hook. Check the chain before any key effects.
    checkCreationChain(key, branch, false, "Property key");
    return bindNormal(readSymbolProtocol(key, toPrimitiveSymbol, branch, "Property key"), (hook, after) =>
      withValue(hook, after, (method, ready) => {
        if (!isESNull(method) && !isUndefined(method)) {
          throw new UnsupportedAnalysisError("Custom Symbol.toPrimitive property key conversion is not yet supported");
        }
        return ordinaryStringHint(key, ready, (v, c) => stringKey(v, c, operation), 0,
          classifiedMethod("Property key conversion", detail => {
            throw new UnsupportedAnalysisError(operation + " property key: " + detail);
          }));
      }));
  });
}

// Legacy prototypes omit some standard members. Their absence from a VM
// property table cannot prove absence from the JavaScript prototype.
const deferredObjectNames = ["isPrototypeOf", "toLocaleString",
  "__defineGetter__", "__defineSetter__", "__lookupGetter__", "__lookupSetter__"];
const deferredFunctionNames = ["name", "length", "arguments", "caller", "apply"];

// Unlike the pure internal presence helper, this operation preserves a
// classified stop beside normal siblings. Never perform Get on the receiver.
function presence(value: Any, name: string, context: TExecutionContext, seen: Any[] = []): BranchResult {
  return withValue(value, context, (receiver, branch) => {
    if (isESNull(receiver)) return [ESBoolean(false), branch];
    if (seen.length >= 128) throw new ExecutionBudgetError("in lookup exceeds 128 prototype objects");
    if (!isObjectValue(receiver) || seen.includes(receiver)) {
      throw new UnsupportedAnalysisError("Invalid or cyclic prototype in property presence lookup");
    }
    return withPropertyObservation(receiver, "has", name, branch,
      current => selectedPresence(receiver, name, current, seen));
  });
}

function selectedPresence(receiver: Any, name: string, branch: TExecutionContext, seen: Any[]): BranchResult {
  const field = collectionField(receiver, name, branch);
  if (field) return [ESBoolean(true), branch];
  if (field === null) return presence(prototypeOf(receiver, branch), name, branch, seen.concat([receiver]));
  const model = receiver as WithProperties;
  if (!model.properties || (model.propertyAccess && !hasDefaultArrayPrototypeIndexedLookup(receiver)) ||
      (model.unmodeledPropertyReads && model.unmodeledPropertyReads.includes(name))) {
    throw new UnsupportedAnalysisError("Unmodeled property presence for '" + name + "'");
  }
  if (isArray(receiver) && isArrayIndex(name)) {
    const shape = (receiver as ArrayValue).shape;
    if (!shape || (shape.kind !== "elements" && shape.kind !== "symbolic")) {
      throw new UnsupportedAnalysisError("Unmodeled indexed property presence");
    }
  }
  return evaluateBranches(ownPropertyPresence(model, name, branch), branch,
    present => [ESBoolean(true), present],
    absent => {
      assertModeledOwnAbsence(model, name);
      if (resumeAtObjectPrototype(receiver, name, absent)) {
        return presence(getObjectPrototype(), name, absent, seen.concat([receiver]));
      }
      const inherited = model.modeledInheritedProperties && model.modeledInheritedProperties.includes(name);
      if (model.unknownProperties && !inherited && !hasOrdinaryName(model, name)) {
        throw new UnsupportedAnalysisError("Unmodeled host property presence '" + name + "': " + model.unknownProperties);
      }
      if (model.unmodeledPrototype || (isArray(receiver) && !model.modeledPrototype)) {
        throw new UnsupportedAnalysisError("Unmodeled prototype in property presence lookup");
      }
      if ((receiver === getObjectPrototype() && deferredObjectNames.includes(name)) ||
          (receiver === getFunctionPrototype() && deferredFunctionNames.includes(name)) ||
          ((receiver as {type:string}).type === "function" && receiver !== getFunctionPrototype() &&
            !functionDefinition(receiver) && !inherited)) {
        throw new UnsupportedAnalysisError("Unmodeled intrinsic property presence '" + name + "'");
      }
      return presence(prototypeOf(receiver, absent), name, absent, seen.concat([receiver]));
    });
}

// ECMA-262 relational operators, "in": check the RHS before coercing the key.
export function inOperator(left: Any, right: Any, context: TExecutionContext): BranchResult {
  return withValue(right, context, (target, branch) => {
    if (primitive(target)) return [ThrownValue(createError("TypeError", ESString())), branch];
    if (!isObjectValue(target)) throw new UnsupportedAnalysisError("Unclassified right operand of in");
    return bindNormal(propertyKey(left, branch), (key, after) =>
      withValue(key, after, (name, ready) => {
        if (!isESString(name) || typeof name.value !== "string") {
          throw new UnsupportedAnalysisError("Open symbolic property keys for in are not yet supported");
        }
        return presence(target, name.value, ready);
      }));
  });
}
