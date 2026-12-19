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
