import { createPropertyIsEnumerable } from "../Object/propertyIsEnumerable";
import { createReflect, prototypeReader } from "../Object/getPrototypeOf";
import { createSymbolRealm } from "../Object/symbol-probes";
import { createDateConstructor } from "../date/Date";
import { createJSONNamespace } from "../json/namespace";
import { createBigIntConstructor } from "../number/BigInt";
import { installBooleanValueOf } from "../boolean/valueOf";
import { createCollectionConstructor } from "../collection/intrinsics";
import { FunctionConstructor } from "../Function/Function";
import { Math } from "../math/Math";
import { evalFn } from "../eval/eval";
import { StringConstructor } from "../string/String";
import { NumberConstructor } from "../number/Number";
import { ESBooleanConstructor } from "../boolean/ESBoolean";
import { ObjectConstructor } from "../Object/ObjectConstructor";
import { ESNumber, Undefined } from "../types";
import { boundedStringBuiltin } from "../conversion/bounded-string";
import { parseIntGlobal } from "../number/parse-int";
import { encodeURIComponentGlobal, encodeURIGlobal } from "../string/encode-uri";
import { createGlobalNumberPredicate } from "../number/global-isnan";
import { decodeURIComponentGlobal, decodeURIGlobal } from "../string/decode-uri";
import { getErrorConstructor } from "../error/Error";
import { createAggregateErrorConstructor } from "../error/AggregateError";
import { getObjectPrototype } from "../Object/prototype";
import { getFunctionPrototype } from "../Function/prototype";
import { ESObject } from "../Object";
import { getArrayConstructor } from "../array/prototype";
import { createAtomics } from "../array/atomics";
import { createGuardedConstructor } from "../Function/guarded-constructor";
import { createTypedArrayConstructors } from "../array/uint8-array";
import { getRegExpConstructor } from "../regexp/constructor";

ObjectConstructor.properties.prototype = getObjectPrototype();
Object.assign(ObjectConstructor.properties.prototype.properties, { constructor: ObjectConstructor, propertyIsEnumerable: createPropertyIsEnumerable() });
Object.assign(ObjectConstructor.properties, { getPrototypeOf: prototypeReader(true) });
Object.assign(ObjectConstructor.properties.prototype.properties, { constructor: ObjectConstructor });
Object.assign(FunctionConstructor.properties, { prototype: getFunctionPrototype() });
Object.assign(FunctionConstructor.properties.prototype.properties, { constructor: FunctionConstructor });
Object.assign(ObjectConstructor, { unmodeledPropertyWrites: ["prototype"] });
Object.assign(FunctionConstructor, { unmodeledPropertyWrites: ["prototype"] });
Object.assign(NumberConstructor, { unmodeledPropertyWrites: ["prototype", "name", "length"] });
Object.assign(ESBooleanConstructor, { unmodeledPropertyWrites: ["prototype"] });
installBooleanValueOf();

// Only bounded primitive text reaches the native decimal prefix parser.
// These two writable properties initially reference the same built-in.
const parseFloatGlobal = boundedStringBuiltin("parseFloat", text => ESNumber(Number.parseFloat(text)));
Object.assign(NumberConstructor.properties, { parseFloat: parseFloatGlobal });

const symbols = createSymbolRealm();
export const createSymbolPrimitive = symbols.make;

export const ESInitialGlobal = ESObject({
  undefined: Undefined,
  NaN: ESNumber(NaN),
  parseInt: parseIntGlobal,
  parseFloat: parseFloatGlobal,
  isNaN: createGlobalNumberPredicate("isNaN"),
  isFinite: createGlobalNumberPredicate("isFinite"),
  decodeURI: decodeURIGlobal,
  decodeURIComponent: decodeURIComponentGlobal,
  encodeURI: encodeURIGlobal,
  encodeURIComponent: encodeURIComponentGlobal,
  Infinity: ESNumber(Infinity),
  Math,
  Function: FunctionConstructor,
  eval: evalFn,
  String: StringConstructor,
  Number: NumberConstructor,
  Date: createDateConstructor(),
  JSON: createJSONNamespace(),
  BigInt: createBigIntConstructor(),
  Boolean: ESBooleanConstructor,
  Object: ObjectConstructor,
  Reflect: createReflect(),
  Array: getArrayConstructor(),
  Map: createCollectionConstructor("Map"),
  Set: createCollectionConstructor("Set"),
  WeakMap: createCollectionConstructor("WeakMap"),
  WeakSet: createCollectionConstructor("WeakSet"),
  WeakRef: createCollectionConstructor("WeakRef"),
  Symbol: symbols.ctor,
  ArrayBuffer: createGuardedConstructor("ArrayBuffer"),
  DataView: createGuardedConstructor("DataView"),
  SharedArrayBuffer: createGuardedConstructor("SharedArrayBuffer"),
  Promise: createGuardedConstructor("Promise"),
  Proxy: createGuardedConstructor("Proxy"),
  FinalizationRegistry: createGuardedConstructor("FinalizationRegistry"),
  Atomics: createAtomics(),
  ...createTypedArrayConstructors(),
  RegExp: getRegExpConstructor(),
  Error: getErrorConstructor("Error"),
  AggregateError: createAggregateErrorConstructor(),
  EvalError: getErrorConstructor("EvalError"),
  RangeError: getErrorConstructor("RangeError"),
  ReferenceError: getErrorConstructor("ReferenceError"),
  SyntaxError: getErrorConstructor("SyntaxError"),
  TypeError: getErrorConstructor("TypeError"),
  URIError: getErrorConstructor("URIError")
}, "unmodeled");
