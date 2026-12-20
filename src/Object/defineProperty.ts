import { isStackAccessor } from "../error/stack-accessor";
import { assertJoinedExpression } from "../array/joined-write";
import { choiceOf, resolveBoolean } from "../symbolic";
import { isGetterSlot } from "./getter";
import { readMember } from "../ASTResolvers";
import { ESBoolean, coerceToBoolean } from "../boolean/ESBoolean";
import { isObjectValue, withValue } from "../conversion/toString";
import { createError, isConstructedError } from "../error/Error";
import { bindNormal } from "../evaluate";
import { ExecutionBudgetError, UnsupportedAnalysisError } from "../execution-context/analysis-failure";
import { BranchResult, evaluateBranches } from "../execution-context/branches";
import { TExecutionContext } from "../execution-context/ExecutionContext";
import { functionDefinition } from "../Function/definition";
import { isOpaqueReference } from "../execution-context/opaque-reference";
import { checkCreationChain } from "./prototype";
import { ordinaryPrototype, originalInstancePrototype } from "./setPrototypeOf";
import { withKeyOrder } from "./enumeration";
import { DataAttributes, replaceConfigurableData, dataAttributes, getProperties, getPropertyKeys, writeProperty, isArrayIndex, defineDataProperty, ownPropertyPresence } from "../execution-context/Heap";
import { isESObject } from "../Object";
import { inOperator, propertyKey } from "../operators/hasProperty";
import { ESString } from "../string/String";
import { Any, TESBoolean, Undefined, ThrownValue, WithProperties, isESString, isESNull, isUndefined, isESNumber, isESBoolean } from "../types";

function unsupported(detail: string): never {
  throw new UnsupportedAnalysisError("Object.defineProperty " + detail);
}

function typeError(context: TExecutionContext): BranchResult {
  return [ThrownValue(createError("TypeError", ESString())), context];
}

function isPrimitive(value: Any) {
  return isESNull(value) || isUndefined(value) || isESBoolean(value) || isESNumber(value) || isESString(value);
}

// The only own slots admitted here are writable, configurable data.
// Determine presence after descriptor conversion, which may mutate the
// target. Omission keeps an existing field but defaults a new one to false.
function defineErrorData(target: WithProperties, name: string, fields: Any[], hasValue: boolean,
  context: TExecutionContext): BranchResult {
  const apply = (present: boolean, branch: TExecutionContext): BranchResult => {
    const table = dataAttributes(target, branch);
    const prior = present && table && table.get(name);
    const flag = (index: number, key: keyof DataAttributes): TESBoolean =>
      isUndefined(fields[index]) ? (prior ? prior[key] : ESBoolean(present)) : fields[index] as TESBoolean;
    const attributes = {
      enumerable: flag(0, "enumerable"),
      configurable: flag(1, "configurable"),
      writable: flag(3, "writable")
    };
    const reject = () => unsupported("requires configurable writable Error data");
    const install = (ready: TExecutionContext): BranchResult => {
      const value = hasValue ? fields[2] : present ? getProperties(target, ready)[name] : Undefined;
      return [target, defineDataProperty(target, name, value, attributes, ready)];
    };
    const validate = (ready: TExecutionContext) => evaluateBranches(attributes.configurable, ready,
      selected => evaluateBranches(attributes.writable, selected, install, reject), reject);
    if (!prior) return validate(branch);
    return evaluateBranches(prior.configurable, branch,
      allowed => evaluateBranches(prior.writable, allowed, validate, reject), reject);
  };
  return evaluateBranches(ownPropertyPresence(target, name, context), context,
    present => apply(true, present), absent => apply(false, absent));
}

