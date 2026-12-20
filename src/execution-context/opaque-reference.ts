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
// A protected native prefix may establish absence for selected names only.
// This certificate never identifies the actual parent of any hidden link.
const misses = new WeakMap<object, (name: string) => boolean>();
export function missesOpaquePrefix(value: object, name: string): boolean {
  const check = misses.get(value);
  return !!check && check(name);
}
export function registerOpaquePrototype(value: object, shadowable: ReadonlyArray<string>,
  absentBeforeObject?: (name: string) => boolean): void {
  if (!isOpaqueReference(value)) throw new Error("Expected an opaque reference");
  prototypes.set(value, new Set(shadowable));
  if (absentBeforeObject) misses.set(value, absentBeforeObject);
}
export function opaquePrototypeWrites(value: object): ReadonlySet<string> | undefined {
  return prototypes.get(value);
}

// Some protected native chains contain only writable data properties for
// string keys up to (but excluding) Object.prototype. This stronger contract
// needs a complete key set. A miss resumes lookup on the live Object.prototype.
// It does not expose the intermediate links, symbols or property values.
const dataParents = new WeakSet<object>();
export function registerOpaqueDataChain(value: object, names: ReadonlyArray<string>): void {
  // Ordinary misses resume on the live Object.prototype. Keep its legacy
  // accessor and methods absent from the VM's property table guarded: the
  // native prefix alone cannot supply the missing receiver or values.
  const reserved = new Set([...names, "__proto__", "isPrototypeOf", "toLocaleString",
    "__defineGetter__", "__defineSetter__", "__lookupGetter__", "__lookupSetter__"]);
  registerOpaquePrototype(value, names, name => !reserved.has(name));
  dataParents.add(value);
}
export function hasOpaqueDataChain(value: object): boolean {
  return dataParents.has(value);
}

// Cycle detection only. A pinned native prefix can exclude ordinary objects
// without revealing its hidden parents or certifying any property behavior.
// Bind the proof to the original records, never a guest constructor name.
const fixedPrefixes = new WeakMap<object, () => number>();
export function registerFixedOpaquePrefix(value: object, depth: number, records: object[]): void {
  if (!prototypes.has(value) || !Number.isSafeInteger(depth) || depth < 1) {
    throw new Error("Expected a registered native prototype prefix");
  }
  const unchanged = [value, ...records].map(record => {
    const proto = Object.getPrototypeOf(record);
    const fields = Reflect.ownKeys(record).map(key => {
      const descriptor = Object.getOwnPropertyDescriptor(record, key)!;
      if (!("value" in descriptor)) throw new Error("Expected native data records");
      return { key, original: descriptor.value };
    });
    return () => Object.getPrototypeOf(record) === proto && Reflect.ownKeys(record).length === fields.length &&
      fields.every(({key, original}) => {
        const current = Object.getOwnPropertyDescriptor(record, key);
        return current && "value" in current && current.value === original;
      });
  });
  fixedPrefixes.set(value, () => unchanged.every(check => check()) ? depth : 0);
}
export function fixedOpaquePrefixDepth(value: object): number {
  const check = fixedPrefixes.get(value);
  return check ? check() : 0;
}
