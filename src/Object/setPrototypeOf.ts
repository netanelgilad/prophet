import { isObjectValue, withValue } from "../conversion/toString";
import { isOpaqueReference } from "../execution-context/opaque-reference";
import { createError, isConstructedError, isErrorPrototype } from "../error/Error";
import { ExecutionBudgetError, UnsupportedAnalysisError } from "../execution-context/analysis-failure";
import { BranchResult } from "../execution-context/branches";
import { TExecutionContext } from "../execution-context/ExecutionContext";
import { isESObject } from "../Object";
import { ESString } from "../string/String";
import { Any, WithProperties, isESBoolean, isESNull, isESNumber, isESString, isUndefined, ThrownValue, Undefined } from "../types";
import { functionDefinition } from "../Function/definition";
import { getFunctionPrototype } from "../Function/prototype";
import { writeFunctionPrototype } from "../execution-context/Heap";
import { getObjectPrototype, prototypeOf, withInternalPrototype } from "./prototype";

// Only these links are complete ordinary prototype models. In particular,
// do not walk the apparent own properties of a host object or a proxy.
export function ordinaryPrototype(value: Any) {
  return value === getObjectPrototype() || (isESObject(value) &&
    value.ownPropertyModel === "enumerable-data" && !value.unknownProperties &&
    !value.propertyAccess && !value.hostSlots && !value.unmodeledPrototype &&
    !value.unmodeledOwnPropertyInspection && !value.unmodeledPropertyReads &&
    !value.unmodeledPropertyWrites && !value.wellKnownSymbols);
}

function typeError(context: TExecutionContext): BranchResult {
  return [ThrownValue(createError("TypeError", ESString())), context];
}

function primitive(value: Any) {
  return isESNumber(value) || isESBoolean(value) || isESString(value);
}

// Restrict mutable links to ordinary interpreted constructors. In particular,
// bound functions and host callbacks can have different internal methods.
function interpretedConstructor(value: Any): value is Any & WithProperties {
  return !!functionDefinition(value) && !(value as { nonConstructible?: boolean }).nonConstructible;
}

function setFunctionParent(target: Any & WithProperties, parent: Any, context: TExecutionContext): BranchResult {
  const visit = (link: Any, branch: TExecutionContext, depth: number): BranchResult => {
    if (link === target) return typeError(branch);
    // The intrinsic tail is immutable within this model. No interpreted
    // function can occur between Function.prototype and null.
    if (link === getFunctionPrototype()) return [target, writeFunctionPrototype(target, parent, branch)];
    if (depth >= 128) throw new ExecutionBudgetError("Object.setPrototypeOf exceeds 128 prototype objects");
    if (!interpretedConstructor(link)) {
      throw new UnsupportedAnalysisError("Object.setPrototypeOf requires a modeled function prototype chain");
    }
    return withInternalPrototype(link, branch, (next, selected) => visit(next, selected, depth + 1));
  };
  // Walk under each path condition before committing a link. A cycle on
  // one path must leave both the previous chain and its sibling intact.
  return withInternalPrototype(target, context, (current, selected) =>
    current === parent ? [target, selected] : visit(parent, selected, 0));
}

// https://tc39.es/ecma262/multipage/fundamental-objects.html#sec-object.setprototypeof
// The interpreter allocates this pair before any guest writes. Replacing
// either public property in the heap cannot forge an original identity.
export function originalInstancePrototype(link: Any): boolean {
  if (!isESObject(link) || link.ownPropertyModel !== "unmodeled" ||
      link.propertyAccess || link.hostSlots || link.unknownProperties || link.unmodeledPrototype ||
      link.unmodeledOwnPropertyInspection || link.unmodeledPropertyReads ||
      link.unmodeledPropertyWrites || link.wellKnownSymbols ||
      !link.properties) return false;
  const descriptor = Object.getOwnPropertyDescriptor(link.properties, "constructor");
  const ctor = descriptor && descriptor.value;
  if (!interpretedConstructor(ctor) || !ctor.properties) return false;
  const prototype = Object.getOwnPropertyDescriptor(ctor.properties, "prototype");
  return !!prototype && prototype.value === link;
}

// Error subtypes in user code can replace an instance's internal link.
// Keep its native brand, properties and stack state on the original identity.
function setErrorParent(target: WithProperties, parent: Any, context: TExecutionContext): BranchResult {
  function visit(link: Any, branch: TExecutionContext, depth: number): BranchResult {
    if (link === target) return typeError(branch);
    if (isESNull(link)) return [target, writeFunctionPrototype(target, parent, branch)];
    if (depth >= 128) throw new ExecutionBudgetError("Object.setPrototypeOf exceeds 128 prototype objects");
    if (isOpaqueReference(link) || !(ordinaryPrototype(link) || originalInstancePrototype(link) ||
        isConstructedError(link) || isErrorPrototype(link))) {
      throw new UnsupportedAnalysisError("Object.setPrototypeOf requires a known Error prototype chain");
    }
    return withInternalPrototype(link, branch, (next, selected) => visit(next, selected, depth + 1));
  }
  return withInternalPrototype(target, context, (prior, branch) =>
    prior === parent || (isESNull(prior) && isESNull(parent)) ? [target, branch] : visit(parent, branch, 0));
}

// Validate the prototype even when the target is a non-null primitive.
export function setPrototypeOf(args: Any[], context: TExecutionContext): BranchResult {
  return withValue(args[0] || Undefined, context, (target, branch) => {
    if (isUndefined(target) || isESNull(target)) return typeError(branch);
    return withValue(args[1] || Undefined, branch, (proto, ready) => {
      if (isUndefined(proto) || primitive(proto)) return typeError(ready);
      if (!isESNull(proto) && !isObjectValue(proto)) {
        throw new UnsupportedAnalysisError("Object.setPrototypeOf requires a classified prototype");
      }
      if (primitive(target)) return [target, ready];
      if (isConstructedError(target) && !isOpaqueReference(target)) return setErrorParent(target as WithProperties, proto, ready);
      if (interpretedConstructor(target)) return setFunctionParent(target, proto, ready);
      if (!ordinaryPrototype(target)) {
        throw new UnsupportedAnalysisError("Object.setPrototypeOf requires an ordinary target");
      }
      return withValue(prototypeOf(target, ready), ready, (current, selected) => {
        if (current === proto || (isESNull(current) && isESNull(proto))) return [target, selected];
        if (target === getObjectPrototype()) return typeError(selected);
        // OrdinarySetPrototypeOf cannot introduce a cycle. Inspect only
        // internal links and never read a user field named "prototype".
        const seen = new Set<Any>();
        for (let link = proto; !isESNull(link); link = prototypeOf(link, selected)) {
          if (seen.size >= 128) throw new ExecutionBudgetError("Object.setPrototypeOf exceeds 128 prototype objects");
          if (link === target) return typeError(selected);
          if (!ordinaryPrototype(link) || seen.has(link)) {
            throw new UnsupportedAnalysisError("Object.setPrototypeOf cannot classify the proposed prototype chain");
          }
          seen.add(link);
        }
        // Ordinary objects still share their initial prototype between contexts.
        // Mutating it in place would rewrite aliases on unrelated paths.
        throw new UnsupportedAnalysisError("Object.setPrototypeOf requires persistent prototype reassignment");
      });
    });
  });
}