// An embedding may provide the heap. Before consulting presence or copying
// records, verify that the backing tables contain ordinary enumerable storage.
// VM getters are data slots here. A host getter must never be invoked.
function checkDataStorage(target: WithProperties, name: string, context: TExecutionContext) {
  const invalid = () => unsupported("requires complete ordinary data storage");
  let work = 262144;
  function charge() {
    if (--work < 0) throw new ExecutionBudgetError("Data definition exceeds storage budget");
  }
  function data(object: object, key: string) {
    if (!object || typeof object !== "object") return invalid();
    const field = Object.getOwnPropertyDescriptor(object, key);
    if (!field) return key in object ? invalid() : undefined;
    if (!field.enumerable || !("value" in field)) return invalid();
    return field.value;
  }
  function keys(object: object) {
    if (!object || typeof object !== "object") return invalid();
    const proto = Object.getPrototypeOf(object);
    if (proto !== Object.prototype && proto !== null || Object.getOwnPropertySymbols(object).length) return invalid();
    return Object.getOwnPropertyNames(object);
  }
  // Validate a supplied expression record using descriptors before the
  // bounded expression walker reads its discriminant or follows its edges.
  function inspect(value: Any) {
    const type = data(value, "type");
    if (typeof type !== "string") return invalid();
    data(value, "id");
    const bit = data(value, "value");
    if (type === "boolean" && bit !== undefined && typeof bit !== "boolean") return invalid();
    const expression = data(value, "expression");
    if (expression === undefined) {
      if (type === "choice") return invalid();
      return false;
    }
    for (const key of keys(expression)) { charge(); data(expression, key); }
    const selected = data(expression, "kind") === "select";
    if (type === "choice" && !selected) return invalid();
    if (selected && data(data(expression, "condition"), "type") !== "boolean") return invalid();
    return selected;
  }
  function boolean(value: TESBoolean) {
    if (data(value, "type") !== "boolean") return invalid();
    assertJoinedExpression(value, charge, invalid, inspect);
  }
  const entry = context.value.heap && context.value.heap.get(target);
  if (entry) for (const key of keys(entry)) data(entry, key);
  const table = data(entry || target, "properties");
  for (const key of keys(table)) {
    charge();
    const slot = data(table, key);
    if (!slot || typeof slot !== "object") return invalid();
    if (key === name && inspect(slot)) assertJoinedExpression(slot, charge, invalid, inspect);
  }
  if (!entry) return;
  if (entry.presence !== undefined) for (const key of keys(entry.presence)) {
    charge();
    const present = data(entry.presence, key);
    boolean(present);
    if (!Object.prototype.hasOwnProperty.call(table, key) &&
        resolveBoolean(present, context.value.knowledge) !== false) return invalid();
  }
  const attributes = entry.attributes;
  if (attributes !== undefined) {
    if (!attributes || Object.getPrototypeOf(attributes) !== Map.prototype || Reflect.ownKeys(attributes).length) return invalid();
    // A plain object can inherit Map.prototype without a Map internal slot.
    let present: boolean;
    try { present = Map.prototype.has.call(attributes, name); }
    catch { return invalid(); }
    if (present) {
      const flags = attributes.get(name);
      if (!flags) return invalid();
      boolean(data(flags, "configurable"));
      boolean(data(flags, "enumerable"));
      boolean(data(flags, "writable"));
    }
  }
}

// Called only after all descriptor field reads and a positive own-presence
// test. Inspect the stored slot without invoking any old getter or lazy stack.
function redefineData(target: WithProperties, name: string, fields: Any[], hasValue: boolean,
  context: TExecutionContext): BranchResult {
  const table = dataAttributes(target, context);
  const prior = table && table.get(name);
  const flag = (index: number, key: keyof DataAttributes): TESBoolean =>
    isUndefined(fields[index]) ? (prior ? prior[key] : ESBoolean(true)) : fields[index] as TESBoolean;
  const attributes = {
    enumerable: flag(0, "enumerable"),
    configurable: flag(1, "configurable"),
    writable: flag(3, "writable")
  };
  let remaining = 256;
  const replace = (slot: Any, branch: TExecutionContext, depth: number): BranchResult => {
    if (--remaining < 0 || depth > 32) throw new ExecutionBudgetError("Data redefinition exceeds prior slot choice budget");
    const choice = choiceOf(slot);
    if (choice) return evaluateBranches(choice.condition, branch,
      yes => replace(choice.consequent, yes, depth + 1), no => replace(choice.alternate, no, depth + 1));
    if (isGetterSlot(slot) || isStackAccessor(slot)) return unsupported("redefinition of an accessor");
    return [target, replaceConfigurableData(target, name, hasValue ? fields[2] : slot, attributes, branch)];
  };
  const install = (branch: TExecutionContext) => replace(getProperties(target, branch)[name], branch, 0);
  return prior ? evaluateBranches(prior.configurable, context, install,
    () => unsupported("redefinition of non-configurable data")) : install(context);
}

