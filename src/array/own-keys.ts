import { withKeyObservation } from "../effects";
import { ExecutionBudgetError, UnsupportedAnalysisError } from "../execution-context/analysis-failure";
import { BranchResult } from "../execution-context/branches";
import { TExecutionContext } from "../execution-context/ExecutionContext";
import { dataAttributes, getArrayElements, getProperties, getPropertyKeys, isArrayIndex,
  maxArrayVectorLength, ownPropertyPresence } from "../execution-context/Heap";
import { isOpaqueReference } from "../execution-context/opaque-reference";
import { PropertyKeys } from "../execution-context/PropertyKeys";
import { withKeyOrder } from "../Object/enumeration";
import { ESString } from "../string/String";
import { choiceOf, resolveBoolean } from "../symbolic";
import { isESBoolean, isESNumber } from "../types";
import { Array as ESArray, ArrayValue, getArrayPrototype } from "./Array";
import { assertJoinedExpression } from "./joined-write";

// The only non-enumerable own string of an ordinary array with complete
// assignment-created storage is length. Both operations validate the same
// storage, without reading elements, visiting holes or walking prototypes.
export function arrayOwnKeys(array: ArrayValue, context: TExecutionContext,
  operation: "Object.keys" | "Object.getOwnPropertyNames" = "Object.keys"): BranchResult {
  function unsupported(): never {
    throw new UnsupportedAnalysisError(operation + " requires complete ordinary array storage");
  }
  return withKeyObservation(array, context, (started, finish) => {
    const initialLength = array.properties && Object.getOwnPropertyDescriptor(array.properties, "length");
    if (isOpaqueReference(array) || !array.shape || array.shape.kind !== "elements" ||
        !Array.isArray(array.value) || !initialLength || !initialLength.value ||
        initialLength.value.value !== array.value.length || !array.modeledPrototype ||
        array.prototype !== getArrayPrototype() || array.ownPropertyModel !== "unmodeled" ||
        array.propertyAccess || array.hostSlots || array.unknownProperties || array.unmodeledPrototype ||
        array.unmodeledOwnPropertyInspection || array.unmodeledPropertyReads && array.unmodeledPropertyReads.length ||
        array.unmodeledPropertyWrites && array.unmodeledPropertyWrites.length || dataAttributes(array, started)) {
      return unsupported();
    }
    let remaining = 262144;
    function charge() {
      if (--remaining < 0) throw new ExecutionBudgetError(operation + " exceeds array storage budget");
    }
    const entry = started.value.heap && started.value.heap.get(array);
    const properties = getProperties(array, started);
    const elements = getArrayElements(array, started);
    if (!properties || !Object.prototype.hasOwnProperty.call(properties, "length") ||
        entry && entry.symbolicArray || elements && !Array.isArray(elements) ||
        !elements && !(entry && entry.keyOrder && entry.presence)) return unsupported();
    // The VM stores slots as ordinary data in a table. Never evaluate a
    // host getter in supplied storage or silently skip a hidden field.
    const stored = Object.getOwnPropertyNames(properties);
    for (const name of stored) {
      charge();
      const descriptor = Object.getOwnPropertyDescriptor(properties, name)!;
      if (!descriptor.enumerable || !descriptor.value) return unsupported();
    }
    const presence = entry && entry.presence;
    if (presence) for (const name of Object.getOwnPropertyNames(presence)) {
      charge();
      const bit = Object.getOwnPropertyDescriptor(presence, name)!.value;
      if (!bit || !isESBoolean(bit)) return unsupported();
      if (!Object.prototype.hasOwnProperty.call(properties, name)) {
        assertJoinedExpression(bit, charge);
        if (resolveBoolean(bit, started.value.knowledge) !== false) return unsupported();
      }
    }
    if (elements) {
      for (const index in elements) if (Object.prototype.hasOwnProperty.call(elements, index)) {
        charge();
        if (!Object.prototype.hasOwnProperty.call(properties, index)) return unsupported();
      }
    }
    const order = getPropertyKeys(array, started);
    let choices = 128;
    function verify(node: PropertyKeys, depth: number): void {
      if (!node) return unsupported();
      if (node.kind === "keys" && Array.isArray(node.keys)) return;
      if (node.kind !== "choice" || !node.condition || !isESBoolean(node.condition)) return unsupported();
      if (depth >= 16 || --choices < 0) throw new ExecutionBudgetError(operation + " exceeds array order budget");
      assertJoinedExpression(node.condition, charge);
      verify(node.consequent, depth + 1);
      verify(node.alternate, depth + 1);
    }
    verify(order, 0);
    assertJoinedExpression(properties.length, charge);
    return withKeyOrder(order, started, (keys, branch) => {
      let length = properties.length;
      for (;;) {
        const choice = choiceOf(length);
        if (!choice) break;
        const known = resolveBoolean(choice.condition, branch.value.knowledge);
        if (known === undefined) return unsupported();
        length = known ? choice.consequent : choice.alternate;
      }
      if (!isESNumber(length) || typeof length.value !== "number" || !Number.isInteger(length.value) ||
          length.value < 0 || length.value > 0xffffffff || elements && elements.length !== length.value) return unsupported();
      const present = new Set<string>();
      for (const name of stored) {
        const presence = ownPropertyPresence(array, name, branch);
        if (!presence) return unsupported();
        assertJoinedExpression(presence, charge);
        const known = resolveBoolean(presence, branch.value.knowledge);
        if (known === undefined || isArrayIndex(name) && (known && Number(name) >= length.value ||
            elements && Object.prototype.hasOwnProperty.call(elements, name) !== known)) return unsupported();
        if (known) present.add(name);
      }
      if (!present.has("length")) return unsupported();
      const names: string[] = [];
      let previous = -1;
      for (const key of keys) {
        charge();
        if (!present.delete(key)) return unsupported();
        if (isArrayIndex(key)) {
          if (Number(key) <= previous) return unsupported();
          previous = Number(key);
        } else {
          if (operation === "Object.getOwnPropertyNames" && previous !== Infinity && key !== "length") return unsupported();
          previous = Infinity;
        }
        if (key !== "length" || operation === "Object.getOwnPropertyNames") names.push(key);
      }
      if (present.size) return unsupported();
      if (names.length > maxArrayVectorLength) throw new ExecutionBudgetError(operation + " exceeds array result budget");
      const result = ESArray(names.map(key => ESString(key)));
      return [result, finish(result, branch)];
    });
  });
}
