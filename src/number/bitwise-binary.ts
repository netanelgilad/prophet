import { classifiedNumber } from "../conversion/classifiedNumber";
import { withValue } from "../conversion/toString";
import { bindNormal } from "../evaluate";
import { UnsupportedAnalysisError } from "../execution-context/analysis-failure";
import { BranchResult } from "../execution-context/branches";
import { TExecutionContext } from "../execution-context/ExecutionContext";
import { Any, ESNumber, isESNumber, TESNumber } from "../types";

type Operator = "<<" | ">>" | "|" | "&";

// Only primitive Numbers reach the host operators, which perform Int32
// wrapping and shift-count masking.
function compute(operator: Operator, left: TESNumber, right: TESNumber): TESNumber {
  const a = left.value, b = right.value;
  if (typeof a === "number" && typeof b === "number") {
    switch (operator) {
      case "<<": return ESNumber(a << b);
      case ">>": return ESNumber(a >> b);
      case "|": return ESNumber(a | b);
      case "&": return ESNumber(a & b);
    }
  }
  // Absorbing values apply after both observable conversions, even when
  // the other operand is an open Number (including NaN and infinities).
  if (operator === "<<" && typeof a === "number" && (a | 0) === 0) return ESNumber(0);
  if (operator === "|" && (typeof a === "number" && (a | 0) === -1 ||
      typeof b === "number" && (b | 0) === -1)) return ESNumber(-1);

  let lower = -2147483648, upper = 2147483647;
  if (operator === ">>") {
    if (typeof b === "number") {
      lower >>= b;
      upper >>= b;
    } else if (typeof a === "number") {
      // Shifting toward the sign bit approaches zero or minus one.
      const signed = a | 0;
      lower = signed < 0 ? signed : 0;
      upper = signed < 0 ? -1 : signed;
    }
  } else if (operator === "&") {
    const mask = typeof a === "number" ? a : b;
    if (typeof mask === "number") {
      // Every set bit in the result must occur in the known mask.
      lower &= mask;
      upper &= mask;
    }
  }
  if (lower === upper) return ESNumber(lower);
  const result: TESNumber = { ...ESNumber(), expression: { kind: "binary", operator, left, right } };
  result.knowledge = [
    { kind: "finite", subject: result }, { kind: "integer", subject: result },
    { kind: "order", left: ESNumber(lower), right: result, strict: false },
    { kind: "order", left: result, right: ESNumber(upper), strict: false }
  ];
  return result;
}

// ApplyStringOrNumericBinaryOperator: both expressions have evaluated.
// ToNumeric now runs from left to right, preserving throws and effect paths.
// BigInt is outside the admitted domain, including late conversion results.
export function bitwiseBinary(operator: Operator, onSymbol: (context: TExecutionContext) => BranchResult) {
  const unsupported = (detail: string): never => {
    throw new UnsupportedAnalysisError("Binary " + operator + " " + detail);
  };
  const convert = (value: Any, context: TExecutionContext,
    next: (number: TESNumber, after: TExecutionContext) => BranchResult): BranchResult =>
    bindNormal(classifiedNumber(value, context, "Binary " + operator, unsupported, onSymbol), (result, after) =>
      withValue(result, after, (selected, branch) =>
        isESNumber(selected) ? next(selected, branch) : unsupported("unclassified number")));
  return (left: Any, right: Any, context: TExecutionContext): BranchResult =>
    convert(left, context, (a, afterLeft) =>
      convert(right, afterLeft, (b, afterRight) => [compute(operator, a, b), afterRight]));
}
