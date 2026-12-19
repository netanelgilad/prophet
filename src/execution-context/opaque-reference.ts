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

// Identity admission for Object.create does not imply complete prototype
// knowledge. A listed key can become an own data property on a fresh child
// (absent through the chain, or the first inherited descriptor is writable).
const prototypes = new WeakMap<object, ReadonlySet<string>>();
export function registerOpaquePrototype(value: object, shadowable: ReadonlyArray<string>): void {
  if (!isOpaqueReference(value)) throw new Error("Expected an opaque reference");
  prototypes.set(value, new Set(shadowable));
}
export function opaquePrototypeWrites(value: object): ReadonlySet<string> | undefined {
  return prototypes.get(value);
}
