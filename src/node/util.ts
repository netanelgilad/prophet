import { createSymbolPrimitive } from "../execution-context/ESInitialGlobal";
import { createInherits } from "./util-inherits";
import { createOpaqueBuiltinModule, createOpaqueHostFunction } from "./opaque";
import { ESString } from "../string/String";
import { ESNumber } from "../types";

const custom = createSymbolPrimitive("nodejs.util.inspect.custom");

// Node 24.21.0 exposes inspect as an ordinary function. Older consumers
// feature-detect the legacy positional signature by reading its arity.
// Formatting, options, custom inspection and construction stay opaque.
export function createUtilModule() {
  const util = createOpaqueBuiltinModule("util");
  const inspect = createOpaqueHostFunction("util.inspect");
  Object.assign(inspect.properties, { name: ESString("inspect"), length: ESNumber(2), custom });
  inspect.unmodeledPropertyWrites = ["call", "length", "name", "custom"];
  util.properties.inspect = inspect;
  util.properties.inherits = createInherits();
  util.unmodeledPropertyWrites = ["inspect", "inherits"];
  return util;
}
