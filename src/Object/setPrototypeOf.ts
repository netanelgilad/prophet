import { isObjectValue, withValue } from "../conversion/toString";
import { fixedOpaquePrefixDepth, isOpaqueReference } from "../execution-context/opaque-reference";
import { createError, isConstructedError, isErrorPrototype } from "../error/Error";
import { ExecutionBudgetError, UnsupportedAnalysisError } from "../execution-context/analysis-failure";
import { BranchResult } from "../execution-context/branches";
import { TExecutionContext } from "../execution-context/ExecutionContext";
import { isESObject } from "../Object";
import { ESString } from "../string/String";
import { Any, WithProperties, ESNull, isESBoolean, isESNull, isESNumber, isESString, isUndefined, ThrownValue, Undefined } from "../types";
import { functionDefinition } from "../Function/definition";
import { getFunctionPrototype } from "../Function/prototype";
import { writeFunctionPrototype, writeInternalPrototype } from "../execution-context/Heap";
import { symbolDescription } from "./symbol-value";
import { assertJoinedExpression } from "../array/joined-write";
import { choiceOf } from "../symbolic";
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
  return isESNumber(value) || isESBoolean(value) || isESString(value) || symbolDescription(value) !== undefined;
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

// OrdinarySetPrototypeOf inspects internal links only. An embedding may
// supply those links, so reject accessors before reading any heap overrides.
// Never follow a guest property called "prototype" or invoke a guest getter.
function setOrdinaryParent(target: WithProperties, parent: Any, context: TExecutionContext): BranchResult {
  const unsupported = (): never => {
    throw new UnsupportedAnalysisError("Object.setPrototypeOf requires ordinary prototype links");
  };
  let remaining = 4096;
  const charge = () => {
    if (--remaining < 0) throw new ExecutionBudgetError("Object.setPrototypeOf exceeds link selection budget");
  };
  function data(record: object, key: string) {
    if (!record || typeof record !== "object") return unsupported();
    const d = Object.getOwnPropertyDescriptor(record, key);
    if (!d) return key in record ? unsupported() : undefined;
    if (!("value" in d) || !d.enumerable) return unsupported();
    return d.value;
  }
  // Knowledge can refer back to its subject. Validate scalar fact operands
  // iteratively; walking through that cycle recursively would never terminate.
  const checkedFacts = new Set<object>();
  const pending: Any[] = [];
  function verifyFacts(facts: unknown) {
    if (facts === undefined) return;
    if (!Array.isArray(facts) || Object.getPrototypeOf(facts) !== Array.prototype ||
        Reflect.ownKeys(facts).length !== facts.length + 1) return unsupported();
    if (checkedFacts.has(facts)) return;
    checkedFacts.add(facts);
    for (let i = 0; i < facts.length; i++) {
      charge();
      const fact = data(facts, String(i));
      if (!fact || typeof fact !== "object" || Object.getPrototypeOf(fact) !== Object.prototype) return unsupported();
      const operand = (name: string, type = "number") => {
        const item = data(fact, name);
        if (data(item, "type") !== type) return unsupported();
        pending.push(item);
      };
      switch (data(fact, "kind")) {
        case "finite": case "notNaN": case "integer": operand("subject"); break;
        case "order":
          if (typeof data(fact, "strict") !== "boolean") return unsupported();
          operand("left"); operand("right"); break;
        case "truth":
          if (typeof data(fact, "truth") !== "boolean") return unsupported();
          operand("condition", "boolean"); break;
        // No validated collection region model in this internal-link walk.
        default: return unsupported();
      }
    }
  }
  function verify(value: Any) {
    const kind = data(value, "type");
    if (typeof kind !== "string") return unsupported();
    // The branch solver inspects scalar operands, identities and local
    // facts as well as the expression edges. Check their wrappers first.
    data(value, "id");
    const scalar = data(value, "value");
    if (kind === "boolean" && scalar !== undefined && typeof scalar !== "boolean" ||
        kind === "number" && scalar !== undefined && typeof scalar !== "number") return unsupported();
    verifyFacts(data(value, "knowledge"));
    const expression = data(value, "expression");
    if (expression === undefined) {
      if (kind === "choice") return unsupported();
      return;
    }
    if (!expression || typeof expression !== "object" ||
        Object.getPrototypeOf(expression) !== Object.prototype && Object.getPrototypeOf(expression) !== null) {
      return unsupported();
    }
    for (const key of Object.getOwnPropertyNames(expression)) { charge(); data(expression, key); }
    const operation = data(expression, "kind");
    const check = (field: string, type: string) => {
      if (data(data(expression, field), "type") !== type) return unsupported();
    };
    if (kind === "choice" && operation !== "select") return unsupported();
    if (operation === "select") {
      check("condition", "boolean");
      if (kind === "boolean" || kind === "number") {
        check("consequent", kind);
        check("alternate", kind);
      }
    } else if (operation === "not") {
      check("operand", "boolean");
    } else if (operation === "compare") {
      if (!["<", "<=", ">", ">="].includes(data(expression, "operator"))) return unsupported();
      check("left", "number");
      check("right", "number");
      if (data(expression, "refinement") !== undefined) check("refinement", "boolean");
    }
  }
  const linkOf = (value: WithProperties, branch: TExecutionContext) => {
    charge();
    if (isOpaqueReference(value)) return unsupported();
    for (const key of ["ownPropertyModel","unknownProperties","propertyAccess","hostSlots","unmodeledPrototype",
      "unmodeledOwnPropertyInspection","unmodeledPropertyReads","unmodeledPropertyWrites","wellKnownSymbols","prototype"]) {
      data(value, key);
    }
    if (!ordinaryPrototype(value)) return unsupported();
    if ("prototype" in value && !value.prototype) return unsupported();
    const heap = branch.value.heap;
    const entry = heap && heap.get(value);
    if (entry) {
      // writeInternalPrototype preserves the whole record by shallow copy.
      if (Object.getPrototypeOf(entry) !== Object.prototype || Object.getOwnPropertySymbols(entry).length) return unsupported();
      for (const key of Object.getOwnPropertyNames(entry)) { charge(); data(entry,key); }
      if (entry.elements || entry.mapData || entry.symbolicArray ||
          "functionPrototype" in entry && !entry.functionPrototype) return unsupported();
    }
    const properties = data(entry || value, "properties");
    if (!properties || typeof properties !== "object" ||
        Object.getPrototypeOf(properties) !== Object.prototype && Object.getPrototypeOf(properties) !== null) {
      return unsupported();
    }
    const link = prototypeOf(value, branch);
    assertJoinedExpression(link, charge, unsupported, verify);
    while (pending.length) assertJoinedExpression(pending.pop()!, charge, unsupported, verify);
    return link;
  };
  const visit = (link: Any, branch: TExecutionContext, seen: Any[]): BranchResult => {
    while (!isESNull(link)) {
      charge();
      if (choiceOf(link)) return withValue(link, branch, (selected, ready) => visit(selected, ready, seen.slice()));
      if (seen.length >= 128) throw new ExecutionBudgetError("Object.setPrototypeOf exceeds 128 prototype objects");
      if (link === target) return typeError(branch);
      if (!isESObject(link) || seen.includes(link)) return unsupported();
      if (isOpaqueReference(link)) {
        const depth = fixedOpaquePrefixDepth(link);
        if (!depth || branch.value.heap && branch.value.heap.has(link)) return unsupported();
        // Hidden links are all native identities, so none can equal this
        // ordinary target. Count the full prefix and verify its live tail.
        if (seen.length + depth >= 128) throw new ExecutionBudgetError("Object.setPrototypeOf exceeds 128 prototype objects");
        const tail = getObjectPrototype();
        if (seen.includes(tail) || linkOf(tail, branch) !== ESNull) return unsupported();
        break;
      }
      seen.push(link);
      link = linkOf(link, branch);
    }
    return [target, writeInternalPrototype(target, parent, branch)];
  };
  return withValue(linkOf(target, context), context, (prior, branch) => {
    if (prior === target || (!isESNull(prior) && !isObjectValue(prior))) return unsupported();
    if (prior === parent || (isESNull(prior) && isESNull(parent))) return [target, branch];
    if (target === getObjectPrototype()) return typeError(branch);
    return visit(parent, branch, []);
  });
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
      if (!isESObject(target)) throw new UnsupportedAnalysisError("Object.setPrototypeOf requires an ordinary target");
      return setOrdinaryParent(target, proto, ready);
    });
  });
}
