import { registerOpaqueDataChain, opaqueReference, registerOpaquePrototype } from "../execution-context/opaque-reference";
import { createHostFunction } from "../effects";
import { captureExecutionBoundary, UnsupportedAnalysisError, markUnsupportedBoundaryObject } from "../execution-context/analysis-failure";
import { ESObject, TESObject } from "../Object";

/**
 * Identity and object type only for a builtin known to have object exports.
 * The embedding shares this value between require aliases. No API, descriptor,
 * prototype or environment state is inferred from the empty property table;
 * shared VM guards stop any operation needing that missing knowledge.
 * Do not apply this to callable builtin exports or auto-register a catalog.
 */
export function createOpaqueBuiltinModule(name: string): TESObject {
  return opaqueReference(markUnsupportedBoundaryObject(Object.assign(ESObject(undefined, "unmodeled"), {
    unknownProperties: `Unimplemented Node ${name} API`,
    unmodeledOwnPropertyInspection: `Unimplemented Node ${name} descriptors`
  })));
}

/** A runtime-known ordinary callable export, not a modeled implementation.
 * Its identity and inherited Function.prototype.call are available. Invocation
 * enters the shared host-call trace and then stops; it neither calls Node nor
 * invents a return, guest exception, or resource transition. Metadata and
 * construction are separate unknowns, not evidence of nonconstructibility. */
export function createOpaqueHostFunction(operation: string) {
  return opaqueReference(markUnsupportedBoundaryObject(Object.assign(createHostFunction(operation, (_call, context) =>
    captureExecutionBoundary(context, () => {
      throw new UnsupportedAnalysisError(`Unimplemented host operation '${operation}'`);
    })), {
    nonConstructible: false,
    unmodeledConstruct: `Unimplemented host construction '${operation}'`,
    unknownProperties: `Unimplemented host function metadata '${operation}'`,
    modeledInheritedProperties: ["call"],
    unmodeledPropertyWrites: ["call"],
    unmodeledOwnPropertyInspection: `Unimplemented host function descriptors '${operation}'`
  })));
}

// Only the original constructor/prototype pair is a trusted native parent.
// Neither metadata nor a copy of the public properties confers this identity.
const parents = new WeakMap<object, TESObject>();
export function opaqueParentPrototype(ctor: object): TESObject | undefined {
  return parents.get(ctor);
}

/** The stream module exports its own Stream constructor. Keep this cycle
 * visible to aliases and graph consumers without granting constructor behavior. */
export function createStreamModule() {
  const stream = createOpaqueHostFunction("stream.Stream");
  // Transform's prototype can be captured before any stream is created.
  // Its Duplex ancestry, descriptors and instance methods remain unknown.
  const transform = createOpaqueHostFunction("stream.Transform");
  const prototype = opaqueReference(markUnsupportedBoundaryObject(Object.assign(
    ESObject({ constructor: transform }, "unmodeled"), {
      unknownProperties: "stream.Transform prototype API",
      unmodeledOwnPropertyInspection: "stream.Transform prototype descriptors",
      unmodeledPropertyWrites: ["constructor"]
    })));
  // On Node 24.21.0 _transform is writable. _flush and collect are
  // absent throughout the chain. No such assumption for stream state.
  registerOpaquePrototype(prototype, ["_transform", "_flush", "collect"]);
  Object.assign(transform.properties, { prototype });
  transform.unmodeledPropertyWrites.push("prototype");
  const base = opaqueReference(markUnsupportedBoundaryObject(Object.assign(
    ESObject({ constructor: stream }, "unmodeled"), {
      unknownProperties: "stream.Stream prototype API",
      unmodeledOwnPropertyInspection: "stream.Stream prototype descriptors",
      unmodeledPropertyWrites: ["constructor"]
    })));
  // Node 24.21.0 Stream.prototype and EventEmitter.prototype, excluding
  // Object.prototype. All own string descriptors at both levels are writable data.
  registerOpaqueDataChain(base, [
    "_events", "_eventsCount", "_maxListeners", "addListener", "constructor", "emit", "eventNames",
    "getMaxListeners", "listenerCount", "listeners", "off", "on", "once", "pipe", "prependListener",
    "prependOnceListener", "rawListeners", "removeAllListeners", "removeListener", "setMaxListeners"
  ]);
  parents.set(stream, base);
  Object.assign(stream.properties, { Stream: stream, Transform: transform, prototype: base });
  stream.unmodeledPropertyWrites.push("Stream", "Transform", "prototype");
  return stream;
}
