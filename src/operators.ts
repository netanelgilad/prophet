import { symbolDescription } from "./Object/symbol-value";
import { createError } from "./error/Error";
import {
  Any, TESNumber, ThrownValue, isUndefined, isESNull,
  isESNumber, ESNumber, isESBoolean, isESString, Type, Undefined
} from "./types";
import { ESString, TESString } from "./string/String";
import { ESBoolean, coerceToBoolean } from "./boolean/ESBoolean";
import { TExecutionContext } from "./execution-context/ExecutionContext";
import { evaluate, bindNormal } from "./evaluate";
import { tuple } from "@deaven/tuple";
import { ESTree } from "cherow";
import { compareNumbers } from "./number/symbolic";
import { Knowledge, isChoice, choiceOf, assume, selectValue, strictEquality, negate, resolveBoolean } from "./symbolic";
import { evaluateBranches, BranchResult } from "./execution-context/branches";
import { ArithmeticOperator, arithmeticNumber, negateNumber } from "./symbolic/arithmetic";
import { concatenateStrings } from "./string/concat";
import { bitwiseBinary } from "./number/bitwise-binary";
import { bitwiseNot } from "./number/bitwise-not";
import { instanceOf } from "./Function/instanceof";
import { UnsupportedAnalysisError } from "./execution-context/analysis-failure";
import { isObjectValue, withValue } from "./conversion/toString";
import { inOperator } from "./operators/hasProperty";
import { addValues } from "./operators/addition";

export type BinaryOperatorResolver = (
  left: Any, right: Any, context?: TExecutionContext
) => Any;
export type UnaryOperatorResolver = (
  arg: Any, context: TExecutionContext
) => [Any, TExecutionContext];
export type LogicalOperatorResolver = (
  left: ESTree.Expression, right: ESTree.Expression, context: TExecutionContext
) => BranchResult;

type Primitive = number | string | boolean | null | undefined;
type Concrete = { known: true; value: Primitive } | { known: false };

function concrete(value: Any): Concrete {
  if (isUndefined(value)) return { known: true, value: undefined };
  if (isESNull(value)) return { known: true, value: null };
  if ((isESNumber(value) && typeof value.value === "number") ||
      (isESBoolean(value) && typeof value.value === "boolean") ||
      (isESString(value) && typeof value.value === "string")) {
    return { known: true, value: (value as TESNumber | TESString).value as Primitive };
  }
  return { known: false };
}

function primitive(value: Primitive): Any {
  if (value === undefined) return Undefined;
  if (typeof value === "number") return ESNumber(value);
  if (typeof value === "string") return ESString(value);
  if (typeof value === "boolean") return ESBoolean(value);
  throw new Error("Unexpected null operator result");
}

// All binary operations use the same lifting over conditional values. No
// operation needs to understand how the program arrived at a branch result.
function liftBinary(
  left: Any, right: Any, knowledge: Knowledge,
  operation: (a: Any, b: Any, facts: Knowledge) => Any
): Any {
  const choice = choiceOf(left) || choiceOf(right);
  if (!choice) return operation(left, right, knowledge);
  const leftChoice = choiceOf(left);
  const known = resolveBoolean(choice.condition, knowledge);
  if (known !== undefined) {
    const value = known ? choice.consequent : choice.alternate;
    return liftBinary(leftChoice ? value : left, leftChoice ? right : value,
      assume(knowledge, choice.condition, known), operation);
  }
  const yes = liftBinary(leftChoice ? choice.consequent : left,
    leftChoice ? right : choice.consequent,
    assume(knowledge, choice.condition, true), operation);
  const no = liftBinary(leftChoice ? choice.alternate : left,
    leftChoice ? right : choice.alternate,
    assume(knowledge, choice.condition, false), operation);
  return selectValue(choice.condition, yes, no, knowledge);
}

