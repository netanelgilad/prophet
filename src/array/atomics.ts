import { markUnsupportedBoundaryObject } from "../execution-context/analysis-failure";
import { opaqueReference } from "../execution-context/opaque-reference";
import { ESObject } from "../Object";

// The realm exposes a non-callable namespace. Looking up a method must stop
// before evaluating its arguments until shared memory and its effects exist.
export function createAtomics() {
  return opaqueReference(markUnsupportedBoundaryObject(Object.assign(ESObject(undefined, "unmodeled"), {
    modeledPrototype: true,
    unknownProperties: "Atomics API",
    unmodeledOwnPropertyInspection: "Atomics descriptors"
  })));
}
