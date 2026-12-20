import { ESObject } from "./Object";
import { getObjectPrototype } from "./Object/prototype";
import { opaqueReference } from "./execution-context/opaque-reference";
import { markUnsupportedBoundaryObject } from "./execution-context/analysis-failure";
import { Any } from "./types";

// Only identity and the internal prototype chain are modeled. In particular
// the iterator's cursor and its source must be modeled before next can run.
function iteratorObject(prototype: Any) {
  return markUnsupportedBoundaryObject(opaqueReference(Object.assign(ESObject(undefined, "unmodeled"), {
    prototype, modeledPrototype: true, unknownProperties: "iterator API",
    unmodeledOwnPropertyInspection: "iterator descriptors"
  })));
}

type IteratorKind = "String" | "Array" | "Map" | "Set";
const prototypes = new Map<IteratorKind, Any>();
let shared: Any | undefined;

export function createIterator(kind: IteratorKind) {
  if (!shared) shared = iteratorObject(getObjectPrototype());
  let prototype = prototypes.get(kind);
  if (!prototype) {
    prototype = iteratorObject(shared);
    prototypes.set(kind, prototype);
  }
  return iteratorObject(prototype);
}
