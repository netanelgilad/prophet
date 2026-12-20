import { markUnsupportedBoundaryObject } from "../execution-context/analysis-failure";
import { opaqueReference, registerFixedOpaquePrefix, registerOpaquePrototype } from "../execution-context/opaque-reference";
import { getFunctionPrototype } from "../Function/prototype";
import { ESObject } from "../Object";
import { hasInstanceSymbol, registerInheritedSymbols } from "../Object/wellKnownSymbols";
import { WithProperties } from "../types";
import { createOpaqueHostFunction } from "./opaque";
import { isRequestExtension } from "./request-properties";
import { isResponseExtension } from "./response-properties";

// Node 24.21.0. The intermediate class, Stream and EventEmitter form a
// protected prefix before Object.prototype. Only verified extension keys
// miss all four levels. Unmodeled inherited accessors stay unknown.
function createHTTPMessage(name: "IncomingMessage" | "ServerResponse") {
  const incoming = name === "IncomingMessage";
  const parent = incoming ? "Readable" : "OutgoingMessage";
  const constructor = createOpaqueHostFunction("http." + name);
  const prototype = opaqueReference(markUnsupportedBoundaryObject(Object.assign(
    ESObject({ constructor }, "unmodeled"), {
      unknownProperties: `Node ${name} prototype API`,
      unmodeledPrototype: `Node ${name} ${parent} ancestry`,
      unmodeledOwnPropertyInspection: `Node ${name} prototype descriptors`,
      unmodeledPropertyWrites: ["constructor"]
    })));
  registerOpaquePrototype(prototype, ["constructor"], incoming ? isRequestExtension : isResponseExtension);
  // [IncomingMessage, Readable] or [ServerResponse, OutgoingMessage],
  // then Stream and EventEmitter, ending at the live Object.prototype.
  registerFixedOpaquePrefix(prototype, 4, [prototype.properties, prototype.unmodeledPropertyWrites]);
  Object.assign(constructor.properties, { prototype });
  constructor.unmodeledPropertyWrites.push("prototype");
  // The same hidden constructor levels inherit the ordinary @@hasInstance.
  const methods = (getFunctionPrototype() as WithProperties).wellKnownSymbols!;
  registerInheritedSymbols(constructor, new Map([[hasInstanceSymbol, methods.get(hasInstanceSymbol)!]]));
  return { constructor, prototype };
}

export function createIncomingMessage() {
  const { constructor: IncomingMessage, prototype } = createHTTPMessage("IncomingMessage");
  return { IncomingMessage, prototype };
}

export function createServerResponse() {
  const { constructor: ServerResponse, prototype } = createHTTPMessage("ServerResponse");
  return { ServerResponse, prototype };
}
