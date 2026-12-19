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
import { choiceOf, negate, notNaN, strictEquality } from "../symbolic";
import { Any, ESNumber, isESBoolean, isESNull, isESNumber, isESString, isUndefined, ThrownValue, Undefined } from "../types";

function unsupported(detail: string): never {
  throw new UnsupportedAnalysisError("isNaN " + detail);
}

// https://tc39.es/ecma262/multipage/global-object.html#sec-isnan-number
// The global predicate applies ToNumber before testing for NaN. An ordinary
// conversion hook can call the same intrinsic again, even through an alias.
let active = 0;
export function createGlobalIsNaN() {
  const method = ESBuiltinFunction(function*(_self, args, context) {
    if (active >= 16) throw new ExecutionBudgetError("isNaN exceeds 16 nested conversions");
    active++;
    try {
      let remaining = 256;
      function inspect(value: Any, branch: TExecutionContext, depth: number): BranchResult {
        if (--remaining < 0 || depth > 16) throw new ExecutionBudgetError("isNaN exceeds finite choice budget");
        // Both results of ToNumber(Boolean) are known non-NaNs.
        if (isESBoolean(value) || isESNull(value) ||
            isESNumber(value) && notNaN(value, branch.value.knowledge)) return [ESBoolean(false), branch];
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
            return [negate(strictEquality(number, number, facts), facts), ready];
          });
        }
        if (!ordinaryPrototype(value)) return unsupported("requires a modeled numeric conversion");
        checkCreationChain(value, branch, false, "isNaN");
        return bindNormal(readSymbolProtocol(value, toPrimitiveSymbol, branch, "isNaN"), (hook, ready) => {
          if (!isUndefined(hook) && !isESNull(hook)) return unsupported("custom primitive conversion");
          return ordinaryNumberHint(value, ready, (primitive, after) => inspect(primitive, after, depth),
            0, classifiedMethod("isNaN", unsupported));
        });
      }
      return inspect(args[0] || Undefined, context, 0);
    } finally {
      active--;
    }
  });
  Object.assign(method.properties, { name: ESString("isNaN"), length: ESNumber(1) });
  return markUnsupportedBoundaryObject(Object.assign(method, {
    unknownProperties: "isNaN metadata",
    modeledInheritedProperties: ["call", "apply", "prototype"],
    unmodeledPropertyWrites: ["name", "length", "call", "apply", "prototype"],
    unmodeledPropertyReads: ["caller", "arguments"],
    unmodeledOwnPropertyInspection: "isNaN descriptors"
  }));
}
