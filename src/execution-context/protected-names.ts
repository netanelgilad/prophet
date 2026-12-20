import { Any, WithProperties } from "../types";
import { TExecutionContext } from "./ExecutionContext";
import { UnsupportedAnalysisError } from "./analysis-failure";

// A host can establish a complete ordered name list even when slot values
// and descriptors remain partial. This never grants property access, and
// copying the public model cannot copy its evidence.
const certificates = new WeakMap<object, {
  names: ReadonlyArray<string>;
  table: object;
  slots: [string, Any][];
  writableData?: ReadonlyMap<string, { value: Any; enumerable: boolean }>;
}>();

export function registerProtectedNames(target: WithProperties, names: ReadonlyArray<string>,
  writableConfigurableData?: { nonEnumerable: string[] }): void {
  const keys = new Set(names);
  const table = target.properties;
  const slots = Object.getOwnPropertyNames(table).map((name): [string, Any] => {
    const slot = Object.getOwnPropertyDescriptor(table, name)!;
    if (!keys.has(name) || !("value" in slot) || !slot.writable || !slot.enumerable || !slot.configurable) {
      throw Error("Missing protected host property evidence");
    }
    return [name, slot.value];
  });
  if (keys.size !== names.length || certificates.has(target)) throw Error("Duplicate protected host property evidence");
  // Descriptor knowledge is separate from ordered names. Opt in only when
  // every string field has a value and is both writable and configurable.
  let writableData: Map<string, { value: Any; enumerable: boolean }> | undefined;
  if (writableConfigurableData) {
    const hidden = new Set(writableConfigurableData.nonEnumerable);
    if (slots.length !== keys.size || Array.from(hidden).some(name => !keys.has(name))) {
      throw Error("Incomplete protected data descriptors");
    }
    writableData = new Map();
    for (const [key, value] of slots) writableData.set(key, { value, enumerable: !hidden.has(key) });
  }
  certificates.set(target, { names: Object.freeze(names.slice()), table, slots, writableData });
}

function checked(target: object, context: TExecutionContext) {
  const record = certificates.get(target);
  if (!record) return undefined;
  const {table, slots} = record;
  const wrapper = Object.getOwnPropertyDescriptor(target, "properties");
  const currentNames = Object.getOwnPropertyNames(table);
  if (context.value.heap && context.value.heap.has(target) ||
      !wrapper || wrapper.value !== table || !wrapper.writable || !wrapper.enumerable || !wrapper.configurable ||
      currentNames.length !== slots.length ||
      slots.some(([name, original], index) => {
        const current = Object.getOwnPropertyDescriptor(table, name);
        return currentNames[index] !== name || !current || !("value" in current) ||
          !current.writable || !current.enumerable || !current.configurable || current.value !== original;
      })) {
    throw new UnsupportedAnalysisError("Reflection requires an unchanged protected host object");
  }
  return record;
}

export function protectedNames(target: object, context: TExecutionContext): ReadonlyArray<string> | undefined {
  const record = checked(target, context);
  return record && record.names;
}

// A null result proves absence. Undefined leaves the normal guard in force.
export function protectedField(target: object, name: string, context: TExecutionContext) {
  const record = checked(target, context);
  if (!record || !record.writableData) return undefined;
  const field = record.writableData.get(name);
  return field ? { ...field } : null;
}