function arithmetic(operator: ArithmeticOperator): BinaryOperatorResolver {
  return (left, right, context) => liftBinary(left, right,
    context && context.value.knowledge || [], (a, b, facts) => {
      const primitiveKind = (value: Any) =>
        ["number", "string", "boolean", "null", "undefined"].includes((value as Type<string>).type);
      if (!primitiveKind(a) || !primitiveKind(b)) {
        throw new UnsupportedAnalysisError("Arithmetic object-to-primitive coercion is not yet supported");
      }
      const x = concrete(a), y = concrete(b);
      if (x.known && y.known) {
        // Host primitive operators implement the same JS floating-point and
        // coercion rules; interpreted objects/functions never execute here.
        const l: any = x.value, r: any = y.value;
        switch (operator) {
          case "+": return primitive(l + r);
          case "-": return ESNumber(l - r);
          case "*": return ESNumber(l * r);
          case "/": return ESNumber(l / r);
          case "%": return ESNumber(l % r);
        }
      }
      if (operator === "+" && isESString(a) && isESString(b)) return concatenateStrings(a, b);
      if (operator === "+" && (isESString(a) || isESString(b))) {
        return { ...ESString(), expression: { kind: "binary", operator, left: a, right: b } };
      }
      if (isESNumber(a) && isESNumber(b)) {
        return arithmeticNumber(operator, a, b, facts);
      }
      throw new Error("Symbolic arithmetic coercion for these operands is not yet supported");
    });
}

export const plus = arithmetic("+");
export const minus = arithmetic("-");

function numericComparison(operator: "<" | "<=" | ">" | ">="): BinaryOperatorResolver {
  return (left, right, context) => {
    const knowledge = context && context.value.knowledge || [];
    // Keep numeric choices intact so the order reasoner can use their facts
    // without eagerly expanding every recursive selection.
    if (isESNumber(left) && isESNumber(right)) return compareNumbers(left, right, operator, knowledge);
    return liftBinary(left, right, knowledge, (a, b, facts) => {
      if (isESNumber(a) && isESNumber(b)) return compareNumbers(a, b, operator, facts);
      // Undefined converts to NaN; comparison against any Number is false.
      // Restrict to primitives so this cannot skip observable object conversion.
      if (isUndefined(a) && isESNumber(b) || isESNumber(a) && isUndefined(b)) return ESBoolean(false);
      const x = concrete(a), y = concrete(b);
      if (x.known && y.known) {
        const l: any = x.value, r: any = y.value;
        switch (operator) {
          case "<": return ESBoolean(l < r);
          case "<=": return ESBoolean(l <= r);
          case ">": return ESBoolean(l > r);
          case ">=": return ESBoolean(l >= r);
        }
      }
      throw new UnsupportedAnalysisError("Symbolic relational coercion for these operands is not yet supported");
    });
  };
}

export const lessThan = numericComparison("<");
export const lessThanOrEqual = numericComparison("<=");
export const greaterThan = numericComparison(">");
export const greaterThanOrEqual = numericComparison(">=");

export function exactEquality(left: Any, right: Any, context?: TExecutionContext) {
  return strictEquality(left, right, context && context.value.knowledge || []);
}

export function notExactEquality(left: Any, right: Any, context?: TExecutionContext) {
  return negate(exactEquality(left, right, context), context && context.value.knowledge || []);
}

export const equal: BinaryOperatorResolver = (left, right, context) =>
  liftBinary(left, right, context && context.value.knowledge || [], (a, b, knowledge) => {
    const x = concrete(a), y = concrete(b);
    if (x.known && y.known) return ESBoolean(x.value == y.value);
    // In Node there is no [[IsHTMLDDA]]. Abstract equality with a nullish
    // operand never converts an object or needs an open primitive's payload.
    if (isESNull(a) || isUndefined(a) || isESNull(b) || isUndefined(b)) {
      const other = isESNull(a) || isUndefined(a) ? b : a;
      if (isESNumber(other) || isESBoolean(other) || isESString(other) || isObjectValue(other)) {
        return ESBoolean(false);
      }
      throw new UnsupportedAnalysisError("Abstract equality with an unclassified nullish comparison operand");
    }
    if ((a as Type<string>).type === (b as Type<string>).type) {
      return strictEquality(a, b, knowledge);
    }
    throw new UnsupportedAnalysisError("Symbolic loose-equality coercion is not yet supported");
  });

