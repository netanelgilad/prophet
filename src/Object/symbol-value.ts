import { Any } from "../types";

// A guest symbol is a VM identity, never a native Symbol in the CLI graph.
// Only registered identities can be distinguished or rendered as symbols.
const descriptions = new WeakMap<object,string>();
// A known description alone cannot rule out membership in Symbol.for's registry.
const nonRegistry = new WeakSet<object>();
export function isNonRegistrySymbol(value: Any) {
  return nonRegistry.has(value);
}
export function registerSymbol(value: Any, description: string, nonRegistrySymbol = false) {
  if (nonRegistrySymbol) nonRegistry.add(value);
  descriptions.set(value, description);
}
export function symbolDescription(value: Any) {
  return descriptions.get(value);
}

// A fresh Symbol with the same description is a different property key.
export const iteratorKeys = new WeakSet<Any>();
