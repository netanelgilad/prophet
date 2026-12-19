import { unsupportedPropertyError, UnsupportedAnalysisError, ExecutionBudgetError } from "../execution-context/analysis-failure";
import { Any, isESNull, Undefined, WithProperties } from "../types";
import { withValue } from "../conversion/toString";
import { BranchResult } from "../execution-context/branches";
import { TExecutionContext } from "../execution-context/ExecutionContext";
import { withInternalPrototype } from "./prototype";

// Identity keys cannot collide with ordinary strings such as "@@hasInstance".
// These internal slots do not claim an implemented public Symbol constructor.
export const toPrimitiveSymbol = Object.freeze({ name: "Symbol.toPrimitive" });
export const replaceSymbol = Object.freeze({ name: "Symbol.replace" });
export const matchSymbol = Object.freeze({ name: "Symbol.match" });
export const hasInstanceSymbol = Object.freeze({ name: "Symbol.hasInstance" });

// Some immutable host chains have a known inherited method while other
// prototype members remain unavailable. Keep it out of the own slot table.
const inherited = new WeakMap<object, ReadonlyMap<object, Any>>();
export function registerInheritedSymbols(target: object, methods: ReadonlyMap<object, Any>) {
  inherited.set(target, new Map(methods));
}

export function readWellKnownSymbol(
  value: Any, key: { name: string }, context: TExecutionContext, seen: Any[] = []
): BranchResult {
  return withValue(value, context, (object, branch) => {
    if (seen.length >= 256) throw new ExecutionBudgetError("Symbol lookup exceeds 256 prototype objects");
    if (seen.includes(object)) throw new UnsupportedAnalysisError("Cyclic symbol lookup prototypes are not yet supported");
    const slots = (object as WithProperties).wellKnownSymbols;
    if (slots && slots.has(key)) return [slots.get(key)!, branch];
    const methods = inherited.get(object);
    if (methods && methods.has(key)) return [methods.get(key)!, branch];
    const partial = (object as WithProperties).unknownProperties;
    const absentOwn = (object as WithProperties).knownAbsentOwnSymbols;
    if (partial && !(absentOwn && absentOwn.includes(key))) {
      throw unsupportedPropertyError(object, `Unmodeled host ${key.name} read: ${partial}`);
    }
    return withInternalPrototype(object, branch, (prototype, after) => isESNull(prototype)
      ? [Undefined, after] : readWellKnownSymbol(prototype, key, after, seen.concat([object])));
  });
}
