import { markUnsupportedBoundaryObject, UnsupportedAnalysisError } from "./analysis-failure";
import { createBigIntConstructor } from "../number/BigInt";
import { installBooleanValueOf } from "../boolean/valueOf";
import { createCollectionConstructor } from "../collection/intrinsics";
import { FunctionConstructor, ESBuiltinFunction } from "../Function/Function";
import { Math } from "../math/Math";
import { evalFn } from "../eval/eval";
import { StringConstructor } from "../string/String";
import { NumberConstructor } from "../number/Number";
import { ESBooleanConstructor } from "../boolean/ESBoolean";
import { ObjectConstructor } from "../Object/ObjectConstructor";
import { ESNumber, Undefined } from "../types";
import { parseIntGlobal } from "../number/parse-int";
import { decodeURIComponentGlobal, decodeURIGlobal } from "../string/decode-uri";
import { getErrorConstructor } from "../error/Error";
import { getObjectPrototype } from "../Object/prototype";
import { getFunctionPrototype } from "../Function/prototype";
import { ESObject } from "../Object";
import { getArrayConstructor } from "../array/prototype";
import { createUint8ArrayConstructor } from "../array/uint8-array";
import { getRegExpConstructor } from "../regexp/constructor";

ObjectConstructor.properties.prototype = getObjectPrototype();
Object.assign(ObjectConstructor.properties.prototype.properties, { constructor: ObjectConstructor });
Object.assign(FunctionConstructor.properties, { prototype: getFunctionPrototype() });
Object.assign(FunctionConstructor.properties.prototype.properties, { constructor: FunctionConstructor });
Object.assign(ObjectConstructor, { unmodeledPropertyWrites: ["prototype"] });
Object.assign(FunctionConstructor, { unmodeledPropertyWrites: ["prototype"] });
Object.assign(NumberConstructor, { unmodeledPropertyWrites: ["prototype", "name", "length"] });
Object.assign(ESBooleanConstructor, { unmodeledPropertyWrites: ["prototype"] });
installBooleanValueOf();

// Availability is known even though symbol creation/properties are not yet
// implemented. Valid Symbol use must stop analysis, not fabricate an ordinary
// missing-global ReferenceError that application code could catch as a result.
const unavailableSymbol = Object.assign(ESBuiltinFunction(function*() {
  throw new UnsupportedAnalysisError("Symbol creation is not yet supported");
}), { unknownProperties: "Symbol API", unmodeledOwnPropertyInspection: "Symbol descriptors" });

markUnsupportedBoundaryObject(unavailableSymbol);

export const ESInitialGlobal = ESObject({
  undefined: Undefined,
  NaN: ESNumber(NaN),
  parseInt: parseIntGlobal,
  decodeURI: decodeURIGlobal,
  decodeURIComponent: decodeURIComponentGlobal,
  Infinity: ESNumber(Infinity),
  Math,
  Function: FunctionConstructor,
  eval: evalFn,
  String: StringConstructor,
  Number: NumberConstructor,
  BigInt: createBigIntConstructor(),
  Boolean: ESBooleanConstructor,
  Object: ObjectConstructor,
  Array: getArrayConstructor(),
  Map: createCollectionConstructor("Map"),
  Set: createCollectionConstructor("Set"),
  WeakMap: createCollectionConstructor("WeakMap"),
  WeakSet: createCollectionConstructor("WeakSet"),
  WeakRef: createCollectionConstructor("WeakRef"),
  Symbol: unavailableSymbol,
  Uint8Array: createUint8ArrayConstructor(),
  RegExp: getRegExpConstructor(),
  Error: getErrorConstructor("Error"),
  EvalError: getErrorConstructor("EvalError"),
  RangeError: getErrorConstructor("RangeError"),
  ReferenceError: getErrorConstructor("ReferenceError"),
  SyntaxError: getErrorConstructor("SyntaxError"),
  TypeError: getErrorConstructor("TypeError"),
  URIError: getErrorConstructor("URIError")
}, "unmodeled");
