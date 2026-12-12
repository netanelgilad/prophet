import { registerOrdinaryNames } from "../Object/ordinary-names";
import { getRegExpExec } from "./exec";
import { markUnsupportedBoundaryObject } from "../execution-context/analysis-failure";
import { ESObject, TESObject } from "../Object";
import { getObjectPrototype } from "../Object/prototype";
import { Any, ESNumber, Undefined } from "../types";
import { getRegExpTest } from "./intrinsic";
import { ESBuiltinFunction } from "../Function/Function";
import { matchSymbol, toPrimitiveSymbol } from "../Object/wellKnownSymbols";
import { UnsupportedAnalysisError } from "../execution-context/analysis-failure";

export type TESRegExp = TESObject & {
  // ECMAScript internal source/flags, separate from guest properties. No native
  // RegExp or matcher is retained. The bounded Boolean matcher is invoked on demand.
  readonly regexpData: { readonly originalSource: string; readonly originalFlags: string };
};

// Reserve the built-in string names, including the legacy compile method
// and Object.prototype members whose ordinary behavior is not fully modeled.
const reserved = new Set(["lastIndex", "constructor", "exec", "test", "compile", "dotAll", "flags",
  "global", "hasIndices", "ignoreCase", "multiline", "source", "sticky", "unicode", "unicodeSets",
  "valueOf", "toString", "toLocaleString", "hasOwnProperty", "propertyIsEnumerable", "isPrototypeOf",
  "__proto__", "__defineGetter__", "__defineSetter__", "__lookupGetter__", "__lookupSetter__"]);
export function ordinaryRegExpName(key: string) { return !reserved.has(key); }

let prototype: TESObject | undefined;
export function getRegExpPrototype(): TESObject {
  if (prototype) return prototype;
  prototype = markUnsupportedBoundaryObject(Object.assign(ESObject({ test: getRegExpTest(), exec: getRegExpExec() }, "unmodeled"), {
    prototype: getObjectPrototype(), modeledPrototype: true,
    unknownProperties: "RegExp prototype API",
    knownAbsentOwnSymbols: [toPrimitiveSymbol],
    wellKnownSymbols: new Map([[matchSymbol, markUnsupportedBoundaryObject(Object.assign(ESBuiltinFunction(function*() {
      throw new UnsupportedAnalysisError("RegExp Symbol.match execution is not yet supported");
    }), { unknownProperties: "RegExp Symbol.match API", modeledInheritedProperties: ["call"] }))]]),
    unmodeledPropertyWrites: ["exec", "test"],
    unmodeledOwnPropertyInspection: "RegExp prototype descriptors"
  }));
  registerOrdinaryNames(prototype, ordinaryRegExpName, false);
  return prototype;
}

// The shared parser has admitted the complete literal before evaluation begins.
// Every evaluation allocates a new identity, including repeated calls at one AST
// site. lastIndex is writable without coercion and uses the persistent heap.
// Its nonenumerable/nonconfigurable descriptor is not represented by the ordinary
// enumerable-data model, so descriptor inspection and enumeration stay guarded.
const instances = new WeakSet<object>();
export function isRegExp(value: Any): value is TESRegExp { return instances.has(value); }
export function hasIntrinsicRegExpPrototype(value: TESRegExp): boolean {
  return value.prototype === getRegExpPrototype();
}

export function allocateRegExp(prototype: Any): TESObject {
  const value = markUnsupportedBoundaryObject(Object.assign(ESObject({ lastIndex: Undefined }, "unmodeled"), {
    prototype, modeledPrototype: true,
    knownAbsentOwnSymbols: [matchSymbol, toPrimitiveSymbol],
    unknownProperties: "RegExp instance API",
    modeledInheritedProperties: ["exec", "test", "constructor"],
    unmodeledPropertyWrites: ["exec", "test"],
    unmodeledOwnPropertyInspection: "RegExp instance descriptors"
  }));
  return value;
}

export function initializeRegExp(value: TESObject, pattern: string, flags: string): TESRegExp {
  const initialized = Object.assign(value, { regexpData: Object.freeze({ originalSource: pattern, originalFlags: flags }) });
  initialized.properties.lastIndex = ESNumber(0);
  instances.add(initialized);
  if (hasIntrinsicRegExpPrototype(initialized)) registerOrdinaryNames(initialized, ordinaryRegExpName, true);
  return initialized;
}

export function createRegExpLiteral(pattern: string, flags: string): TESRegExp {
  return initializeRegExp(allocateRegExp(getRegExpPrototype()), pattern, flags);
}
