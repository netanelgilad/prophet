import { ESTree } from "cherow";
import { Environment } from "../execution-context/ExecutionContext";

export type FunctionDefinition = {
  statements: ESTree.Statement[];
  params: ESTree.Pattern[];
  environment: Environment;
};

// Keep executable function identity separate from analysis metadata.
const definitions = new WeakMap<object, FunctionDefinition>();
// Retain the original metadata table privately. A replacement supplied by
// an embedding has no evidence about its original key attributes.
const initialTables = new WeakMap<object, { table: object; hasPrototype: boolean }>();
export function initialFunctionKeys(value: object): string[] | undefined {
  const initial = initialTables.get(value);
  if (!initial || (Object.getOwnPropertyDescriptor(value, "properties") || {}).value !== initial.table) return undefined;
  return initial.hasPrototype ? ["prototype", "length", "name"] : ["length", "name"];
}
export function registerDefinition(value: object, definition: FunctionDefinition): void {
  definitions.set(value, definition);
  const table = Object.getOwnPropertyDescriptor(value, "properties");
  if (table && table.value && Object.prototype.hasOwnProperty.call(table.value, "name")) {
    initialTables.set(value, { table: table.value, hasPrototype: Object.prototype.hasOwnProperty.call(table.value, "prototype") });
  }
}
export function functionDefinition(value: object): FunctionDefinition | undefined {
  return definitions.get(value);
}
