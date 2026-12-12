import { classifiedNumber } from "../conversion/classifiedNumber";
import { withValue } from "../conversion/toString";
import { bindNormal } from "../evaluate";
import { markUnsupportedBoundaryObject, UnsupportedAnalysisError } from "../execution-context/analysis-failure";
import { ESBuiltinFunction } from "../Function/Function";
import { ESString } from "../string/String";
import { Fact, isFiniteNumber, Knowledge, notNaN, numberBounds } from "../symbolic";
import { ESNumber, isESNumber, TESNumber, Undefined } from "../types";

function magnitude(x: TESNumber, knowledge: Knowledge = []): TESNumber {
  if (typeof x.value === "number") return ESNumber(Math.abs(x.value));
  if (x.expression && x.expression.kind === "unary" && x.expression.operator === "Math.abs") return x;
  const result: TESNumber = { ...ESNumber(), expression: { kind: "unary", operator: "Math.abs", operand: x } };
  // Any order edge would exclude NaN. Preserve the expression alone until
  // the numeric domain or the current path actually establishes that fact.
  if (!notNaN(x, knowledge)) return result;

  const { lower, upper } = numberBounds(x, knowledge);
  // A non-strict lower bound of zero permits -0, whose magnitude is +0.
  if (lower && (lower.value > 0 || lower.value === 0 && !lower.inclusive)) return x;
  if (lower && upper && lower.value === 0 && upper.value === 0 && upper.inclusive) return ESNumber(0);

  const negative = upper && (upper.value < 0 || upper.value === 0 && !upper.inclusive);
  const min = upper && upper.value <= 0 ? Math.abs(upper.value) : 0;
  const finite = isFiniteNumber(x, knowledge) ||
    !!lower && !!upper && Number.isFinite(lower.value) && Number.isFinite(upper.value);
  const integer = (fact: Fact) => fact.kind === "integer" && fact.subject === x;
  const integral = knowledge.some(integer) || !!x.knowledge && x.knowledge.some(integer);
  const facts: Fact[] = [
    { kind: integral ? "integer" : finite ? "finite" : "notNaN", subject: result },
    { kind: "order", left: ESNumber(min), right: result, strict: !!upper && upper.value <= 0 && !upper.inclusive },
    { kind: "order", left: x, right: result, strict: !!negative }
  ];
  if (lower && lower.value >= 0) facts.push({ kind: "order", left: result, right: x, strict: false });
  if (lower && upper) {
    // Reflection is exact. When opposite endpoints tie in magnitude, either
    // closed endpoint permits equality at the upper bound.
    const max = Math.max(Math.abs(lower.value), Math.abs(upper.value));
    const closed = Math.abs(lower.value) === max && lower.inclusive ||
      Math.abs(upper.value) === max && upper.inclusive;
    facts.push({ kind: "order", left: result, right: ESNumber(max), strict: !closed });
  }
  result.knowledge = facts;
  return result;
}

// https://tc39.es/ecma262/2025/multipage/numbers-and-dates.html#sec-math.abs
export function absMethod() {
  const fn = markUnsupportedBoundaryObject(ESBuiltinFunction(function*(_self, args, context) {
    return bindNormal(classifiedNumber(args[0] || Undefined, context, "Math.abs", detail => {
      throw new UnsupportedAnalysisError("Math.abs " + detail);
    }), (converted, after) => withValue(converted, after, (value, ready) => {
      if (!isESNumber(value)) throw new UnsupportedAnalysisError("Math.abs unclassified number");
      return [magnitude(value, ready.value.knowledge), ready];
    }));
  }));
  Object.assign(fn.properties, { name: ESString("abs"), length: ESNumber(1) });
  return Object.assign(fn, { unknownProperties: "Math.abs metadata",
    modeledInheritedProperties: ["call", "constructor", "prototype"],
    unmodeledOwnPropertyInspection: "Math.abs descriptors",
    unmodeledPropertyWrites: ["name", "length", "caller", "arguments"],
    unmodeledPropertyReads: ["caller", "arguments"] });
}
