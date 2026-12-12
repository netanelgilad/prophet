import { WithProperties } from "../types";

// A partial intrinsic can have an open set of ordinary data names while
// reserving its own accessors and protocols. This is private model metadata.
const ordinaryNames = new WeakMap<object, { permits: (key: string) => boolean; writable: boolean }>();
export function registerOrdinaryNames(value: WithProperties, permits: (key: string) => boolean, writable: boolean) {
  ordinaryNames.set(value, { permits, writable });
}

export function hasOrdinaryName(value: WithProperties, key: string, write = false): boolean {
  const model = ordinaryNames.get(value);
  return !!model && (!write || model.writable) && model.permits(key);
}
