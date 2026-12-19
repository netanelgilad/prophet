import { ESBoolean } from "../boolean/ESBoolean";
import { classifiedMethod } from "../conversion/classifiedNumber";
import { ordinaryNumberHint, toNumber } from "../conversion/toNumber";
import { createError } from "../error/Error";
import { bindNormal } from "../evaluate";
import { ExecutionBudgetError, markUnsupportedBoundaryObject, UnsupportedAnalysisError } from "../execution-context/analysis-failure";
import { BranchResult, evaluateBranches } from "../execution-context/branches";
import { TExecutionContext } from "../execution-context/ExecutionContext";
import { ESBuiltinFunction } from "../Function/Function";
import { checkCreationChain } from "../Object/prototype";
import { ordinaryPrototype } from "../Object/setPrototypeOf";
import { symbolDescription } from "../Object/symbol-value";
import { readSymbolProtocol } from "../Object/symbol-protocol";
import { toPrimitiveSymbol } from "../Object/wellKnownSymbols";
import { ESString } from "../string/String";
import { choiceOf, isFiniteNumber, negate, notNaN, strictEquality } from "../symbolic";
import { Any, ESNumber, isESBoolean, isESNull, isESNumber, isESString, isUndefined, ThrownValue, Undefined } from "../types";

// Global numeric predicates share ToNumber and its reentrant hook budget.
// A non-NaN fact alone cannot exclude the two infinities.
let active = 0;
export function createGlobalNumberPredicate(name: "isNaN" | "isFinite") {
  function unsupported(detail: string): never {
    throw new UnsupportedAnalysisError(name + " " + detail);
  }
  const finite = name === "isFinite";
  const method = ESBuiltinFunction(function*(_self, args, context) {
    if (active >= 16) throw new ExecutionBudgetError(name + " exceeds 16 nested conversions");
    active++;
    try {
      let remaining = 256;
      function inspect(value: Any, branch: TExecutionContext, depth: number): BranchResult {
        if (--remaining < 0 || depth > 16) throw new ExecutionBudgetError(name + " exceeds finite choice budget");
        // Both results of ToNumber(Boolean) are finite.
        if (isESBoolean(value) || isESNull(value)) return [ESBoolean(finite), branch];
        if (isESNumber(value) && (finite ? isFiniteNumber : notNaN)(value, branch.value.knowledge)) {
          return [ESBoolean(finite), branch];
        }
        const choice = choiceOf(value);
        if (choice) return evaluateBranches(choice.condition, branch,
          yes => inspect(choice.consequent, yes, depth + 1),
          no => inspect(choice.alternate, no, depth + 1));
        if (symbolDescription(value) !== undefined) {
          return [ThrownValue(createError("TypeError", ESString("Cannot convert a Symbol value to a number"))), branch];
        }
        if (isESNumber(value) || isESString(value) || isUndefined(value)) {
          return bindNormal(toNumber(value, branch), (number, ready) => {
            const facts = ready.value.knowledge;
            const valid = strictEquality(number, number, facts);
            if (!finite) return [negate(valid, facts), ready];
            return evaluateBranches(valid, ready, known =>
              evaluateBranches(strictEquality(number, ESNumber(Infinity), known.value.knowledge), known,
                yes => [ESBoolean(false), yes],
                no => [negate(strictEquality(number, ESNumber(-Infinity), no.value.knowledge), no.value.knowledge), no]),
              invalid => [ESBoolean(false), invalid]);
          });
        }
        if (!ordinaryPrototype(value)) return unsupported("requires a modeled numeric conversion");
        checkCreationChain(value, branch, false, name);
        return bindNormal(readSymbolProtocol(value, toPrimitiveSymbol, branch, name), (hook, ready) => {
          if (!isUndefined(hook) && !isESNull(hook)) return unsupported("custom primitive conversion");
          return ordinaryNumberHint(value, ready, (primitive, after) => inspect(primitive, after, depth),
            0, classifiedMethod(name, unsupported));
        });
      }
      return inspect(args[0] || Undefined, context, 0);
    } finally {
      active--;
    }
  });
  Object.assign(method.properties, { name: ESString(name), length: ESNumber(1) });
  return markUnsupportedBoundaryObject(Object.assign(method, {
    unknownProperties: name + " metadata",
    modeledInheritedProperties: ["call", "apply", "prototype"],
    unmodeledPropertyWrites: ["name", "length", "call", "apply", "prototype"],
    unmodeledPropertyReads: ["caller", "arguments"],
    unmodeledOwnPropertyInspection: name + " descriptors"
  }));
}
