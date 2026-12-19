import { classifiedNumber } from "../conversion/classifiedNumber";
import { withValue } from "../conversion/toString";
import { bindNormal } from "../evaluate";
import { ExecutionBudgetError, markUnsupportedBoundaryObject, UnsupportedAnalysisError } from "../execution-context/analysis-failure";
import { ESBuiltinFunction } from "../Function/Function";
import { ESString } from "../string/String";
import { ESNumber, isESNumber, TESNumber, Undefined } from "../types";

function unsupported(detail: string): never {
  throw new UnsupportedAnalysisError("Math.pow " + detail);
}

function power(base: TESNumber, exponent: TESNumber): TESNumber {
  if (typeof base.value === "number" && typeof exponent.value === "number") {
    return ESNumber(Math.pow(base.value, exponent.value));
  }
  // Either sign of zero gives one, even for NaN. Exponent one preserves
  // the base including its zero sign. Base one alone cannot prove a result:
  // NaN and infinite exponents both produce NaN.
  if (exponent.value === 0) return ESNumber(1);
  if (exponent.value === 1) return base;
  if (Object.is(exponent.value, NaN)) return ESNumber(NaN);
  return { ...ESNumber(), expression: { kind: "binary", operator: "Math.pow", left: base, right: exponent } };
}

// ECMA-262 Math.pow: both conversions are observable, even when the result
// could otherwise be known from one operand. Only an abrupt base skips the
// exponent conversion. Bound reentry through guest conversion methods.
let activeCalls = 0;
export function powMethod() {
  const fn = markUnsupportedBoundaryObject(ESBuiltinFunction(function*(_self, args, context) {
    if (activeCalls >= 16) throw new ExecutionBudgetError("Math.pow exceeds 16 nested calls");
    activeCalls++;
    try {
      let remaining = 16;
      const checkBudget = () => {
        if (!remaining) throw new ExecutionBudgetError("Math.pow exceeds 16 operand pairs");
      };
      return bindNormal(classifiedNumber(args[0] || Undefined, context, "Math.pow", unsupported), (base, afterBase) =>
        bindNormal(classifiedNumber(args[1] || Undefined, afterBase, "Math.pow", unsupported), (exponent, afterExponent) =>
          withValue(base, afterExponent, (x, branch) => {
            // Avoid opening another exponent tree once expansion is exhausted.
            checkBudget();
            return withValue(exponent, branch, (y, ready) => {
              checkBudget();
              remaining--;
              if (!isESNumber(x) || !isESNumber(y)) return unsupported("unclassified numeric operand");
              return [power(x, y), ready];
            });
          })));
    } finally {
      activeCalls--;
    }
  }));
  Object.assign(fn.properties, { name: ESString("pow"), length: ESNumber(2) });
  return Object.assign(fn, { unknownProperties: "Math.pow metadata",
    modeledInheritedProperties: ["call", "apply", "bind", "constructor", "prototype"],
    unmodeledOwnPropertyInspection: "Math.pow descriptors",
    unmodeledPropertyWrites: ["name", "length", "caller", "arguments"],
    unmodeledPropertyReads: ["caller", "arguments"] });
}
