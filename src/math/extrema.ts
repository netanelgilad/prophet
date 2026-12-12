import { classifiedNumber } from "../conversion/classifiedNumber";
import { withValue } from "../conversion/toString";
import { bindNormal } from "../evaluate";
import { ExecutionBudgetError, markUnsupportedBoundaryObject, UnsupportedAnalysisError } from "../execution-context/analysis-failure";
import { BranchResult } from "../execution-context/branches";
import { ESBuiltinFunction } from "../Function/Function";
import { ESString } from "../string/String";
import { compareNumbers, isFiniteNumber, Knowledge, notNaN, OrderFact } from "../symbolic";
import { ESNumber, TESNumber } from "../types";

type Operation = "min" | "max";

function combine(name: Operation, a: TESNumber, b: TESNumber, knowledge: Knowledge = []): TESNumber {
  if (a === b) return a;
  if (typeof a.value === "number" && typeof b.value === "number") {
    return ESNumber(Math[name](a.value, b.value));
  }
  if (Object.is(a.value, NaN) || Object.is(b.value, NaN)) return ESNumber(NaN);
  const result = ESNumber();
  result.expression = { kind: "binary", operator: "Math." + name, left: a, right: b };
  if (!notNaN(a, knowledge) || !notNaN(b, knowledge)) return result;

  const identity = name === "min" ? Infinity : -Infinity;
  if (a.value === identity || b.value === -identity) return b;
  if (b.value === identity || a.value === -identity) return a;

  // Only strict order selects an identity unconditionally: +0 and -0 tie
  // under numeric comparisons but have different extrema.
  const order = name === "min" ? "<" : ">";
  if (compareNumbers(a, b, order, knowledge).value) return a;
  if (compareNumbers(b, a, order, knowledge).value) return b;
  result.knowledge = [
    { kind: isFiniteNumber(a, knowledge) && isFiniteNumber(b, knowledge) ? "finite" : "notNaN", subject: result },
    ...[a, b].map<OrderFact>(operand => ({
      kind: "order", strict: false,
      left: name === "min" ? result : operand, right: name === "min" ? operand : result
    }))
  ];
  return result;
}

export function extremaMethod(name: Operation) {
  const operation = "Math." + name;
  const fn = markUnsupportedBoundaryObject(ESBuiltinFunction(function*(_self, args, context) {
    let result: BranchResult = [ESNumber(name === "min" ? Infinity : -Infinity), context];
    let remaining = 128;
    // The reduction is pure. Keep sequencing ToNumber even after NaN or an
    // absorbing infinity; only abrupt completions skip later conversions.
    for (let i = 0; i < args.length; i++) {
      result = bindNormal(result, (prior, branch) =>
        bindNormal(classifiedNumber(args[i], branch, operation, detail => {
          throw new UnsupportedAnalysisError(operation + " " + detail);
        }), (value, after) => {
          if (i === 0) return [value, after];
          // Charge each expanded pair against one call-wide budget, including
          // finite choices whose leaves happen to be concrete.
          const symbolic = (prior as TESNumber).value === undefined || (value as TESNumber).value === undefined;
          return withValue(prior, after, (a, selected) =>
            withValue(value, selected, (b, ready) => {
              if (symbolic && --remaining < 0) {
                throw new ExecutionBudgetError(operation + " exceeds 128 symbolic pairs");
              }
              return [combine(name, a as TESNumber, b as TESNumber, ready.value.knowledge), ready];
            }));
        }));
    }
    return result;
  }));
  Object.assign(fn.properties, { name: ESString(name), length: ESNumber(2) });
  return Object.assign(fn, { unknownProperties: operation + " metadata",
    modeledInheritedProperties: ["call", "constructor", "prototype"],
    unmodeledOwnPropertyInspection: operation + " descriptors",
    unmodeledPropertyWrites: ["name", "length", "caller", "arguments"],
    unmodeledPropertyReads: ["caller", "arguments"] });
}
