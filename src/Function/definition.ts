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
const initialTables = new WeakMap<object, object>();
export function hasInitialFunctionTable(value: object): boolean {
  const table = initialTables.get(value);
  return !!table && (Object.getOwnPropertyDescriptor(value, "properties") || {}).value === table;
}
export function registerDefinition(value: object, definition: FunctionDefinition): void {
  definitions.set(value, definition);
  const table = Object.getOwnPropertyDescriptor(value, "properties");
  if (table && table.value) initialTables.set(value, table.value);
}
export function functionDefinition(value: object): FunctionDefinition | undefined {
  return definitions.get(value);
}