// ToPropertyDescriptor examines inherited fields too. Keep the specified
// HasProperty/Get order and don't treat an explicit undefined accessor as absent.
const fields = ["enumerable", "configurable", "value", "writable", "get", "set"];
type Definition = { name: string; value: Any; attributes: DataAttributes };
function descriptor(target: WithProperties, name: string, source: Any, context: TExecutionContext, callable: boolean,
  defer?: (entry: Definition, context: TExecutionContext) => BranchResult): BranchResult {
  if (isPrimitive(source)) return typeError(context);
  if (!isObjectValue(source)) return unsupported("unclassified descriptor");
  if (callable && name !== "name") checkCreationChain(source, context, false, "Object.defineProperty");
  if (isConstructedError(target)) {
    if (!ordinaryPrototype(source)) return unsupported("requires an ordinary Error descriptor source");
    checkCreationChain(source, context, false, "Object.defineProperty");
  }
  const collect = (index: number, values: Any[], current: TExecutionContext, data = false, accessor = false, hasValue = false): BranchResult => {
    if (index === fields.length) {
      if (accessor && data) return typeError(current);
      if (isConstructedError(target)) return defineErrorData(target, name, values, hasValue, current);
      if (callable && name === "name") {
        // Source function names start configurable, non-enumerable and read-only.
        // Preserve that invariant on every supported redefinition. An omitted
        // value keeps the current name, including any effects of field reads.
        if (accessor) return unsupported("function name accessor");
        const keep = (index: number, ready: TExecutionContext): BranchResult => {
          if (index === 4) {
            if (!hasValue) return [target, ready];
            return withValue(values[2], ready, (item, branch) => {
              if (!isESString(item)) return unsupported("non-string function name");
              return [target, writeProperty(target, name, item, branch)];
            });
          }
          const flag = values[index];
          const next = (branch: TExecutionContext) => keep(index + 1, branch);
          if (index === 2 || isUndefined(flag)) return next(ready);
          if (!isESBoolean(flag)) return unsupported("unclassified function attribute");
          const change = () => unsupported("function name attribute change");
          return index === 1 ? evaluateBranches(flag, ready, next, change)
            : evaluateBranches(flag, ready, change, next);
        };
        return keep(0, current);
      }
      if (!accessor && originalInstancePrototype(target)) return unsupported("instance prototype data descriptors");
      // Fresh function fields use exactly the ordinary descriptor table.
      // Intrinsic slots are excluded before conversion. Recheck own presence
      // below after field getters have run, including for inherited names.
      if (accessor && !isUndefined(values[5])) return unsupported("setter descriptors");
      // Store the getter itself in an internal slot. Absence of a setter
      // uses the same assignment rules as a read-only data property.
      const stored = accessor ? { type: "function-getter", get: values[4] } : values[2];
      const attributes = {
        enumerable: coerceToBoolean(values[0], current.value.knowledge),
        configurable: coerceToBoolean(values[1], current.value.knowledge),
        writable: accessor ? ESBoolean(false) : coerceToBoolean(values[3], current.value.knowledge)
      };
      if (defer) return defer({ name, value: stored, attributes }, current);
      if (!accessor && !callable) checkDataStorage(target, name, current);
      return evaluateBranches(ownPropertyPresence(target, name, current), current,
        present => {
          if (callable || accessor) return unsupported("redefinition of an existing property");
          checkCreationChain(source, present, false, "Object.defineProperty");
          return redefineData(target, name, values, hasValue, present);
        },
        ready => [target, defineDataProperty(target, name, stored, attributes, ready)]);
    }
    const key = fields[index];
    return bindNormal(inOperator(ESString(key), source, current), (exists, after) =>
      evaluateBranches(coerceToBoolean(exists, after.value.knowledge), after, present => {
        if ((defer || isConstructedError(target)) && (key === "get" || key === "set")) {
          return unsupported("accessor descriptors");
        }
        return bindNormal(readMember(source, key, present, {operation:"Object.defineProperty"}),
          (value, next) => {
            if (key === "get" || key === "set") {
              return withValue(value, next, (item, branch) => {
                if (!isUndefined(item) && !functionDefinition(item)) {
                  if (isPrimitive(item) || isESObject(item)) return typeError(branch);
                  return unsupported("unclassified or exotic accessor");
                }
                return collect(index + 1, values.concat(item), branch, data, true, hasValue);
              });
            }
            if (key === "value") return collect(index + 1, values.concat(value), next, true, accessor, true);
            // ToBoolean belongs to this field's read. Do not inspect later
            // descriptor fields on a branch whose conversion cannot complete.
            return withValue(value, next, (item, branch) => {
              if (!isPrimitive(item) && !isObjectValue(item)) return unsupported("unclassified " + key);
              const flag = coerceToBoolean(item, branch.value.knowledge);
              return collect(index + 1, values.concat(flag), branch, data || key === "writable", accessor, hasValue);
            });
          });
      }, absent => collect(index + 1, values.concat(Undefined), absent, data, accessor, hasValue)));
  };
  return collect(0, [], context);
}

// https://tc39.es/ecma262/multipage/fundamental-objects.html#sec-object.defineproperty
let activeCalls = 0;
export function defineProperty(args: Any[], context: TExecutionContext): BranchResult {
  if (activeCalls >= 16) throw new ExecutionBudgetError("Object.defineProperty exceeds 16 nested calls");
  activeCalls++;
  try {
    return define(args, context);
  } finally {
    activeCalls--;
  }
}

