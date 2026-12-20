import { markUnsupportedBoundaryObject } from "../execution-context/analysis-failure";
import { opaqueReference, registerOpaquePrototype } from "../execution-context/opaque-reference";
import { getFunctionPrototype } from "../Function/prototype";
import { ESObject } from "../Object";
import { hasInstanceSymbol, registerInheritedSymbols } from "../Object/wellKnownSymbols";
import { WithProperties } from "../types";
import { createOpaqueHostFunction } from "./opaque";
import { isRequestExtension } from "./request-properties";

// Node 24.21.0. The intermediate Readable, Stream and EventEmitter links
// are not modeled. Only the verified extension keys miss all four protected
// levels. In particular, inherited request and stream accessors are unknown.
export function createIncomingMessage() {
  const IncomingMessage = createOpaqueHostFunction("http.IncomingMessage");
  const prototype = opaqueReference(markUnsupportedBoundaryObject(Object.assign(
    ESObject({ constructor: IncomingMessage }, "unmodeled"), {
      unknownProperties: "Node IncomingMessage prototype API",
      unmodeledPrototype: "Node IncomingMessage Readable ancestry",
      unmodeledOwnPropertyInspection: "Node IncomingMessage prototype descriptors",
      unmodeledPropertyWrites: ["constructor"]
    })));
  registerOpaquePrototype(prototype, ["constructor"], isRequestExtension);
  Object.assign(IncomingMessage.properties, { prototype });
  IncomingMessage.unmodeledPropertyWrites.push("prototype");
  // The same hidden constructor levels inherit the ordinary @@hasInstance.
  const methods = (getFunctionPrototype() as WithProperties).wellKnownSymbols!;
  registerInheritedSymbols(IncomingMessage, new Map([[hasInstanceSymbol, methods.get(hasInstanceSymbol)!]]));
  return { IncomingMessage, prototype };
}
