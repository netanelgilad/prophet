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
let shared: ReturnType<typeof iteratorObject> | undefined;
let asyncShared: ReturnType<typeof iteratorObject> | undefined;

// Generator prototypes share the same sync iterator ancestor as arrays,
// strings and collections. Async generators use a separate intrinsic.
export function getIteratorPrototype(async: boolean) {
  if (async) {
    if (!asyncShared) asyncShared = iteratorObject(getObjectPrototype());
    return asyncShared;
  }
  if (!shared) shared = iteratorObject(getObjectPrototype());
  return shared;
}

export function createIterator(kind: IteratorKind) {
  let prototype = prototypes.get(kind);
  if (!prototype) {
    prototype = iteratorObject(getIteratorPrototype(false));
    prototypes.set(kind, prototype);
  }
  return iteratorObject(prototype);
}