function define(args: Any[], context: TExecutionContext): BranchResult {
  return withValue(args[0] || Undefined, context, (target, branch) => {
    if (isPrimitive(target)) return typeError(branch);
    if (!isObjectValue(target)) return unsupported("unclassified target");
    return bindNormal(propertyKey(args[1] || Undefined, branch, "Object.defineProperty"), (key, converted) =>
      withValue(key, converted, (name, after) => {
        if (!isESString(name) || typeof name.value !== "string") return unsupported("open property key");
        const callable = !!functionDefinition(target) && !(target as {nonConstructible?:boolean}).nonConstructible;
        const model = target as WithProperties;
        if (callable && (isOpaqueReference(target) || !model.properties || model.propertyAccess || model.hostSlots || model.unknownProperties ||
            model.unmodeledPrototype || model.unmodeledOwnPropertyInspection || model.wellKnownSymbols ||
            model.unmodeledPropertyReads && model.unmodeledPropertyReads.includes(name.value) ||
            name.value !== "name" && model.unmodeledPropertyWrites && model.unmodeledPropertyWrites.includes(name.value))) {
          return unsupported("custom function property model");
        }
        if (callable && (isArrayIndex(name.value) ||
            ["length","prototype","caller","arguments","valueOf","toString"].includes(name.value))) {
          return unsupported("reserved or indexed function key");
        }
        if (isConstructedError(target)) {
          if ((name.value !== "message" && name.value !== "name") || isOpaqueReference(target) ||
              model.ownPropertyModel !== "unmodeled" || model.unknownProperties || model.propertyAccess ||
              model.unmodeledOwnPropertyInspection || model.unmodeledPrototype || model.hostSlots || model.wellKnownSymbols ||
              model.unmodeledPropertyReads && model.unmodeledPropertyReads.includes(name.value) ||
              model.unmodeledPropertyWrites && model.unmodeledPropertyWrites.includes(name.value)) {
            return unsupported("requires a modeled Error data property");
          }
        } else if (!callable && (isOpaqueReference(target) || !originalInstancePrototype(target) && (!isESObject(target) || target.ownPropertyModel !== "enumerable-data" || target.unknownProperties ||
            target.propertyAccess || target.unmodeledOwnPropertyInspection || target.unmodeledPrototype ||
            target.unmodeledPropertyReads || target.unmodeledPropertyWrites || target.hostSlots ||
            target.wellKnownSymbols))) return unsupported("requires an ordinary data target");
        const field = name.value;
        return withValue(args[2] || Undefined, after, (source, ready) => descriptor(target as WithProperties, field, source, ready, callable));
      }));
  });
}

// ObjectDefineProperties on Object.create's fresh target. Snapshot keys
// once, then re-check each own descriptor before Get. A field getter may
// delete or replace a later entry. Apply only after all conversions return.
let activeMaps = 0;
export function defineCreatedProperties(target: WithProperties, map: Any, context: TExecutionContext): BranchResult {
  if (isOpaqueReference(map) || !isESObject(map) || map.ownPropertyModel !== "enumerable-data" || !ordinaryPrototype(map)) {
    throw new UnsupportedAnalysisError("Object.create requires an ordinary data descriptor map");
  }
  if (activeMaps >= 4) throw new ExecutionBudgetError("Object.create exceeds 4 nested descriptor maps");
  activeMaps++;
  // Reaching the same key on many independent symbolic paths must also
  // be bounded. Charge before continuing, including each application.
  let remaining = 512;
  try {
    return withKeyOrder(getPropertyKeys(map, context), context, (keys, initial) => {
      if (keys.length > 8) throw new ExecutionBudgetError("Object.create exceeds 8 descriptor keys");
      const collect = (index: number, entries: Definition[], current: TExecutionContext): BranchResult => {
        if (--remaining < 0) throw new ExecutionBudgetError("Object.create exceeds 512 descriptor collection steps");
        if (index === keys.length) {
          for (const entry of entries) {
            current = defineDataProperty(target, entry.name, entry.value, entry.attributes, current);
          }
          return [target, current];
        }
        const name = keys[index];
        const skip = (branch: TExecutionContext) => collect(index + 1, entries, branch);
        const read = (branch: TExecutionContext) =>
          bindNormal(readMember(map, name, branch, { operation: "Object.create" }), (value, after) =>
            withValue(value, after, (source, ready) => {
              if (!isPrimitive(source) && !ordinaryPrototype(source) && !functionDefinition(source)) {
                throw new UnsupportedAnalysisError("Object.create requires a modeled descriptor source");
              }
              if (!isPrimitive(source)) checkCreationChain(source, ready, false);
              return descriptor(target, name, source, ready, false,
                (entry, next) => collect(index + 1, entries.concat(entry), next));
            }));
        return evaluateBranches(ownPropertyPresence(map, name, current), current, present => {
          const attributes = dataAttributes(map, present);
          const flags = attributes && attributes.get(name);
          return flags ? evaluateBranches(flags.enumerable, present, read, skip) : read(present);
        }, skip);
      };
      return collect(0, [], initial);
    });
  } finally {
    activeMaps--;
  }
}
