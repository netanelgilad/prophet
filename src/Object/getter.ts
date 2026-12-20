import { ExecutionBudgetError, UnsupportedAnalysisError } from "../execution-context/analysis-failure";
import { TExecutionContext } from "../execution-context/ExecutionContext";
import { dataAttributes, getProperties } from "../execution-context/Heap";
import { choiceOf, resolveBoolean } from "../symbolic";
import { Any, WithProperties } from "../types";

// Keep the existing graph slot. A getter is read-only, with no setter.
// Its getter function is a guest value, not an embedding callback.
export type GetterSlot = { type: "function-getter"; get: Any };
export function isGetterSlot(value: Any): value is GetterSlot {
  return (value as {type?: string}).type === "function-getter";
}

// Some host paths still copy storage or replay reads. Neither is a valid
// simulation of invoking a guest getter. Stop before observing such a map,
// including a possible getter on an unresolved arm of a joined property.
export function guardGetterStorage(object: WithProperties, context: TExecutionContext, operation: string): void {
  const attributes = dataAttributes(object, context);
  if (!attributes) return;
  const properties = getProperties(object, context);
  let remaining = 512;
  for (const name of attributes.keys()) {
    const pending = [properties[name]];
    while (pending.length) {
      if (--remaining < 0) throw new ExecutionBudgetError(operation + " exceeds 512 descriptor checks");
      const item = pending.pop()!;
      if (!item) continue;
      if (isGetterSlot(item)) throw new UnsupportedAnalysisError(operation + " with accessor storage");
      const choice = choiceOf(item);
      if (choice) {
        const known = resolveBoolean(choice.condition, context.value.knowledge);
        if (known !== false) pending.push(choice.consequent);
        if (known !== true) pending.push(choice.alternate);
      }
    }
  }
}
