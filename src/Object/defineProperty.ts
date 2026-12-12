import { readMember } from "../ASTResolvers";
import { coerceToBoolean } from "../boolean/ESBoolean";
import { isObjectValue, withValue } from "../conversion/toString";
import { createError } from "../error/Error";
import { bindNormal } from "../evaluate";
import { UnsupportedAnalysisError } from "../execution-context/analysis-failure";
import { BranchResult, evaluateBranches } from "../execution-context/branches";
import { TExecutionContext } from "../execution-context/ExecutionContext";
import { defineDataProperty, ownPropertyPresence } from "../execution-context/Heap";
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
function descriptor(target: WithProperties, name: string, source: Any, context: TExecutionContext): BranchResult {
  if (isPrimitive(source)) return typeError(context);
  if (!isObjectValue(source)) return unsupported("unclassified descriptor");
  const collect = (index: number, values: Any[], current: TExecutionContext): BranchResult => {
    if (index === fields.length) {
      return evaluateBranches(ownPropertyPresence(target, name, current), current,
        () => unsupported("redefinition of an existing property"),
        ready => [target, defineDataProperty(target, name, values[2], {
          enumerable: coerceToBoolean(values[0], ready.value.knowledge),
          configurable: coerceToBoolean(values[1], ready.value.knowledge),
          writable: coerceToBoolean(values[3], ready.value.knowledge)
        }, ready)]);
    }
    const key = fields[index];
    return bindNormal(inOperator(ESString(key), source, current), (exists, after) =>
      evaluateBranches(coerceToBoolean(exists, after.value.knowledge), after, present => {
        if (key === "get" || key === "set") return unsupported("accessor descriptors");
        return bindNormal(readMember(source, key, present, {operation:"Object.defineProperty"}),
          (value, next) => {
            if (key === "value") return collect(index + 1, values.concat(value), next);
            // ToBoolean belongs to this field's read. Do not inspect later
            // descriptor fields on a branch whose conversion cannot complete.
            return withValue(value, next, (item, branch) => {
              if (!isPrimitive(item) && !isObjectValue(item)) return unsupported("unclassified " + key);
              const flag = coerceToBoolean(item, branch.value.knowledge);
              return collect(index + 1, values.concat(flag), branch);
            });
          });
      }, absent => collect(index + 1, values.concat(Undefined), absent)));
  };
  return collect(0, [], context);
}

// https://tc39.es/ecma262/multipage/fundamental-objects.html#sec-object.defineproperty
export function defineProperty(args: Any[], context: TExecutionContext): BranchResult {
  return withValue(args[0] || Undefined, context, (target, branch) => {
    if (isPrimitive(target)) return typeError(branch);
    if (!isObjectValue(target)) return unsupported("unclassified target");
    return bindNormal(propertyKey(args[1] || Undefined, branch, "Object.defineProperty"), (key, converted) =>
      withValue(key, converted, (name, after) => {
        if (!isESString(name) || typeof name.value !== "string") return unsupported("open property key");
        if (!isESObject(target) || target.ownPropertyModel !== "enumerable-data" || target.unknownProperties ||
            target.propertyAccess || target.unmodeledOwnPropertyInspection || target.unmodeledPrototype ||
            target.unmodeledPropertyReads || target.unmodeledPropertyWrites || target.hostSlots ||
            target.wellKnownSymbols) return unsupported("requires an ordinary data target");
        const field = name.value;
        return withValue(args[2] || Undefined, after, (source, ready) => descriptor(target, field, source, ready));
      }));
  });
}
