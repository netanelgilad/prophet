import { registerOpaqueStrings } from "../execution-context/opaque-reference";
import { ESNumber, WithProperties } from "../types";
import { createOpaqueBuiltinModule, createOpaqueHostFunction } from "./opaque";

// Public Node v24.21.0 exports in their native string enumeration order.
// No allocations or Node calls take place. Changing any of these bindings,
// including the INSPECT_MAX_BYTES accessor, stops the affected execution.
function lockExports(value: WithProperties) {
  const keys = Object.keys(value.properties);
  const inherited = [...(value.modeledInheritedProperties || []), "hasOwnProperty"];
  Object.assign(value, {
    modeledInheritedProperties: inherited,
    unmodeledPropertyWrites: keys.concat(inherited)
  });
  registerOpaqueStrings(value, value.properties);
}

export function createBufferModule() {
  const module = createOpaqueBuiltinModule("buffer");
  const Buffer = createOpaqueHostFunction("Buffer");
  Object.assign(Buffer.properties, { poolSize: ESNumber(65536) });
  for (const name of ["from", "copyBytesFrom", "of", "alloc", "allocUnsafe", "allocUnsafeSlow",
    "isBuffer", "compare", "isEncoding", "concat", "byteLength"]) {
    Object.assign(Buffer.properties, { [name]:createOpaqueHostFunction("Buffer." + name) });
  }
  lockExports(Buffer);
  const fn = (name: string) => createOpaqueHostFunction("buffer." + name);
  Object.assign(module.properties, {
    Buffer, SlowBuffer:fn("SlowBuffer"), transcode:fn("transcode"), isUtf8:fn("isUtf8"), isAscii:fn("isAscii"),
    kMaxLength:ESNumber(9007199254740991), kStringMaxLength:ESNumber(536870888),
    btoa:fn("btoa"), atob:fn("atob"), constants:createOpaqueBuiltinModule("buffer.constants"),
    INSPECT_MAX_BYTES:ESNumber(50), Blob:fn("Blob"), resolveObjectURL:fn("resolveObjectURL"), File:fn("File")
  });
  lockExports(module);
  return { module, Buffer };
}
