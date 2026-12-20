import { assertJoinedExpression } from "../array/joined-write";
import { TExecutionContext } from "../execution-context/ExecutionContext";
import { getObjectPrototype } from "../Object/prototype";
import { markUnsupportedBoundaryObject, UnsupportedAnalysisError } from "../execution-context/analysis-failure";
import { fixedOpaquePrefixDepth, opaqueReference, registerFixedOpaquePrefix, registerOpaquePrototype } from "../execution-context/opaque-reference";
import { getFunctionPrototype } from "../Function/prototype";
import { ESObject } from "../Object";
import { hasInstanceSymbol, registerInheritedSymbols } from "../Object/wellKnownSymbols";
import { Any, ESNull, WithProperties } from "../types";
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

// Node 24.21.0 initializes this.req by strict assignment. The four native
// levels above Object.prototype have no req descriptor. A changed prefix,
// setter or uncertain inherited write must stop before any listener runs.
export function checkResponseRequestWrite(prototype: WithProperties, context: TExecutionContext) {
  function stop(): never {
    throw new UnsupportedAnalysisError("ServerResponse.req initialization requires a writable inherited path");
  }
  // Embeddings can supply raw storage. Never invoke a host accessor while
  // checking a guest descriptor, including a getter on the writable flag.
  function data(record: unknown, name: string): unknown {
    if (!record || typeof record !== "object") return stop();
    const slot = Object.getOwnPropertyDescriptor(record, name);
    if (!slot) return name in (record as object) ? stop() : undefined;
    if (!slot.enumerable || !("value" in slot)) return stop();
    return slot.value;
  }
  const heap = context.value.heap;
  if (fixedOpaquePrefixDepth(prototype) !== 4 || heap && heap.has(prototype)) return stop();
  const tail = getObjectPrototype();
  const entry = heap && heap.get(tail);
  if (data(tail, "prototype") !== ESNull || data(tail, "propertyAccess") ||
      entry && data(entry, "functionPrototype") !== undefined) return stop();
  // Inspect only this field. No other prototype properties are copied,
  // and no supplied guard has to be evaluated to allow an own shadow.
  function flag(value: unknown) {
    if (data(value, "type") !== "boolean") return stop();
    const bit = data(value, "value");
    if (bit !== undefined && typeof bit !== "boolean") return stop();
    return bit;
  }
  const table = data(entry || tail, "properties");
  const inherited = data(table, "req");
  const backed = Object.prototype.hasOwnProperty.call(table, "req");
  if (backed) {
    // A conditional data value can hide an accessor on either arm. Check
    // expression edges before the shared bounded walker reads them.
    assertJoinedExpression(inherited as Any, undefined, stop, value => {
      const kind = data(value, "type");
      if (typeof kind !== "string" || !["undefined", "null", "boolean", "number", "string",
        "symbol", "object", "array", "function", "choice"].includes(kind)) return stop();
      const expr = data(value, "expression");
      if (expr === undefined && kind !== "choice") return;
      const operation = data(expr, "kind");
      if (kind === "choice" && operation !== "select") return stop();
      if (operation === "select") flag(data(expr, "condition"));
      for (const key of ["condition", "consequent", "alternate", "left", "right", "refinement",
        "operand", "index", "start", "end"]) data(expr, key);
    });
  }
  const presence = entry && data(entry, "presence");
  if (presence !== undefined) {
    const bit = data(presence, "req");
    if (Object.prototype.hasOwnProperty.call(presence, "req") && flag(bit) !== false && !backed) return stop();
  }
  const attributes = entry && data(entry, "attributes");
  if (attributes === undefined) return;
  if (!(attributes instanceof Map) || Object.getPrototypeOf(attributes) !== Map.prototype ||
      Reflect.ownKeys(attributes).length) return stop();
  let hasDescriptor: boolean;
  try { hasDescriptor = Map.prototype.has.call(attributes, "req"); }
  catch { return stop(); }
  if (!hasDescriptor) return;
  const descriptor = Map.prototype.get.call(attributes, "req");
  if (!backed || flag(data(descriptor, "writable")) !== true) return stop();
  flag(data(descriptor, "enumerable"));
  flag(data(descriptor, "configurable"));
}
