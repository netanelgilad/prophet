import { ESObject } from "../Object";
import { getObjectPrototype } from "../Object/prototype";
import { opaqueReference } from "../execution-context/opaque-reference";
import { markUnsupportedBoundaryObject } from "../execution-context/analysis-failure";
import { Any } from "../types";
import { getArrayPrototype } from "./prototype";
import { assertIteratorPrototypeChain, assertOrdinaryArrayIterator } from "./spread";
import { TExecutionContext } from "../execution-context/ExecutionContext";

// Only identity and the internal prototype chain are modeled. In particular
// the iterator's cursor and its source must be modeled before next can run.
function iteratorObject(prototype: Any) {
  return markUnsupportedBoundaryObject(opaqueReference(Object.assign(ESObject(undefined, "unmodeled"), {
    prototype, modeledPrototype: true, unknownProperties: "iterator API",
    unmodeledOwnPropertyInspection: "iterator descriptors"
  })));
}

let arrayIteratorPrototype: Any | undefined;
export function checkValuesReceiver(receiver: Any, context: TExecutionContext) {
  if (receiver !== getArrayPrototype()) assertOrdinaryArrayIterator(receiver, context);
  else assertIteratorPrototypeChain(context);
}

export function createValuesIterator(receiver: Any, context: TExecutionContext) {
  checkValuesReceiver(receiver, context);
  if (!arrayIteratorPrototype) {
    arrayIteratorPrototype = iteratorObject(iteratorObject(getObjectPrototype()));
  }
  return iteratorObject(arrayIteratorPrototype);
}
