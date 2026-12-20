import { TExecutionContext } from "../execution-context/ExecutionContext";
import { UnsupportedAnalysisError } from "../execution-context/analysis-failure";
import { dataAttributes, getProperties, ownPropertyPresence } from "../execution-context/Heap";
import { Any, WithProperties } from "../types";

// Only exact, write-guarded intrinsic identities are registered. A copied
// shape, a child object or an arbitrary embedding supplies no evidence.
type Field = { value: Any; writable: boolean; configurable: boolean } | { get: Any };
const fields = new WeakMap<object, Map<string, Field>>();
const complete = new WeakSet<object>();

export function registerCollectionFields(ctor: WithProperties, prototype: WithProperties, getter?: Any) {
  fields.set(ctor, new Map([["prototype", { value: prototype, writable: false, configurable: false }]]));
  const members = new Map<string, Field>();
  for (const key of Object.keys(prototype.properties)) {
    members.set(key, {value: prototype.properties[key], writable: true, configurable: true});
  }
  if (getter) {
    members.set("size", {get: getter});
    // The accessor function has exactly name and length as own string keys.
    // Ordinary inherited lookup must still visit the current prototype chain.
    const metadata = new Map<string, Field>();
    for (const key of ["length","name"]) metadata.set(key, {
      value: (getter as WithProperties).properties[key], writable: false, configurable: true
    });
    fields.set(getter, metadata);
    complete.add(getter);
  }
  fields.set(prototype, members);
}

// undefined means unclassified, null proves own absence.
export function collectionField(owner: Any, name: string, context: TExecutionContext): Field | null | undefined {
  const registered = fields.get(owner);
  if (!registered) return;
  const field = registered.get(name);
  if (!field && !complete.has(owner)) return;
  const model = owner as WithProperties;
  const current = getProperties(model, context);
  const own = ownPropertyPresence(model, name, context);
  const data = !!field && "value" in field;
  if (dataAttributes(model, context) || own.value !== data ||
      Object.prototype.hasOwnProperty.call(current, name) !== data ||
      field && "value" in field && current[name] !== field.value) {
    throw new UnsupportedAnalysisError("Changed intrinsic collection descriptor");
  }
  return field || null;
}
