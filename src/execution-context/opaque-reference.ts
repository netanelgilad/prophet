// Opaque references preserve identity and a known callable/object kind.
// Their absent descriptor tables cannot prove inherited writes are allowed.
const opaque = new WeakSet<object>();

export function opaqueReference<T extends object>(value: T): T {
  opaque.add(value);
  return value;
}

export function isOpaqueReference(value: object): boolean {
  return opaque.has(value);
}

// These identities have a pinned, immutable list of enumerable *string*
// properties. It is not a complete descriptor table: symbols may be present.
const strings = new WeakMap<object, ReadonlyArray<string>>();
export function registerOpaqueStrings(value: object, properties: object): void {
  if (!isOpaqueReference(value)) throw new Error("Expected an opaque reference");
  strings.set(value, Object.freeze(Object.keys(properties)));
}
export function opaqueStrings(value: object): ReadonlyArray<string> | undefined {
  return strings.get(value);
}
