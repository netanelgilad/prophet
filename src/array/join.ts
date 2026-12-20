import { ExecutionBudgetError, UnsupportedAnalysisError } from "../execution-context/analysis-failure";
import { BranchResult, evaluateBranches } from "../execution-context/branches";
import { TExecutionContext } from "../execution-context/ExecutionContext";
import { getArrayElements, getProperties, isArrayIndex, maxArrayVectorLength, ownPropertyPresence } from "../execution-context/Heap";
import { isOpaqueReference } from "../execution-context/opaque-reference";
import { getObjectPrototype, prototypeOf } from "../Object/prototype";
import { ESString } from "../string/String";
import { choiceOf, resolveBoolean } from "../symbolic";
import { Any, isArray, isESBoolean, isESNull, isESNumber, isESString, isUndefined, TESBoolean, Undefined } from "../types";
import { ArrayValue, TArray } from "./Array";
import { assertJoinedExpression, assertOrdinaryArrayWrite } from "./joined-write";
import { assertNoInheritedArrayElements } from "./inherited-elements";
import { arrayBoundary, getArrayPrototype, hasDefaultArrayPrototypeIndexedLookup } from "./prototype";

// Scan pure primitive conversions until an unresolved guard is needed. Restart
// under each assumption, so a shared guard across many positions splits once.
// No guest hook can run during a scan. Budgets include all scans and branches.
type Part = string | undefined | TESBoolean;