export const notEqual: BinaryOperatorResolver = (left, right, context) =>
  negate(equal(left, right, context) as ReturnType<typeof ESBoolean>,
    context && context.value.knowledge || []);

export const logicalAnd: LogicalOperatorResolver = (left, right, context) =>
  bindNormal(evaluate(left, context), (value, afterLeft) =>
    evaluateBranches(coerceToBoolean(value, afterLeft.value.knowledge), afterLeft,
      branch => evaluate(right, branch), branch => tuple(value, branch)));

export const logicalOr: LogicalOperatorResolver = (left, right, context) =>
  bindNormal(evaluate(left, context), (value, afterLeft) =>
    evaluateBranches(coerceToBoolean(value, afterLeft.value.knowledge), afterLeft,
      branch => tuple(value, branch), branch => evaluate(right, branch)));

export const not: UnaryOperatorResolver = (arg, context) =>
  tuple(negate(coerceToBoolean(arg, context.value.knowledge), context.value.knowledge), context);

function typeofValue(arg: Any, knowledge: Knowledge): Any {
  const choice = choiceOf(arg);
  if (choice) {
    const known = resolveBoolean(choice.condition, knowledge);
    if (known !== undefined) return typeofValue(
      known ? choice.consequent : choice.alternate,
      assume(knowledge, choice.condition, known));
    return selectValue(choice.condition,
      typeofValue(choice.consequent, assume(knowledge, choice.condition, true)),
      typeofValue(choice.alternate, assume(knowledge, choice.condition, false)), knowledge);
  }
  const kind = (arg as Type<string>).type;
  return ESString(kind === "null" || kind === "array" ? "object" : kind);
}

export const typeOf: UnaryOperatorResolver = (arg, context) =>
  tuple(typeofValue(arg, context.value.knowledge || []), context);

function unaryNumeric(arg: Any, operator: "+" | "-", knowledge: Knowledge): Any {
  const choice = choiceOf(arg);
  if (choice) {
    const known = resolveBoolean(choice.condition, knowledge);
    if (known !== undefined) return unaryNumeric(
      known ? choice.consequent : choice.alternate, operator,
      assume(knowledge, choice.condition, known));
    return selectValue(choice.condition,
      unaryNumeric(choice.consequent, operator, assume(knowledge, choice.condition, true)),
      unaryNumeric(choice.alternate, operator, assume(knowledge, choice.condition, false)), knowledge);
  }
  const value = concrete(arg);
  if (value.known) return ESNumber(operator === "+" ? +(value.value as any) : -(value.value as any));
  if (isESNumber(arg)) return operator === "+" ? arg : negateNumber(arg, knowledge);
  throw new UnsupportedAnalysisError("Symbolic numeric coercion is not yet supported");
}

export const unaryMinus: UnaryOperatorResolver = (arg, context) =>
  tuple(unaryNumeric(arg, "-", context.value.knowledge || []), context);
export const unaryVoid: UnaryOperatorResolver = (_, context) => tuple(Undefined, context);

export const BinaryOperatorResolvers = new Map<string, BinaryOperatorResolver>([
  [">", greaterThan], ["<", lessThan], ["<=", lessThanOrEqual], [">=", greaterThanOrEqual],
  ["+", plus], ["-", minus], ["*", arithmetic("*")], ["/", arithmetic("/")], ["%", arithmetic("%")],
  ["===", exactEquality], ["!==", notExactEquality], ["!=", notEqual], ["==", equal]
]);

// Isolate unsupported coercions at their selected leaves, so sibling
// comparisons still return their results and continue execution.
function compareAbstract(operator: BinaryOperatorResolver) {
  return (left: Any, right: Any, context: TExecutionContext): BranchResult =>
    withValue(left, context, (a, afterLeft) =>
      withValue(right, afterLeft, (b, branch) => [operator(a, b, branch), branch]));
}

