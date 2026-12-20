import { readMember } from "../ASTResolvers";
import { ESBoolean } from "../boolean/ESBoolean";
import { withValue } from "../conversion/toString";
import { createHostFunction } from "../effects";
import { createError, getErrorConstructor } from "../error/Error";
import { bindNormal } from "../evaluate";
import { captureExecutionBoundary, ExecutionBudgetError, markUnsupportedBoundaryObject, UnsupportedAnalysisError } from "../execution-context/analysis-failure";
import { BranchResult, evaluateBranches } from "../execution-context/branches";
import { TExecutionContext } from "../execution-context/ExecutionContext";
import { dataAttributes, defineDataProperty, ownPropertyPresence, writeFunctionPrototype, writeProperty } from "../execution-context/Heap";
import { functionDefinition } from "../Function/definition";
import { isESObject } from "../Object";
import { getObjectPrototype, withInternalPrototype } from "../Object/prototype";
import { ESString } from "../string/String";
import { resolveBoolean } from "../symbolic";
import { Any, ESNumber, isESNull, isUndefined, ThrownValue, Undefined, WithProperties } from "../types";
import { hasOpaqueDataChain } from "../execution-context/opaque-reference";
import { opaqueParentPrototype } from "./opaque";
import { invalidType } from "./arguments";

function unsupported(detail: string): never {
  throw new UnsupportedAnalysisError("util.inherits " + detail);
}

function custom(model: WithProperties) {
  return model.ownPropertyModel === "host-data" || model.prototype || model.propertyAccess || model.hostSlots || model.unknownProperties ||
    model.unmodeledPrototype || model.unmodeledOwnPropertyInspection || model.wellKnownSymbols;
}

function ordinary(value: Any): value is WithProperties {
  if (!functionDefinition(value)) return false;
  const model = value as WithProperties;
  return !custom(model) && !["prototype", "super_"].some(key =>
    model.unmodeledPropertyReads && model.unmodeledPropertyReads.includes(key) ||
    model.unmodeledPropertyWrites && model.unmodeledPropertyWrites.includes(key));
}

// Only the original prototype allocated for this function is admitted.
// Replaced prototypes can be shared with arbitrary host objects or intrinsics.
function original(ctor: WithProperties, value: Any): value is WithProperties {
  return ctor.properties.prototype === value && isESObject(value) && !custom(value) &&
    !value.unmodeledPropertyReads && !value.unmodeledPropertyWrites && value.ownPropertyModel === "unmodeled";
}

function link(child: WithProperties, parent: WithProperties, context: TExecutionContext): BranchResult {
  const visit = (current: Any, branch: TExecutionContext, depth: number): BranchResult => {
    if (current === child) return [ThrownValue(createError("TypeError", ESString("Cyclic __proto__ value"))), branch];
    if (isESNull(current)) return [Undefined, writeFunctionPrototype(child, parent, branch)];
    if (depth >= 128) throw new ExecutionBudgetError("util.inherits exceeds 128 prototype links");
    // Protected native links cannot point back to a guest child. Continue
    // checking the shared tail without claiming intermediate API knowledge.
    if (hasOpaqueDataChain(current)) {
      if (branch.value.heap && branch.value.heap.has(current)) return unsupported("modified parent prototype");
      return visit(getObjectPrototype(), branch, depth + 1);
    }
    return withInternalPrototype(current, branch, (next, after) => visit(next, after, depth + 1));
  };
  return withInternalPrototype(child, context, (current, branch) =>
    current === parent ? [Undefined, branch] : visit(parent, branch, 0));
}

// Node defines super_ before changing the instance prototype. Preserve this
// write even on a cyclic link failure. A redefinition omits enumerable, so
// an existing writable/configurable data field keeps its current attributes.
function install(ctor: WithProperties, parent: Any, proto: WithProperties, context: TExecutionContext): BranchResult {
  const change = (written: TExecutionContext) => captureExecutionBoundary(written, () =>
    bindNormal(readMember(ctor, "prototype", written, { operation: "util.inherits" }), (target, after) =>
      withValue(target, after, (selected, ready) => {
        if (!original(ctor, selected)) return unsupported("requires the original child prototype");
        return link(selected, proto, ready);
      })));
  return evaluateBranches(ownPropertyPresence(ctor, "super_", context), context, present => {
    const attributes = dataAttributes(ctor, present);
    const prior = attributes && attributes.get("super_");
    if (prior && (resolveBoolean(prior.configurable, present.value.knowledge) !== true ||
      resolveBoolean(prior.writable, present.value.knowledge) !== true)) return unsupported("custom super_ descriptor");
    return change(writeProperty(ctor, "super_", parent, present));
  }, absent => change(defineDataProperty(ctor, "super_", parent, {
    configurable: ESBoolean(true), writable: ESBoolean(true), enumerable: ESBoolean(false)
  }, absent)));
}

function inherits(args: ReadonlyArray<Any>, context: TExecutionContext): BranchResult {
  return withValue(args[0] || Undefined, context, (ctor, branch) => {
    if (isUndefined(ctor) || isESNull(ctor)) return invalidType(ESString(
      'The "ctor" argument must be of type function. Received ' + (isESNull(ctor) ? "null" : "undefined")), branch);
    if (!ordinary(ctor) || (ctor as { nonConstructible?: boolean }).nonConstructible) return unsupported("child constructor");
    return withValue(args[1] || Undefined, branch, (parent, ready) => {
      if (isUndefined(parent) || isESNull(parent)) return invalidType(ESString(
        'The "superCtor" argument must be of type function. Received ' + (isESNull(parent) ? "null" : "undefined")), ready);
      const registered = opaqueParentPrototype(parent);
      if (!registered && parent !== getErrorConstructor("Error") && !ordinary(parent)) return unsupported("parent constructor");
      return bindNormal(readMember(parent, "prototype", ready, { operation: "util.inherits" }), (value, after) =>
        withValue(value, after, (proto, selected) => {
          if (registered) {
            if (proto !== registered || selected.value.heap && selected.value.heap.has(parent)) {
              return unsupported("modified parent constructor");
            }
            return install(ctor, parent, registered, selected);
          }
          if (isUndefined(proto)) return invalidType(ESString(
            'The "superCtor.prototype" property must be of type object. Received undefined'), selected);
          if (!original(parent as WithProperties, proto)) return unsupported("requires the original parent prototype");
          return install(ctor, parent, proto, selected);
        }));
    });
  });
}

export function createInherits() {
  const method = createHostFunction("util.inherits", (call, context) =>
    captureExecutionBoundary(context, () => inherits(call.args, context)));
  Object.assign(method.properties, { name: ESString("inherits"), length: ESNumber(2) });
  return markUnsupportedBoundaryObject(Object.assign(method, {
    nonConstructible: false, unmodeledConstruct: "util.inherits construction",
    unknownProperties: "util.inherits metadata", modeledInheritedProperties: ["call", "apply"],
    unmodeledPropertyWrites: ["call", "apply", "name", "length"], unmodeledOwnPropertyInspection: "util.inherits descriptors"
  }));
}
