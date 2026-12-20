import { WithProperties } from "../types";
import { TExecutionContext } from "./ExecutionContext";
import { UnsupportedAnalysisError } from "./analysis-failure";

// A host can establish a complete ordered name list even when slot values
// and descriptors remain partial. This never grants property access, and
// copying the public model cannot copy its evidence.
const certificates = new WeakMap<object, {
  names: ReadonlyArray<string>;
  table: object;
  slots: [string, unknown][];
}>();

export function registerProtectedNames(target: WithProperties, names: ReadonlyArray<string>): void {
  const keys = new Set(names);
  const table = target.properties;
  const slots = Object.getOwnPropertyNames(table).map((name): [string, unknown] => {
    const slot = Object.getOwnPropertyDescriptor(table, name)!;
    if (!keys.has(name) || !("value" in slot) || !slot.writable || !slot.enumerable || !slot.configurable) {
      throw Error("Missing protected host property evidence");
    }
    return [name, slot.value];
  });
  if (keys.size !== names.length || certificates.has(target)) throw Error("Duplicate protected host property evidence");
  certificates.set(target, { names: Object.freeze(names.slice()), table, slots });
}

export function protectedNames(target: object, context: TExecutionContext): ReadonlyArray<string> | undefined {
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
    throw new UnsupportedAnalysisError("Object.getOwnPropertyNames requires an unchanged protected host object");
  }
  return record.names;
}
