import { readMember } from "../ASTResolvers";
import { ESBoolean, coerceToBoolean } from "../boolean/ESBoolean";
import { isObjectValue, withValue } from "../conversion/toString";
import { createError } from "../error/Error";
import { bindNormal } from "../evaluate";
import { ExecutionBudgetError, UnsupportedAnalysisError } from "../execution-context/analysis-failure";
import { BranchResult, evaluateBranches } from "../execution-context/branches";
import { TExecutionContext } from "../execution-context/ExecutionContext";
import { functionDefinition } from "../Function/definition";
import { writeProperty, isArrayIndex, defineDataProperty, ownPropertyPresence } from "../execution-context/Heap";
import { isESObject } from "../Object";
import { inOperator, propertyKey } from "../operators/hasProperty";
import { ESString } from "../string/String";
import { Any, Undefined, ThrownValue, WithProperties, isESString, isESNull, isUndefined, isESNumber, isESBoolean } from "../types";

function unsupported(detail: string): never {
  throw new UnsupportedAnalysisError("Object.defineProperty " + detail);
}

function typeError(context: TExecutionContext): BranchResult {
  return [ThrownValue(createError("TypeError", ESString())), context];
}

function isPrimitive(value: Any) {
  return isESNull(value) || isUndefined(value) || isESBoolean(value) || isESNumber(value) || isESString(value);
}

// ToPropertyDescriptor examines inherited fields too. Keep the specified
// HasProperty/Get order and don't treat an explicit undefined accessor as absent.
const fields = ["enumerable", "configurable", "value", "writable", "get", "set"];
function descriptor(target: WithProperties, name: string, source: Any, context: TExecutionContext, callable: boolean): BranchResult {
  if (isPrimitive(source)) return typeError(context);
  if (!isObjectValue(source)) return unsupported("unclassified descriptor");
  const collect = (index: number, values: Any[], current: TExecutionContext, data = false, accessor = false, hasValue = false): BranchResult => {
    if (index === fields.length) {
      if (accessor && data) return typeError(current);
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
      if (callable && !accessor) return unsupported("function data descriptors");
      if (accessor && !isUndefined(values[5])) return unsupported("setter descriptors");
      // Store the getter itself in an internal slot. Absence of a setter
      // uses the same assignment rules as a read-only data property.
      const stored = accessor ? { type: "function-getter", get: values[4] } : values[2];
      return evaluateBranches(ownPropertyPresence(target, name, current), current,
        () => unsupported("redefinition of an existing property"),
        ready => [target, defineDataProperty(target, name, stored, {
          enumerable: coerceToBoolean(values[0], ready.value.knowledge),
          configurable: coerceToBoolean(values[1], ready.value.knowledge),
          writable: accessor ? ESBoolean(false) : coerceToBoolean(values[3], ready.value.knowledge)
        }, ready)]);
    }
    const key = fields[index];
    return bindNormal(inOperator(ESString(key), source, current), (exists, after) =>
      evaluateBranches(coerceToBoolean(exists, after.value.knowledge), after, present => {
        if (!callable && (key === "get" || key === "set")) return unsupported("accessor descriptors");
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
        if (callable && (model.propertyAccess || model.hostSlots || model.unknownProperties ||
            model.unmodeledPrototype || model.unmodeledOwnPropertyInspection || model.wellKnownSymbols ||
            model.unmodeledPropertyReads && model.unmodeledPropertyReads.includes(name.value) ||
            name.value !== "name" && model.unmodeledPropertyWrites && model.unmodeledPropertyWrites.includes(name.value))) {
          return unsupported("custom function property model");
        }
        if (callable && (isArrayIndex(name.value) ||
            ["length","prototype","caller","arguments","valueOf","toString"].includes(name.value))) {
          return unsupported("reserved or indexed function key");
        }
        if (!callable && (!isESObject(target) || target.ownPropertyModel !== "enumerable-data" || target.unknownProperties ||
            target.propertyAccess || target.unmodeledOwnPropertyInspection || target.unmodeledPrototype ||
            target.unmodeledPropertyReads || target.unmodeledPropertyWrites || target.hostSlots ||
            target.wellKnownSymbols)) return unsupported("requires an ordinary data target");
        const field = name.value;
        return withValue(args[2] || Undefined, after, (source, ready) => descriptor(target as WithProperties, field, source, ready, callable));
      }));
  });
}