// Bitwise ToNumeric handles symbols at each conversion, including symbols
// returned by valueOf. A right-hand symbol cannot bypass left-hand hooks.
export const BitwiseOperatorResolvers = new Map<string, ReturnType<typeof bitwiseBinary>>([
  ["<<", bitwiseBinary("<<", symbolTypeError)], [">>", bitwiseBinary(">>", symbolTypeError)],
  ["|", bitwiseBinary("|", symbolTypeError)], ["&", bitwiseBinary("&", symbolTypeError)]
]);

// Operators with observable lookup/calls can fork or throw and return state.
// Keep these continuations out of the pure symbolic arithmetic lifting above.
export const EffectfulBinaryOperatorResolvers = new Map<string,
  (left: Any, right: Any, context: TExecutionContext) => BranchResult>([
  ["instanceof", instanceOf], ["in", inOperator], ["+", addValues],
  ["==", compareAbstract(equal)], ["!=", compareAbstract(notEqual)]
]);

export const LogicalOperatorResolvers = new Map<string, LogicalOperatorResolver>([
  ["&&", logicalAnd], ["||", logicalOr]
]);

export const UnaryOperatorResolvers = new Map<string, UnaryOperatorResolver>([
  ["!", not], ["-", unaryMinus],
  ["+", (arg, context) => tuple(unaryNumeric(arg, "+", context.value.knowledge || []), context)],
  ["typeof", typeOf], ["void", unaryVoid]
]);

// Only coercing unary operations enter this effectful dispatch; existing pure
// unary resolvers retain their tuple contract and symbolic rules.
export const EffectfulUnaryOperatorResolvers = new Map<string,
  (argument: Any, context: TExecutionContext) => BranchResult>([["~", bitwiseNot]]);

// A select with a uniform primitive kind cannot contain a Symbol. Preserve
// pure lifting for all other non-symbol selections as well. Never visit a
// shared subtree twice, and avoid recursing through arbitrary embedding data.
export function hasSymbolAlternative(value: Any): boolean {
  if (!isChoice(value)) return (value as Type<string>).type === "symbol";
  const seen = new Set<Any>();
  const pending: Any[] = [value];
  while (pending.length) {
    const current: Any = pending.pop()!;
    if ((current as Type<string>).type === "symbol") return true;
    if (!isChoice(current) || seen.has(current)) continue;
    seen.add(current);
    const choice = choiceOf(current);
    if (choice) pending.push(choice.consequent, choice.alternate);
  }
  return false;
}

// Only registered primitives establish a guest TypeError. An embedding with
// a similar tag is not evidence of symbol identity or conversion behavior.
export function isSymbolOperand(value: Any): boolean {
  if (symbolDescription(value) !== undefined) return true;
  if ((value as Type<string>).type === "symbol") {
    throw new UnsupportedAnalysisError("Unclassified symbol operand");
  }
  return false;
}

export function symbolTypeError(context: TExecutionContext): BranchResult {
  return [ThrownValue(createError("TypeError", ESString())), context];
}

export const numericOperators = new Set(["+", "-", "*", "/", "%", "**", "<", ">", "<=", ">=",
  "<<", ">>", ">>>", "|", "&", "^"]);

// After both expressions have run, addition and relational comparison perform
// both ToPrimitive operations before the failing conversion. Other arithmetic
// converts the left operand to numeric before converting the right.
export function symbolBinaryFailure(operator: string, left: Any, right: Any,
  context: TExecutionContext): BranchResult | undefined {
  const first = isSymbolOperand(left);
  if (!first && !isSymbolOperand(right)) return undefined;
  const other = first ? right : left;
  if ((!first || ["+", "<", ">", "<=", ">="].includes(operator)) &&
      !(isESNumber(other) || isESString(other) || isESBoolean(other) || isESNull(other) ||
        isUndefined(other) || isSymbolOperand(other))) {
    throw new UnsupportedAnalysisError("Symbol operator requires prior operand coercion");
  }
  return symbolTypeError(context);
}