export function* join(self: TArray<any>, args: Any[], execContext: TExecutionContext) {
  let attempts = 256, visits = 262144, units = 1048576;
  function scan(context: TExecutionContext, depth: number): BranchResult {
    if (depth > 16 || --attempts < 0) throw new ExecutionBudgetError("Array.join exceeds finite choice budget");
    const active = new Set<object>();

    function text(input: Any, separator: boolean): Part {
      let value = input;
      for (;;) {
        charge();
        const choice = choiceOf(value);
        if (!choice) break;
        const known = resolveBoolean(choice.condition, context.value.knowledge);
        if (known === undefined) return choice.condition;
        value = known ? choice.consequent : choice.alternate;
      }
      if (isUndefined(value)) return separator ? "," : "";
      if (isESNull(value)) return separator ? "null" : "";
      if (isESNumber(value)) return typeof value.value === "number" ? String(value.value) : undefined;
      if (isESString(value)) return typeof value.value === "string" ? value.value : undefined;
      if (isESBoolean(value)) {
        const known = resolveBoolean(value, context.value.knowledge);
        return known === undefined ? value : String(known);
      }
      if (!separator && isArray(value)) {
        const nested = value as ArrayValue;
        // A nested array is converted through its own toString and join.
        // Never bypass a replacement, even for a cycle.
        if (nested !== getArrayPrototype() && (prototypeOf(nested, context) !== getArrayPrototype() ||
            resolveBoolean(ownPropertyPresence(nested, "join", context), context.value.knowledge) !== false ||
            resolveBoolean(ownPropertyPresence(nested, "toString", context), context.value.knowledge) !== false)) {
          return arrayBoundary("nested join requires the default string conversion");
        }
        const intrinsic = getArrayPrototype();
        if (!hasDefaultArrayPrototypeIndexedLookup(intrinsic) ||
            getProperties(intrinsic, context).join !== intrinsic.properties.join ||
            resolveBoolean(ownPropertyPresence(intrinsic, "join", context), context.value.knowledge) !== true ||
            resolveBoolean(ownPropertyPresence(intrinsic, "toString", context), context.value.knowledge) !== false) {
          return arrayBoundary("nested join requires the original Array prototype methods");
        }
        for (const link of [nested, intrinsic, getObjectPrototype()]) {
          if (link.wellKnownSymbols && link.wellKnownSymbols.size) return arrayBoundary("nested join symbol conversion");
        }
        return arrayText(nested, ",");
      }
      if ((value as {type?:string}).type === "symbol") throw new UnsupportedAnalysisError("Array.join symbol conversion");
      throw new UnsupportedAnalysisError("Array.join does not support object-to-primitive conversion");
    }

    function charge() {
      if (--visits < 0) throw new ExecutionBudgetError("Array.join exceeds visit budget");
    }

    // A merge can lose the common vector but retain complete ordinary
    // storage. Reconstruct only this path's layout from the current heap.
    // A hole stays absent until the inherited lookup check below.
    function positions(array: ArrayValue): Any[] | TESBoolean {
      const entry = context.value.heap && context.value.heap.get(array);
      if (!entry || !entry.presence || entry.symbolicArray || array.shape.kind !== "elements" ||
          !Object.prototype.hasOwnProperty.call(entry.properties, "length") || !entry.properties.length) {
        return arrayBoundary("join requires known element positions");
      }
      assertOrdinaryArrayWrite(array);
      const ownLength = ownPropertyPresence(array, "length", context);
      assertJoinedExpression(ownLength, charge);
      if (resolveBoolean(ownLength, context.value.knowledge) !== true) {
        return arrayBoundary("join requires an own length");
      }
      let length = entry.properties.length;
      assertJoinedExpression(length, charge);
      for (;;) {
        charge();
        const choice = choiceOf(length);
        if (!choice) break;
        const known = resolveBoolean(choice.condition, context.value.knowledge);
        if (known === undefined) return choice.condition;
        length = known ? choice.consequent : choice.alternate;
      }
      if (!isESNumber(length) || typeof length.value !== "number" || !Number.isInteger(length.value) ||
          length.value < 0 || length.value > 0xffffffff) return arrayBoundary("join requires a finite array length");
      if (length.value > maxArrayVectorLength || length.value > visits) {
        throw new ExecutionBudgetError("Array.join exceeds layout budget");
      }
      visits -= length.value;
      const elements = new Array<Any>(length.value);
      let sparse = false;
      for (let index = 0; index < elements.length; index++) {
        const presence = ownPropertyPresence(array, String(index), context);
        assertJoinedExpression(presence, charge);
        const present = resolveBoolean(presence, context.value.knowledge);
        if (present === undefined) return presence;
        if (!present) { sparse = true; continue; }
        if (!Object.prototype.hasOwnProperty.call(entry.properties, index) || !entry.properties[index]) {
          return arrayBoundary("join requires stored values for present positions");
        }
        assertJoinedExpression(entry.properties[index], charge);
        elements[index] = entry.properties[index];
      }
      if (sparse) {
        const intrinsic = getArrayPrototype(), object = getObjectPrototype();
        if (prototypeOf(array, context) !== intrinsic || !hasDefaultArrayPrototypeIndexedLookup(intrinsic) ||
            prototypeOf(intrinsic, context) !== object || object.propertyAccess || !isESNull(prototypeOf(object, context))) {
          return arrayBoundary("join requires ordinary inherited index lookup");
        }
        for (const link of [intrinsic, object]) {
          if (link.unknownProperties || link.unmodeledPrototype) return arrayBoundary("join requires known prototypes");
          for (const name of link.unmodeledPropertyReads || []) {
            charge();
            if (isArrayIndex(name) && Number(name) < elements.length &&
                !Object.prototype.hasOwnProperty.call(elements, name)) return arrayBoundary("unmodeled inherited join index");
          }
        }
      }
      return elements;
    }

    function arrayText(array: ArrayValue, separator: string | undefined): Part {
      if (active.has(array)) return "";
      if (active.size >= 32) throw new ExecutionBudgetError("Array.join exceeds 32 nested arrays");
      if (isOpaqueReference(array) || array.hostSlots || array.unknownProperties || array.unmodeledPrototype ||
          (array !== getArrayPrototype() && array.unmodeledPropertyReads && array.unmodeledPropertyReads.length) ||
          (array.propertyAccess && !hasDefaultArrayPrototypeIndexedLookup(array))) {
        return arrayBoundary("join requires modeled array elements");
      }
      const elements = getArrayElements(array, context) || positions(array);
      if (!Array.isArray(elements)) return elements;
      if (elements.length > visits) throw new ExecutionBudgetError("Array.join exceeds visit budget");
      assertNoInheritedArrayElements(array, elements, context);
      active.add(array);
      const parts: string[] = [];
      let unknown = separator === undefined && elements.length > 1;
      let size = Math.max(0, elements.length - 1) * (separator ? separator.length : 0);
      for (let i = 0; i < elements.length; i++) {
        const part = text(elements[i] || Undefined, false);
        if (typeof part === "object") return part;
        if (part === undefined) unknown = true;
        parts.push(part || "");
        size += part ? part.length : 0;
      }
      active.delete(array);
      if (unknown) return undefined;
      if (size > units) throw new ExecutionBudgetError("Array.join exceeds output budget");
      units -= size;
      return parts.join(separator);
    }

    const separator = text(args[0] || Undefined, true);
    const result = typeof separator === "object" ? separator : arrayText(self as ArrayValue, separator);
    if (typeof result !== "object") return [ESString(result), context];
    return evaluateBranches(result, context, yes => scan(yes, depth + 1), no => scan(no, depth + 1));
  }
  return scan(execContext, 0);
}
