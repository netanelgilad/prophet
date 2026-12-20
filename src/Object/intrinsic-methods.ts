import { Any, FunctionBinding, WithProperties } from "../types";

// Opt in while initializing an intrinsic whose installed built-in methods
// all have the standard writable, non-enumerable, configurable attributes.
// Keep original identities outside guest storage. Assignment changes the
// current heap value without turning an expando or an alias into a built-in.
const methods = new WeakMap<object, Map<string, Any>>();

export function registerIntrinsicMethods(owner: WithProperties): void {
  const installed = new Map<string, Any>();
  for (const name of Object.keys(owner.properties)) {
    const value = owner.properties[name] as FunctionBinding & {type: string; nonConstructible?: boolean};
    if (value.type !== "function" || !value.nonConstructible || !value.function ||
        typeof value.function.implementation !== "function") continue;
    const label = value.properties.name as {type: string; value?: string};
    if (label && label.type === "string" && label.value === name) installed.set(name, value);
  }
  methods.set(owner, installed);
}

export function hasIntrinsicMethod(owner: WithProperties, name: string): boolean {
  const installed = methods.get(owner);
  return !!installed && installed.has(name) && installed.get(name) === owner.properties[name];
}
