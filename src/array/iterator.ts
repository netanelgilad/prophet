import { createIterator } from "../iterator";
import { Any } from "../types";
import { getArrayPrototype } from "./prototype";
import { assertIteratorPrototypeChain, assertOrdinaryArrayIterator } from "./spread";
import { TExecutionContext } from "../execution-context/ExecutionContext";

export function checkValuesReceiver(receiver: Any, context: TExecutionContext) {
  if (receiver !== getArrayPrototype()) assertOrdinaryArrayIterator(receiver, context);
  else assertIteratorPrototypeChain(context);
}

export function createValuesIterator(receiver: Any, context: TExecutionContext) {
  checkValuesReceiver(receiver, context);
  return createIterator("Array");
}
