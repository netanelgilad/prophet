import { iteratorKeys, symbolDescription } from "./Object/symbol-value";
import { isOpaqueReference } from "./execution-context/opaque-reference";
import { startSourceCall } from "./execution-context/source-sites";
import { hasOrdinaryName } from "./Object/ordinary-names";
/// <reference types="node" />

import { ExecutionBudgetError, unsupportedPropertyError, UnsupportedAnalysisError } from "./execution-context/analysis-failure";

import { ESString, TESString } from "./string/String";
import { stringIteratorMethod } from "./string/iterator";
import { calleeAccessor } from "./Function/arguments-callee";
import { createEmptyAsyncFunction, createEmptyGeneratorFunction } from "./Function/async-identity";
import { functionDefinition } from "./Function/definition";
import { isStackAccessor, readStackAccessor } from "./error/stack-accessor";
import {
  WithProperties, isFunction, Any, Undefined, FunctionBinding, isThrownValue,
  isReturnValue, isBreakValue, isContinueValue, ReturnValue, ThrownValue, BreakValue, ContinueValue,
  TESNumber, ESNumber, ESNull,
  isESNumber, isESString, isArray, isUndefined, isESNull, isESBoolean
} from "./types";
import { propertyKey } from "./operators/hasProperty";
import { deleteMember } from "./operators/delete";
import { deleteHostProperty, writeHostProperty, withPropertyObservation } from "./effects";
import { evaluate, evaluateThrowableIterator, evaluateStatements, mapCompletions, bindNormal } from "./evaluate";
import {
  BinaryOperatorResolvers, BitwiseOperatorResolvers, EffectfulBinaryOperatorResolvers, LogicalOperatorResolvers,
  UnaryOperatorResolvers, EffectfulUnaryOperatorResolvers, plus, minus,
  hasSymbolAlternative, isSymbolOperand, numericOperators, symbolBinaryFailure, symbolTypeError
} from "./operators";
import {
  TExecutionContext, setCurrentThisValue, enterEnvironment, setEnvironment,
  declareBinding, ExecutionContext
} from "./execution-context/ExecutionContext";
import { createFunction, requireOrdinaryFunctionKind, withoutConstruct } from "./Function/Function";
import { anonymousDefinition, evaluateNamed } from "./Function/name";
import { unsafeCast } from "@deaven/unsafe-cast.macro";
import { ESObject } from "./Object";
import { createNewObjectFromConstructor } from "./Function/construct";
import { coerceToBoolean, ESBoolean } from "./boolean/ESBoolean";
import { tuple } from "@deaven/tuple";
import assert from "assert";
import { ESTree } from "cherow";
import { withAnalysisFailureContext } from "./execution-context/analysis-failure";
import { unimplemented } from "@deaven/unimplemented";
import { Array as ESArray, TArray, ArrayValue } from "./array/Array";
import { assignJoinedArray, assertOrdinaryArrayWrite } from "./array/joined-write";
import { checkValuesReceiver } from "./array/iterator";
import { collectionIteratorMethod } from "./collection/intrinsics";
import { getArrayValuesMethod } from "./array/prototype";
import { ordinarySpreadElements } from "./array/spread";
import { choiceOf, isChoice } from "./symbolic";
import { evaluateBranches, BranchResult } from "./execution-context/branches";
import { maxArrayVectorLength, getProperties, getArrayElements, ownPropertyPresence, assertModeledOwnAbsence, writeArrayElements,
  dataAttributes, writeProperty, isArrayIndex } from "./execution-context/Heap";
import { getSymbolicArrayShape, readSymbolicIndex,
  assertSymbolicIndexedLookup, symbolicIndexPresence, assignSymbolicArray } from "./array/symbolic";
import { summarizeCall } from "./Function/summaries";
import { assignBinding, bindingReference, readBinding, hasBinding, initializeBinding } from "./execution-context/bindings";
import { initializeBindingPattern } from "./Function/binding-patterns";
import { instantiateDeclarations, globalDeclarationError, hasUseStrict, identifierName } from "./Function/instantiate";
import { evalFn, evaluateEval } from "./eval/eval";
import { evaluateSwitch } from "./switch";
import { evaluateTestLoop } from "./loops/for";
import { evaluateForInStatement } from "./loops/for-in";
import { isExecutionBoundary, isForkedCompletion } from "./execution-context/Completion";
import { ordinaryPrototype } from "./Object/setPrototypeOf";
import { checkCreationChain, resumeAtObjectPrototype, getObjectPrototype, prototypeOf, withDataWrite, withoutPrototypeSetter } from "./Object/prototype";
import { copyDataProperties } from "./Object/enumeration";
import { toString, withValue } from "./conversion/toString";
import { concatenateStrings } from "./string/concat";
import { staticPropertyName } from "./Object/static-key";
import { createRegExpLiteral } from "./regexp/RegExp";
import { createError, nullishReadError } from "./error/Error";
import { legacyPrototypeAccessor } from "./Object/getPrototypeOf";

export type ASTResolver<TAST extends ESTree.Node> = (
  ast: TAST, context: TExecutionContext, captureValue?: boolean
) => BranchResult;

export const IdentifierResolver: ASTResolver<ESTree.Identifier> = (ast, context) =>
  readBinding(context, ast.name);

export const LiteralResolver: ASTResolver<ESTree.Literal> = (ast, context) => {
  // Cherow retains an empty-string bigint marker beside a Number-valued field.
  // Without a BigInt representation, never admit that field as a Number.
  if (Object.prototype.hasOwnProperty.call(ast, "bigint")) {
    throw new UnsupportedAnalysisError("BigInt literal evaluation is not yet supported");
  }
  const regex = (ast as ESTree.RegExpLiteral).regex;
  if (regex) return tuple(createRegExpLiteral(regex.pattern, regex.flags), context);
  if (typeof ast.value === "string") return tuple(ESString(ast.value), context);
  if (typeof ast.value === "number") return tuple(ESNumber(ast.value), context);
  if (typeof ast.value === "boolean") return tuple(ESBoolean(ast.value), context);
  if (ast.value === null) return tuple(ESNull, context);
  return unimplemented();
};

export const TemplateLiteralResolver: ASTResolver<ESTree.TemplateLiteral> = (ast, context) => {
  const text = (index: number): TESString => {
    const { cooked, raw } = ast.quasis[index].value;
    assert(typeof cooked === "string", "Untagged templates require valid cooked text");
    return ESString(templateText(raw, cooked as string));
  };
  const append = (prefix: TESString, value: TESString, tail: TESString, after: TExecutionContext): BranchResult =>
    withValue(prefix, after, (left, branch) =>
      withValue(value, branch, (right, leaf) => tuple(concatenateStrings(
        concatenateStrings(left as TESString, right as TESString), tail), leaf)));
  const build = (index: number, prefix: TESString, after: TExecutionContext): BranchResult => {
    let accumulated = prefix;
    let current = after;
    for (let position = index; position < ast.expressions.length; position++) {
      // Each expression's ToString must finish before evaluating the next
      // expression. Conversion can mutate captured bindings or throw on only
      // some paths, so retain an immutable prefix for normal continuations.
      const prior = accumulated;
      const following = position + 1;
      const tail = text(following);
      const resume = (value: Any, branch: TExecutionContext): BranchResult =>
        bindNormal(append(prior, value as TESString, tail, branch), (joined, leaf) =>
          build(following, joined as TESString, leaf));
      const evaluated = evaluate(ast.expressions[position], current);
      if (needsContinuation(evaluated[0])) {
        return bindNormal(evaluated, (value, branch) => bindNormal(toString(value, branch), resume));
      }
      const converted = toString(evaluated[0], evaluated[1]);
      if (needsContinuation(converted[0])) return bindNormal(converted, resume);
      // Concatenating already-converted strings has only normal completions.
      // Keep this ordinary path iterative for long, flat substitution lists.
      const joined = append(accumulated, converted[0] as TESString, tail, converted[1]);
      accumulated = joined[0] as TESString;
      current = joined[1];
    }
    return tuple(accumulated, current);
  };
  return build(0, text(0), context);
};

function templateText(raw: string, cooked: string): string {
  // Cherow 1.5.4 leaves physical CR/CRLF in cooked template text. Normalize
  // those source line endings, while keeping escaped \\r and \\u000d intact.
  // Only this lexer edge case needs recooking; parsing has already validated
  // untagged escapes. Match complete escapes before physical line endings.
  if (!raw.includes("\r")) return cooked;
  const escapes: { [character: string]: string } = {
    b: "\b", f: "\f", n: "\n", r: "\r", t: "\t", v: "\v", "0": "\0"
  };
  return raw.replace(/\\(?:\r\n|[\r\n\u2028\u2029]|x[\da-fA-F]{2}|u(?:[\da-fA-F]{4}|\{[\da-fA-F]+\})|[\s\S])|\r\n?/g, token => {
    if (token[0] === "\r") return "\n";
    const escaped = token.slice(1);
    if (/^[\r\n\u2028\u2029]/.test(escaped)) return "";
    if (escaped[0] === "x") return String.fromCharCode(parseInt(escaped.slice(1), 16));
    if (escaped[0] === "u") return String.fromCodePoint(parseInt(
      escaped[1] === "{" ? escaped.slice(2, -1) : escaped.slice(1), 16));
    return Object.prototype.hasOwnProperty.call(escapes, escaped) ? escapes[escaped] : escaped;
  });
}

export function propertyName(key: Any, guarded = false): string {
  if (symbolDescription(key) !== undefined) throw new UnsupportedAnalysisError("Computed symbol keys are not yet supported");
  const concrete = (isESNumber(key) && typeof key.value === "number") ||
    (isESString(key) && typeof key.value === "string");
  const reason = "Computed property access requires a concrete number or string";
  if (guarded && !concrete) throw new UnsupportedAnalysisError(reason);
  assert(concrete, reason);
  return String(unsafeCast<TESNumber | TESString>(key).value);
}

// Enumerate only explicit finite choices, never numeric intervals. Preflight the
// complete choice tree before invoking a continuation so excessive or cyclic
// inputs cannot perform partial user work. This bounds local dispatch, not work
// performed by the continuation or the generic context merge.
function withMemberChoices(value: Any, context: TExecutionContext,
  continuation: (leaf: Any, context: TExecutionContext) => BranchResult): BranchResult {
  let nodes = 0;
  const ancestors = new Set<Any>();
  function check(current: Any, depth: number): void {
    if (++nodes > 256 || depth > 16 || ancestors.has(current)) {
      throw new ExecutionBudgetError("Conditional member dispatch exceeds its finite-choice budget");
    }
    const choice = choiceOf(current);
    if (!choice) return;
    ancestors.add(current);
    check(choice.consequent, depth + 1);
    check(choice.alternate, depth + 1);
    ancestors.delete(current);
  }
  check(value, 0);
  function visit(current: Any, branch: TExecutionContext): BranchResult {
    const choice = choiceOf(current);
    return choice ? evaluateBranches(choice.condition, branch,
      yes => visit(choice.consequent, yes), no => visit(choice.alternate, no)) :
      continuation(current, branch);
  }
  return visit(value, context);
}

// Preserve the evaluated base and raw key until the reference is consumed.
// A nullish base must throw before the observable ToPropertyKey conversion.
function withMemberOperands(ast: ESTree.MemberExpression, context: TExecutionContext,
  next: (object: Any, key: Any, context: TExecutionContext, guarded: boolean) => BranchResult,
  mode: "read" | "write" = "write"): BranchResult {
  return bindNormal(evaluate(ast.object, context), (object, afterObject) => {
    const consume = (key: Any, afterKey: TExecutionContext) => {
      const dispatch = (receiver: Any, current: TExecutionContext) =>
        withMemberChoices(key, current, (selected, branch) => next(receiver, selected, branch, !!choiceOf(object)));
      if (mode === "write") return dispatch(object, afterKey);
      return withValue(object, afterKey, (receiver, selected) => {
        if (isUndefined(receiver) || isESNull(receiver)) return nullishReadError(selected);
        return dispatch(receiver, selected);
      });
    };
    return ast.computed ? bindNormal(evaluate(ast.property, afterObject), consume) :
      consume(ESString(unsafeCast<ESTree.Identifier>(ast.property).name), afterObject);
  });
}

// A reference is VM bookkeeping, not a JavaScript value. Consume it within
// each normal continuation rather than joining references with selectValue.
export function withMemberReference(
  ast: ESTree.MemberExpression, context: TExecutionContext,
  continuation: (object: Any, name: string, context: TExecutionContext) => BranchResult,
  symbolicWrite?: (object: Any, index: TESNumber, context: TExecutionContext) => BranchResult
): BranchResult {
  return withMemberOperands(ast, context, (object, key, branch) => {
    if (symbolicWrite && isESNumber(key) && key.value === undefined &&
        (getSymbolicArrayShape(object, branch) || choiceOf(object))) {
      return symbolicWrite(object, key, branch);
    }
    return continuation(object, propertyName(key), branch);
  });
}

// GetValue checks the evaluated base after the key expression but before
// ToPropertyKey or call arguments. Assignment has a different RHS order.
function withMemberRead(ast: ESTree.MemberExpression, context: TExecutionContext,
  call?: (callee: Any, context: TExecutionContext, receiver: Any) => BranchResult): BranchResult {
  return withMemberOperands(ast, context, (receiver, key, selected, guarded) => {
    if (iteratorKeys.has(key)) {
      let method = collectionIteratorMethod(receiver, selected) || stringIteratorMethod(receiver, selected);
      if (!method) {
        checkValuesReceiver(receiver, selected);
        method = getArrayValuesMethod();
      }
      return call ? call(method, selected, receiver) : [method, selected];
    }
    if (!call && isESNumber(key) && key.value === undefined &&
        (getSymbolicArrayShape(receiver, selected) || guarded)) {
      return readSymbolicMember(receiver, key, selected);
    }
    const read = readMember(receiver, propertyName(key, guarded), selected);
    return call ? bindNormal(read, (callee, after) => call(callee, after, receiver)) : read;
  }, "read");
}

export const MemberExpressionResolver: ASTResolver<ESTree.MemberExpression> = (ast, context) =>
  withMemberRead(ast, context);

function readSymbolicMember(object: Any, index: TESNumber,
  context: TExecutionContext): BranchResult {
  const choice = choiceOf(object);
  if (choice) return evaluateBranches(choice.condition, context,
    branch => readSymbolicMember(choice.consequent, index, branch),
    branch => readSymbolicMember(choice.alternate, index, branch));
  if (!getSymbolicArrayShape(object, context)) {
    throw new UnsupportedAnalysisError("Symbolic computed keys require a verified dense array receiver");
  }
  if (context.value.validateRead) context.value.validateRead(object, "<symbolic-index>", context);
  return tuple(readSymbolicIndex(object, index, context)!, context);
}

export type ClassifiedMemberLookup = { operation: string; seen?: ReadonlyArray<Any> };

// Opt-in actual-lookup guards for protocols that must retain stopped siblings.
// Existing callers keep their established property and prototype admission.
export function readMember(object: Any, name: string, context: TExecutionContext,
  lookup?: ClassifiedMemberLookup, inherited = false, receiver?: Any): BranchResult {
  const choice = choiceOf(object);
  if (choice) return evaluateBranches(choice.condition, context,
    branch => readMember(choice.consequent, name, branch, lookup, inherited, receiver),
    branch => readMember(choice.alternate, name, branch, lookup, inherited, receiver));
  if (lookup) {
    const seen = lookup.seen || [];
    if (seen.length >= 256) throw new ExecutionBudgetError(lookup.operation + " lookup exceeds 256 prototype objects");
    if (seen.includes(object)) throw new UnsupportedAnalysisError("Cyclic " + lookup.operation + " lookup is not yet supported");
    if (!["object", "array", "function"].includes((object as {type:string}).type)) {
      throw new UnsupportedAnalysisError(lookup.operation + " lookup has an invalid prototype model");
    }
  }
  return withPropertyObservation(object, "get", name, context,
    current => readSelectedMember(object, name, current, lookup, inherited, receiver || object));
}

// StringGetOwnProperty exposes individual UTF-16 code units. A miss
// still falls through to the current prototype. Traverse legacy chunks
// only as far as needed to identify the requested unit.
export function stringUnit(text: TESString, index: number): TESString | undefined {
  const pending = [text];
  let remaining = 4096;
  while (pending.length) {
    const part = pending.pop()!;
    if (--remaining < 0) throw new ExecutionBudgetError("String index exceeds 4096 segments");
    if (typeof part.value === "string") {
      if (index < part.value.length) return ESString(part.value[index]);
      index -= part.value.length;
    } else if (Array.isArray(part.value)) {
      if (part.value.length + pending.length > remaining) {
        throw new ExecutionBudgetError("String index exceeds 4096 segments");
      }
      for (let i = part.value.length - 1; i >= 0; --i) pending.push(part.value[i]);
    } else {
      throw new UnsupportedAnalysisError("Indexed string read crosses an unknown segment");
    }
  }
  return undefined;
}

let activeGetters = 0;
function readSelectedMember(object: Any, name: string, context: TExecutionContext,
  lookup?: ClassifiedMemberLookup, inherited = false, receiver?: Any): BranchResult {
  if (context.value.validateRead) context.value.validateRead(object, name, context);
  if (name === "__proto__") {
    if (object === getObjectPrototype()) return invoke(legacyPrototypeAccessor().get, [], context, receiver);
    // A primitive's partial wrapper prototype cannot prove the absence of
    // a shadowing property. Borrowing the getter directly skips this lookup.
    if (isESNumber(object) || isESBoolean(object) || isESString(object) || symbolDescription(object) !== undefined) {
      throw new UnsupportedAnalysisError("Primitive __proto__ lookup");
    }
  }
  const callee = name === "callee" && calleeAccessor(object);
  if (callee) return invoke(callee, [], context, receiver);
  if (isESString(object) && isArrayIndex(name)) {
    const unit = stringUnit(object, Number(name));
    if (unit) return tuple(unit, context);
  }
  if (isArrayIndex(name) && getSymbolicArrayShape(object, context)) {
    assertSymbolicIndexedLookup(object, name, context);
    if (symbolicIndexPresence(object, Number(name), context) !== false) {
      return tuple(readSymbolicIndex(object, Number(name), context)!, context);
    }
  }
  const properties = getProperties(unsafeCast<WithProperties>(object), context);
  if (lookup && !properties) throw new UnsupportedAnalysisError(lookup.operation + " lookup has unmodeled own properties");
  if (!properties) throw new UnsupportedAnalysisError("Property read requires modeled receiver properties");
  if ((object as WithProperties).unmodeledPropertyReads &&
      (object as WithProperties).unmodeledPropertyReads!.includes(name)) {
    if (lookup) throw new UnsupportedAnalysisError(lookup.operation + ` has an unmodeled property read '${name}'`);
    throw unsupportedPropertyError(object, `Unmodeled property read '${name}'`);
  }
  if (resumeAtObjectPrototype(object, name, context)) {
    return readMember(getObjectPrototype(), name, context, lookup && {
      operation: lookup.operation, seen: (lookup.seen || []).concat([object])
    }, true, receiver);
  }
  const access = (object as WithProperties).propertyAccess;
  const exotic = access && access.read(name, context, receiver);
  if (exotic) return exotic;
  if (!lookup) assertModeledProperty(object, name, properties);
  return evaluateBranches(ownPropertyPresence(object as WithProperties, name, context), context, branch => {
    const property = properties[name];
    if (functionDefinition(object)) {
      const attributes = dataAttributes(object as WithProperties, branch);
      if (attributes && attributes.has(name)) {
        return withValue(property, branch, (value, ready) => {
          const slot = value as { type: string; get: Any };
          if (slot.type !== "function-getter") return [value, ready];
          if (isUndefined(slot.get)) return [Undefined, ready];
          if (activeGetters >= 16) throw new ExecutionBudgetError("Getter nesting exceeds 16 calls");
          activeGetters++;
          try { return invoke(slot.get, [], ready, receiver); }
          finally { activeGetters--; }
        });
      }
    }
    if (name === "stack" && (isStackAccessor(property) || choiceOf(property))) {
      return withValue(property, branch, (slot, ready) => {
        if (!isStackAccessor(slot)) return [slot, ready];
        if (inherited) throw new UnsupportedAnalysisError("Unsupported inherited stack accessor read");
        return readStackAccessor(object as WithProperties, slot, ready);
      });
    }
    // Legacy native methods use their method object as a stable identity.
    return isFunction(property) ? tuple({
      type: "function", id: property, properties: {}, function: property
    }, branch) : tuple(property, branch);
  }, branch => {
    // A joined property table can hold a value that is absent on this path.
    // Only follow the prototype when this branch establishes own absence.
    if (lookup) assertModeledProperty(object, name, {}, lookup.operation);
    assertModeledOwnAbsence(object as WithProperties, name);
    // A merged ordinary array retains exact per-key presence even when its
    // branches have different lengths/holes and no shared elements vector.
    // Unknown and segmented shapes still lack that complete position model.
    if (isArray(object) && isArrayIndex(name) &&
        getArrayElements(object as TArray<any>, branch) === undefined &&
        (object as TArray<any>).shape.kind !== "elements" &&
        !getSymbolicArrayShape(object, branch)) {
      if (lookup) throw new UnsupportedAnalysisError(lookup.operation + " indexed reads require modeled positions");
      throw new Error("Indexed reads require known element positions or a symbolic dense array");
    }
    if (isArray(object) && name === "toString") {
      if (lookup) throw new UnsupportedAnalysisError(lookup.operation + " default array string conversion is not yet supported");
      throw new Error("Default array string conversion is not yet supported");
    }
    if (lookup) {
      const model = object as WithProperties;
      if (model.unmodeledPrototype || model.unknownProperties && !model.modeledPrototype ||
          isArray(object) && !model.modeledPrototype) {
        throw new UnsupportedAnalysisError(lookup.operation + " lookup has an unmodeled prototype");
      }
    }
    if (name === "__proto__" && isOpaqueReference(object)) {
      throw new UnsupportedAnalysisError("Opaque __proto__ lookup");
    }
    const prototype = prototypeOf(object, branch);
    // Mutating links near the tail can extend an already long chain. Reuse
    // the bounded lookup walker from the first mutable link onward.
    const entry = branch.value.heap && branch.value.heap.get(object);
    const walk = lookup || (entry && entry.functionPrototype && { operation: "Function prototype" });
    if (walk) return withValue(prototype, branch, (parent, after) =>
      isESNull(parent) ? tuple(Undefined, after) : readMember(parent, name, after,
        { operation: walk.operation, seen: (walk.seen || []).concat([object]) }, true, receiver));
    return isESNull(prototype) ? tuple(Undefined, branch) : readMember(prototype, name, branch, undefined, true, receiver);
  });
}

function withArguments(
  expressions: ESTree.Node[], context: TExecutionContext,
  continuation: (args: Any[], context: TExecutionContext) => BranchResult,
  index = 0, args: Any[] = []
): BranchResult {
  if (index === 0 && (expressions.length > 4096 || expressions.filter(expression => expression.type === "SpreadElement").length > 64)) {
    throw new ExecutionBudgetError("Argument list exceeds 4096 operands or 64 spreads");
  }
  if (args.length > 4096) throw new ExecutionBudgetError("Expanded argument list exceeds 4096 values");
  let current = context;
  let values = args;
  for (let position = index; position < expressions.length; position++) {
    const expression = expressions[position];
    // Bounded ordinary-array spread: proven intrinsic iteration answers the
    // current elements in order; everything else stops as a typed boundary
    // (see src/array/spread.ts).
    if (expression.type === "SpreadElement") {
      const spread = evaluate(expression.argument, current);
      const prior = values;
      const next = position + 1;
      // Conditional (joined) operands split per branch, matching concat's
      // operand handling; each branch spreads its own concrete array.
      if (needsContinuation(spread[0])) {
        return bindNormal(spread, (value, after) => withValue(value, after, (resolved, branch) =>
          withArguments(expressions, branch, continuation, next, prior.concat(ordinarySpreadElements(resolved, branch)))));
      }
      return withValue(spread[0], spread[1], (resolved, branch) =>
        withArguments(expressions, branch, continuation, next, prior.concat(ordinarySpreadElements(resolved, branch))));
    }
    const result = evaluate(expression, current);
    if (needsContinuation(result[0])) {
      const prior = values;
      const next = position + 1;
      return bindNormal(result, (value, after) =>
        withArguments(expressions, after, continuation, next, prior.concat([value])));
    }
    values = values.concat([result[0]]);
    current = result[1];
  }
  return withAnalysisFailureContext(current, () => {
    if (values.length > 4096) throw new ExecutionBudgetError("Expanded argument list exceeds 4096 values");
    return continuation(values, current);
  });
}

function needsContinuation(value: Any): boolean {
  return isExecutionBoundary(value) || isForkedCompletion(value) || isThrownValue(value) || isReturnValue(value);
}

export const CallExpressionResolver: ASTResolver<ESTree.CallExpression> = (ast, context) => {
  const call = (callee: Any, afterCallee: TExecutionContext, receiver?: Any) =>
    withArguments(ast.arguments, afterCallee, (args, afterArgs) => invoke(callee, args, afterArgs, receiver,
      ast.callee.type === "Identifier" && ast.callee.name === "eval", ast));
  if (ast.callee.type === "MemberExpression") {
    return withMemberRead(ast.callee, context, call);
  }
  return bindNormal(evaluate(ast.callee, context), (callee, after) => call(callee, after));
};

export function invoke(callee: Any, args: Any[], context: TExecutionContext, receiver?: Any, directEval = false,
  call?: ESTree.CallExpression): BranchResult {
  const receiverChoice = receiver && choiceOf(receiver);
  if (receiverChoice) return evaluateBranches(receiverChoice.condition, context,
    branch => invoke(callee, args, branch, receiverChoice.consequent, directEval, call),
    branch => invoke(callee, args, branch, receiverChoice.alternate, directEval, call));
  const choice = choiceOf(callee);
  if (choice) return evaluateBranches(choice.condition, context,
    branch => invoke(choice.consequent, args, branch, receiver, directEval, call),
    branch => invoke(choice.alternate, args, branch, receiver, directEval, call));
  if (isSymbolOperand(callee)) return symbolTypeError(context);
  const binding = unsafeCast<FunctionBinding>(callee);
  if (!binding.function && isOpaqueReference(callee)) {
    return [ThrownValue(createError("TypeError", ESString())), context];
  }
  if (!binding.function) throw new UnsupportedAnalysisError("Value is not callable");
  if (context.value.interceptCall) {
    const intercepted = context.value.interceptCall(callee, args, context, receiver);
    if (intercepted) return intercepted;
  } else {
    const summarized = summarizeCall(callee, args, context);
    if (summarized) return summarized;
  }
  const self = receiver === undefined ? Undefined : receiver;
  const dispatch = setCurrentThisValue(context, self);
  startSourceCall(dispatch, callee, call);
  const result = callee === evalFn ? evaluateEval(args, context, directEval) :
    evaluateThrowableIterator(binding.function.implementation(self, args, dispatch));
  return mapCompletions(result, (value, after) => tuple(value, setCurrentThisValue(after, context.value.thisValue)));
}

// Mixed choices can select a Symbol. Homogeneous numbers retain their
// aggregate symbolic order facts and do not need effectful splitting.
function withNumericOperand(value: Any, context: TExecutionContext,
  next: (operand: Any, branch: TExecutionContext) => BranchResult): BranchResult {
  return isChoice(value) && hasSymbolAlternative(value) ? withMemberChoices(value, context, next) : next(value, context);
}

function resolveBinary(operator: string, left: Any, right: Any, context: TExecutionContext): BranchResult {
  const bitwise = BitwiseOperatorResolvers.get(operator);
  if (bitwise) return bitwise(left, right, context);
  const apply = (a: Any, b: Any, branch: TExecutionContext): BranchResult => {
    const effectful = EffectfulBinaryOperatorResolvers.get(operator);
    if (effectful) return effectful(a, b, branch);
    const resolver = BinaryOperatorResolvers.get(operator);
    if (!resolver && (a !== left || b !== right)) {
      throw new UnsupportedAnalysisError("Unimplemented binary operation " + operator + " on a selected operand");
    }
    assert(resolver, `Binary operator resolver for ${operator} hasn't been implemented yet`);
    return tuple(resolver!(a, b, branch), branch);
  };
  if (!numericOperators.has(operator)) return apply(left, right, context);
  return withNumericOperand(left, context, (a, after) =>
    withNumericOperand(right, after, (b, branch) =>
      symbolBinaryFailure(operator, a, b, branch) || apply(a, b, branch)));
}

export const BinaryExpressionResolver: ASTResolver<ESTree.BinaryExpression> = (ast, context) =>
  bindNormal(evaluate(ast.left, context), (left, afterLeft) =>
    bindNormal(evaluate(ast.right, afterLeft), (right, afterRight) =>
      resolveBinary(ast.operator, left, right, afterRight)));

export const ProgramResolver: ASTResolver<ESTree.Program> = (ast, context) => {
  const statements = unsafeCast<ESTree.Statement[]>(ast.body);
  const initial = setCurrentThisValue(ExecutionContext({
    ...context.value, stderr: "", uncaught: undefined, strict: hasUseStrict(statements)
  }), context.value.global);
  const error = globalDeclarationError(statements, initial);
  const result: BranchResult = error ? tuple(error, initial) :
    evaluateStatements(statements, instantiateDeclarations(statements, initial, true));
  // The first tuple item exposes normal, thrown, or forked completion. Legacy
  // diagnostics remain available for an unconditional throw, and on each leaf
  // of a mixed outcome; the merged context cannot claim a single error.
  return mapCompletions(result, (completion, after) => {
    if (!isThrownValue(completion)) return tuple(Undefined, after);
    const thrown = completion.value;
    const message = isUndefined(thrown) ? "undefined" : isESNull(thrown) ? "null" :
      (isESNumber(thrown) || isESString(thrown) || isESBoolean(thrown)) &&
      thrown.value !== undefined ? String(thrown.value) : "Uncaught symbolic or object value";
    return tuple(completion, ExecutionContext({ ...after.value, stderr: message, uncaught: thrown }));
  });
};

export const BlockStatementResolver: ASTResolver<ESTree.BlockStatement> = (ast, context, captureValue) => {
  const local = instantiateDeclarations(ast.body, enterEnvironment(context, "block"), false);
  return mapCompletions(evaluateStatements(ast.body, local, captureValue), (value, after) =>
    tuple(value, setEnvironment(after, context.value.environment)));
};

export const AssignmentExpressionResolver: ASTResolver<ESTree.AssignmentExpression> = (ast, context) => {
  if (ast.operator === "+=" || BitwiseOperatorResolvers.has(ast.operator.slice(0, -1))) {
    const operator = ast.operator.slice(0, -1);
    const operation = ast.operator === "+=" ? "Addition assignment" : ast.operator + " assignment";
    const computeAndWrite = (old: Any, afterRead: TExecutionContext,
      write: (value: Any, after: TExecutionContext) => BranchResult): BranchResult =>
      bindNormal(evaluate(ast.right, afterRead), (right, afterRight) =>
        bindNormal(resolveBinary(operator, old, right, afterRight), (result, afterOperation) =>
          bindNormal(write(result, afterOperation), (_written, afterWrite) => tuple(result, afterWrite))));
    if (ast.left.type === "MemberExpression") {
      return withMemberOperands(ast.left, context, (object, key, afterReference) =>
        withValue(object, afterReference, (receiver, branch) => {
          if (isUndefined(receiver) || isESNull(receiver)) {
            return tuple(ThrownValue(createError("TypeError", ESString())), branch);
          }
          if (isESNumber(key) && key.value === undefined && getSymbolicArrayShape(receiver, branch)) {
            return bindNormal(readSymbolicMember(receiver, key, branch), (old, afterRead) =>
              computeAndWrite(old, afterRead, (result, after) => assignSymbolicMember(receiver, key, result, after)));
          }
          // GetValue updates [[ReferencedName]]. PutValue reuses that key
          // even if evaluating the right operand changed its source object.
          // https://tc39.es/ecma262/2025/multipage/ecmascript-data-types-and-values.html#sec-getvalue
          return bindNormal(propertyKey(key, branch, operation), (converted, current) =>
            withValue(converted, current, (name, ready) => {
              if (!isESString(name) || typeof name.value !== "string") {
                throw new UnsupportedAnalysisError(operation + " requires a concrete property key");
              }
              const target = name.value;
              return bindNormal(readMember(receiver, target, ready, { operation }), (old, afterRead) =>
                computeAndWrite(old, afterRead, (result, after) => assignMember(receiver, target, result, after)));
            }));
        }));
    }
    assert(ast.left.type === "Identifier", "Destructured assignment is not yet supported");
    const name = (ast.left as ESTree.Identifier).name;
    const reference = bindingReference(context, name);
    return bindNormal(readBinding(context, name), (old, afterRead) =>
      computeAndWrite(old, afterRead, (result, after) => assignBinding(after, name, result, reference)));
  }
  assert(ast.operator === "=", "Compound assignment is not yet supported");
  if (ast.left.type === "MemberExpression") {
    return withMemberReference(ast.left, context, (object, name, afterReference) =>
      bindNormal(evaluate(ast.right, afterReference), (value, afterRight) => assignMember(object, name, value, afterRight)),
      (object, index, afterReference) => bindNormal(evaluate(ast.right, afterReference),
        (value, afterRight) => assignSymbolicMember(object, index, value, afterRight)));
  }
  assert(ast.left.type === "Identifier", "Destructured assignment is not yet supported");
  const name = (ast.left as ESTree.Identifier).name;
  const reference = bindingReference(context, name);
  // A parenthesized left side is not an IdentifierRef for name inference.
  // Cherow removes parentheses but locates them on the assignment itself.
  const start = ast.loc && ast.loc.start, left = ast.left.loc && ast.left.loc.start;
  if (anonymousDefinition(ast.right) && (!start || !left)) {
    throw new UnsupportedAnalysisError("Function name inference needs assignment source locations");
  }
  const result = start && left && start.line === left.line && start.column === left.column
    ? evaluateNamed(ast.right, name, context) : evaluate(ast.right, context);
  return bindNormal(result, (value, after) => assignBinding(after, name, value, reference));
};

function assignSymbolicMember(object: Any, index: TESNumber, assigned: Any,
  context: TExecutionContext): BranchResult {
  const choice = choiceOf(object);
  if (choice) return evaluateBranches(choice.condition, context,
    branch => assignSymbolicMember(choice.consequent, index, assigned, branch),
    branch => assignSymbolicMember(choice.alternate, index, assigned, branch));
  if (!getSymbolicArrayShape(object, context)) {
    throw new UnsupportedAnalysisError("Symbolic computed stores require a verified dense array receiver");
  }
  return assignSymbolicArray(object, index, assigned, context);
}

export function assignMember(object: Any, name: string, assigned: Any, context: TExecutionContext): BranchResult {
  const choice = choiceOf(object);
  if (choice) return evaluateBranches(choice.condition, context,
    branch => assignMember(choice.consequent, name, assigned, branch),
    branch => assignMember(choice.alternate, name, assigned, branch));
  if (getSymbolicArrayShape(object, context)) return assignSymbolicArray(object, name, assigned, context);
  if (isArray(object) && name === "length" && choiceOf(assigned)) {
    return withMemberChoices(assigned, context,
      (length, branch) => assignMember(object, name, length, branch));
  }
  if (isArray(object) && name === "length" && isSymbolOperand(assigned)) {
    assertOrdinaryArrayWrite(object as ArrayValue);
    return symbolTypeError(context);
  }
  // A joined ordinary array must establish its write model before invoking
  // any receiver hook; unsupported metadata cannot execute a hidden mutation.
  if (isArray(object) && (object as ArrayValue).shape.kind === "elements" &&
      (name === "length" || isArrayIndex(name)) && getArrayElements(object as ArrayValue, context) === undefined) {
    return assignJoinedArray(object as ArrayValue, name, assigned, context);
  }
  const hostWrite = writeHostProperty(object, name, assigned, context);
  if (hostWrite) return hostWrite;
  const callee = name === "callee" && calleeAccessor(object);
  if (callee) {
    // Pinned Node ignores a sloppy write despite the exposed throwing
    // setter. Preserve the evaluated RHS until that difference is modeled.
    if (!context.value.strict) return withAnalysisFailureContext(context, () => {
      throw new UnsupportedAnalysisError("Sloppy assignment to unmapped arguments.callee");
    });
    return invoke(callee, [assigned], context, object);
  }
  const unmodeledWrites = (object as WithProperties).unmodeledPropertyWrites;
  if ((object as WithProperties).ownPropertyModel === "host-data" ||
      (unmodeledWrites && unmodeledWrites.includes(name))) {
    throw unsupportedPropertyError(object, `Unmodeled host property write '${name}'`);
  }
  const access = (object as WithProperties).propertyAccess;
  const exotic = access && access.write(name, assigned, context);
  if (exotic) return exotic;
  assertModeledProperty(object, name, getProperties(unsafeCast<WithProperties>(object), context), undefined, true);
  assert(!(isESNumber(object) || isESString(object) || isESBoolean(object)),
    "Property assignment on primitive values is not yet supported");
  assert(!getSymbolicArrayShape(object, context), "Writes to symbolic array snapshots are not yet supported");
  if (isArray(object) && (name === "length" || isArrayIndex(name))) {
    const array = unsafeCast<TArray<Any>>(object);
    const current = getArrayElements(array, context);
    if (!current) return assignJoinedArray(array as ArrayValue, name, assigned, context);
    // Do not materialize a vector for a sparse jump. A length near 2^32
    // contains only as many own keys as the program actually stored.
    const requested = name !== "length" ? Number(name) + 1 :
      isESNumber(assigned) && typeof assigned.value === "number" ? assigned.value : 0;
    if (current.length > maxArrayVectorLength || requested > maxArrayVectorLength) {
      return assignJoinedArray(array as ArrayValue, name, assigned, context);
    }
    const elements = current.slice();
    if (name === "length") {
      if (!(isESNumber(assigned) && typeof assigned.value === "number" &&
        Number.isInteger(assigned.value) && assigned.value >= 0 && assigned.value < 0x100000000))
        throw new UnsupportedAnalysisError("Array length requires a concrete valid length");
      elements.length = unsafeCast<number>(unsafeCast<TESNumber>(assigned).value);
    } else elements[Number(name)] = assigned;
    return tuple(assigned, writeArrayElements(array, elements, context));
  }
  const receiver = unsafeCast<WithProperties>(object);
  const write = (after: TExecutionContext): BranchResult =>
    tuple(assigned, writeProperty(receiver, name, assigned, after));
  return withDataWrite(receiver, name, assigned, context, branch =>
    name === "__proto__" ? withoutPrototypeSetter(object, branch, write) : write(branch));
}

function assertModeledProperty(object: Any, name: string, properties: { [name: string]: Any }, operation?: string, write = false): void {
  const reason = (object as WithProperties).unknownProperties;
  const inherited = (object as WithProperties).modeledInheritedProperties || [];
  if (reason && !inherited.includes(name) && !hasOrdinaryName(object as WithProperties, name, write) && !Object.prototype.hasOwnProperty.call(properties, name)) {
    if (operation) throw new UnsupportedAnalysisError(operation + ` has an unmodeled host property '${name}': ${reason}`);
    throw unsupportedPropertyError(object, `Unmodeled host property '${name}': ${reason}`);
  }
}

export const ReturnStatementResolver: ASTResolver<ESTree.ReturnStatement> = (ast, context) =>
  ast.argument === null ? tuple(ReturnValue(Undefined), context) :
    bindNormal(evaluate(ast.argument, context), (value, after) => tuple(ReturnValue(value), after));

export const ThisExpressionResolver: ASTResolver<ESTree.ThisExpression> = (_ast, context) =>
  tuple(context.value.thisValue, context);

// The same selected key supplies the property and an anonymous function's
// name. Never stringify an unresolved key or reevaluate its expression.
function objectLiteralKey(value: Any, context: TExecutionContext): string {
  return withAnalysisFailureContext(context, () => {
    if (isESString(value) && typeof value.value === "string") return value.value;
    if (isESNumber(value) && typeof value.value === "number") return String(value.value);
    throw new UnsupportedAnalysisError("Computed object keys require a concrete string or number");
  });
}

function evaluatePropertyValue(property: ESTree.Property, name: string, context: TExecutionContext): BranchResult {
  // The parser represents concise methods using a FunctionExpression too.
  if (property.method && property.value && property.value.type === "FunctionExpression") {
    requireOrdinaryFunctionKind(property.value);
  }
  const result = evaluateNamed(property.value!, name, context);
  if (!property.method) return result;
  // Concise methods have normal dynamic receivers but no [[Construct]].
  // The expression produces a fresh function on each object evaluation.
  return bindNormal(result, (method, after) => tuple(withoutConstruct(method as WithProperties), after));
}

export const ObjectExpressionResolver: ASTResolver<ESTree.ObjectExpression> = (ast, context) => {
  const build = (target: WithProperties, index: number, current: TExecutionContext): BranchResult => {
    let after = current;
    for (let position = index; position < ast.properties.length; position++) {
      const property = ast.properties[position];
      const next = position + 1;
      if (property.type === "SpreadElement") {
        return bindNormal(evaluate(property.argument, after), (source, afterSource) =>
          bindNormal(copyDataProperties(target, source, afterSource), (_unused, afterCopy) => build(target, next, afterCopy)));
      }
      assert(property.type === "Property" && property.kind === "init", "Object literal accessors are not yet supported");
      const entry = property as ESTree.Property;
      let name: string;
      if (entry.computed) {
        const key = evaluate(entry.key, after);
        if (needsContinuation(key[0]) || choiceOf(key[0])) {
          const written = bindNormal(key, (value, afterKey) =>
            withMemberChoices(value, afterKey, (selected, branch) => {
              const selectedName = objectLiteralKey(selected, branch);
              return bindNormal(evaluatePropertyValue(entry, selectedName, branch), (item, afterValue) =>
                tuple(Undefined, writeProperty(target, selectedName, item, afterValue)));
            }));
          if (needsContinuation(written[0])) return bindNormal(written, (_value, ready) => build(target, next, ready));
          after = written[1];
          continue;
        }
        name = objectLiteralKey(key[0], key[1]);
        after = key[1];
      } else name = staticPropertyName(entry.key, after);
      if (!entry.computed && !entry.method && !entry.shorthand && name === "__proto__") {
        // PropertyDefinitionEvaluation evaluates the RHS without inferring
        // a function name. Primitive values other than null are ignored.
        return bindNormal(evaluate(entry.value!, after), (rhs, ready) =>
          withAnalysisFailureContext(ready, () => withMemberChoices(rhs, ready, (parent, branch) => {
            if (isUndefined(parent) || isESBoolean(parent) || isESNumber(parent) || isESString(parent) ||
                symbolDescription(parent) !== undefined) return build(target, next, branch);
            if (!isESNull(parent) && !ordinaryPrototype(parent)) {
              throw new UnsupportedAnalysisError("Object literal requires a null or ordinary prototype");
            }
            checkCreationChain(parent, branch, true);
            // The partial object has not escaped. Give each path its own
            // identity and move its prior slots without replaying expressions
            // or destroying conditional key order and presence.
            const selected = Object.assign(ESObject(), { prototype: parent });
            const prior = branch.value.heap && branch.value.heap.get(target);
            if (!prior) return build(selected, next, branch);
            const heap = new Map(branch.value.heap || []);
            heap.delete(target);
            heap.set(selected, prior);
            return build(selected, next, ExecutionContext({ ...branch.value, heap }));
          })));
      }
      const value = evaluatePropertyValue(entry, name, after);
      if (needsContinuation(value[0])) return bindNormal(value, (item, afterValue) =>
        build(target, next, writeProperty(target, name, item, afterValue)));
      after = writeProperty(target, name, value[0], value[1]);
    }
    return tuple(target, after);
  };
  return build(ESObject(), 0, context);
};

export const ArrayExpressionResolver: ASTResolver<ESTree.ArrayExpression> = (ast, context) => {
  const build = (index: number, elements: Any[], current: TExecutionContext): BranchResult => {
    let accumulated = elements;
    let after = current;
    for (let position = index; position < ast.elements.length; position++) {
      const element = ast.elements[position];
      if (element === null) {
        const sparse = accumulated.slice();
        sparse.length++;
        accumulated = sparse;
        continue;
      }
      const result = evaluate(element, after);
      if (needsContinuation(result[0])) {
        const prior = accumulated;
        const next = position + 1;
        return bindNormal(result, (value, nextContext) => build(next, prior.concat([value]), nextContext));
      }
      accumulated = accumulated.concat([result[0]]);
      after = result[1];
    }
    return tuple(ESArray(accumulated, "elements"), after);
  };
  return build(0, [], context);
};

export const ConditionalExpressionResolver: ASTResolver<ESTree.ConditionalExpression> = (ast, context) =>
  bindNormal(evaluate(ast.test, context), (test, afterTest) =>
    evaluateBranches(coerceToBoolean(test, afterTest.value.knowledge), afterTest,
      branch => evaluate(ast.consequent, branch), branch => evaluate(ast.alternate, branch)));

export const FunctionExpressionResolver: ASTResolver<ESTree.FunctionExpression> = (ast, context) => {
  if ((ast.async || ast.generator) && !ast.params.length && !ast.body.body.length) {
    const name = ast.id ? identifierName(ast.id) : "";
    return tuple(ast.generator ? createEmptyGeneratorFunction(name, !!ast.async) : createEmptyAsyncFunction(name), context);
  }
  if (!ast.id) return tuple(createFunction(ast.body.body, ast.params, context, ast), context);
  const name = identifierName(ast.id);
  let local = declareBinding(enterEnvironment(context, "named-function"), name, "name");
  const fn = createFunction(ast.body.body, ast.params, local, ast);
  local = initializeBinding(local, name, fn);
  return tuple(fn, setEnvironment(local, context.value.environment));
};

export const ArrowFunctionExpressionResolver: ASTResolver<ESTree.ArrowFunctionExpression> = (ast, context) => {
  // An expression body is an implicit return, never a directive prologue.
  // Its expression retains the original source location for evaluation errors.
  const statements: ESTree.Statement[] = ast.body.type === "BlockStatement"
    ? ast.body.body : [{ type: "ReturnStatement", argument: ast.body, loc: ast.body.loc }];
  return tuple(createFunction(statements, ast.params, context, { ...ast, arrow: true }), context);
};

export const ExpressionStatementResolver: ASTResolver<ESTree.ExpressionStatement> = (ast, context, captureValue) =>
  captureValue ? evaluate(ast.expression, context) :
    bindNormal(evaluate(ast.expression, context), (_value, after) => tuple(Undefined, after));

// The comma operator evaluates every operand left to right, discards each
// value except the last, and completes with the last operand's value.
export const SequenceExpressionResolver: ASTResolver<ESTree.SequenceExpression> = (ast, context) => {
  if (ast.expressions.length > 64) throw new ExecutionBudgetError("Sequence expression exceeds 64 operands");
  const visit = (index: number, current: TExecutionContext): BranchResult =>
    bindNormal(evaluate(ast.expressions[index], current), (value, after) =>
      index === ast.expressions.length - 1 ? tuple(value, after) : visit(index + 1, after));
  return visit(0, context);
};

export const VariableDeclarationResolver: ASTResolver<ESTree.VariableDeclaration> = (ast, context) => {
  const declare = (index: number, current: TExecutionContext): BranchResult => {
    let after = current;
    for (let position = index; position < ast.declarations.length; position++) {
      const declaration = ast.declarations[position];
      if (declaration.id.type !== "Identifier") {
        if (!declaration.init) throw new Error("Binding patterns require an initializer");
        const next = position + 1;
        return bindNormal(evaluate(declaration.init, after), (value, afterValue) =>
          bindNormal(initializeBindingPattern(declaration.id, value, ast.kind, afterValue),
            (_ignored, afterBinding) => declare(next, afterBinding)));
      }
      const name = identifierName(declaration.id);
      if (!declaration.init) {
        if (ast.kind !== "var") after = initializeBinding(after, name, Undefined);
        continue;
      }
      const reference = bindingReference(after, name);
      const result = evaluateNamed(declaration.init, name, after);
      const next = position + 1;
      if (needsContinuation(result[0])) return bindNormal(result, (value, nextContext) => ast.kind === "var"
        ? bindNormal(assignBinding(nextContext, name, value, reference), (_assigned, afterAssignment) => declare(next, afterAssignment))
        : declare(next, initializeBinding(nextContext, name, value)));
      if (ast.kind === "var") {
        const assigned = assignBinding(result[1], name, result[0], reference);
        if (needsContinuation(assigned[0])) return bindNormal(assigned, (_value, afterAssignment) => declare(next, afterAssignment));
        after = assigned[1];
      } else after = initializeBinding(result[1], name, result[0]);
    }
    return tuple(Undefined, after);
  };
  return declare(0, context);
};

export const FunctionDeclarationResolver: ASTResolver<ESTree.FunctionDeclaration> = (_ast, context) =>
  // Function declarations were initialized when their scope was entered.
  tuple(Undefined, context);

export const IfStatementResolver: ASTResolver<ESTree.IfStatement> = (ast, context, captureValue) =>
  bindNormal(evaluate(ast.test, context), (test, afterTest) =>
    evaluateBranches(coerceToBoolean(test, afterTest.value.knowledge), afterTest,
      branch => evaluate(ast.consequent, branch, captureValue),
      branch => ast.alternate ? evaluate(ast.alternate, branch, captureValue) : tuple(Undefined, branch)));

export const EmptyStatementResolver: ASTResolver<ESTree.EmptyStatement> = (_ast, context) => tuple(Undefined, context);

export const NewExpressionResolver: ASTResolver<ESTree.NewExpression> = (ast, context) =>
  bindNormal(evaluate(ast.callee, context), (callee, afterCallee) =>
    withArguments(ast.arguments, afterCallee, (args, afterArgs) => createNewObjectFromConstructor(callee, args, afterArgs)));

export const LogicalExpressionResolver: ASTResolver<ESTree.LogicalExpression> = (ast, context) => {
  const resolver = LogicalOperatorResolvers.get(ast.operator);
  assert(resolver, `Logical operator for ${ast.operator} has not been implemented yet`);
  return resolver!(ast.left, ast.right, context);
};

export const TryStatementResolver: ASTResolver<ESTree.TryStatement> = (ast, context, captureValue) => {
  const handled = mapCompletions(evaluate(ast.block, context, captureValue), (value, afterTry) => {
    if (!isThrownValue(value) || !ast.handler) return tuple(value, afterTry);
    const handler = ast.handler;
    assert(!handler.param || handler.param.type === "Identifier", "Destructured catch bindings are not yet supported");
    let local = enterEnvironment(afterTry, "block");
    if (handler.param) local = declareBinding(local, identifierName(handler.param), "catch", true, value.value);
    return mapCompletions(evaluate(handler.body, local, captureValue), (caught, afterCatch) =>
      tuple(caught, setEnvironment(afterCatch, afterTry.value.environment)));
  });
  if (!ast.finalizer) return handled;
  return mapCompletions(handled, (prior, afterTry) =>
    mapCompletions(evaluate(ast.finalizer!, afterTry), (final, afterFinally) =>
      // A finalizer jump (return, throw, break or continue) replaces the prior
      // completion; a normal finalizer preserves it. Stopped execution never
      // runs the finalizer: mapCompletions skips boundary leaves, so analysis
      // boundaries retain their unfinished context without guest cleanup.
      tuple(isReturnValue(final) || isThrownValue(final) ||
        isBreakValue(final) || isContinueValue(final) ? final : prior, afterFinally)));
};

export const ThrowStatementResolver: ASTResolver<ESTree.ThrowStatement> = (ast, context) =>
  bindNormal(evaluate(ast.argument, context), (value, after) => tuple(ThrownValue(value), after));

export const DoWhileStatementResolver: ASTResolver<ESTree.DoWhileStatement> = () => {
  throw new Error("Do-while evaluation is not yet supported");
};

export const BreakStatementResolver: ASTResolver<ESTree.BreakStatement> = (ast, context) => {
  // Labels stay an honest unsupported boundary: the LabeledStatement guard
  // rejects labeled loops before any labeled jump can evaluate.
  if (ast.label) throw new UnsupportedAnalysisError("Labeled break statements are not yet supported");
  return tuple(BreakValue(), context);
};

export const ContinueStatementResolver: ASTResolver<ESTree.ContinueStatement> = (ast, context) => {
  if (ast.label) throw new UnsupportedAnalysisError("Labeled continue statements are not yet supported");
  return tuple(ContinueValue(), context);
};

export const ForStatementResolver: ASTResolver<ESTree.ForStatement> = (ast, context, captureValue) =>
  evaluateTestLoop(ast, context, captureValue);

export const WhileStatementResolver: ASTResolver<ESTree.WhileStatement> = (ast, context, captureValue) =>
  evaluateTestLoop(ast, context, captureValue);

export const ForInStatementResolver: ASTResolver<ESTree.ForInStatement> = (ast, context, captureValue) =>
  evaluateForInStatement(ast, context, captureValue);

export const UpdateExpressionResolver: ASTResolver<ESTree.UpdateExpression> = (ast, context) => {
  if (ast.argument.type !== "Identifier") return unimplemented();
  const name = ast.argument.name;
  const reference = bindingReference(context, name);
  return bindNormal(evaluate(ast.argument, context), (input, after) =>
    withNumericOperand(input, after, (value, afterRead) => {
      if (isSymbolOperand(value)) return symbolTypeError(afterRead);
      if (!isESNumber(value)) throw new UnsupportedAnalysisError("Update of non-numeric values is not yet supported");
      const updated = (ast.operator === "++" ? plus : minus)(value, ESNumber(1), afterRead);
      return bindNormal(assignBinding(afterRead, name, updated, reference), (_assigned, afterWrite) =>
        tuple(ast.prefix ? updated : value, afterWrite));
    }));
};

export const UnaryExpressionResolver: ASTResolver<ESTree.UnaryExpression> = (ast, context) => {
  if (ast.operator === "delete" && ast.argument.type === "MemberExpression") {
    // Evaluate the key expression even on a nullish base, but perform
    // ToPropertyKey only after RequireObjectCoercible. Never GetValue on
    // the target itself (which could cause an observable host read).
    const member = ast.argument;
    return bindNormal(evaluate(member.object, context), (base, afterBase) => {
      const remove = (raw: Any, afterKey: TExecutionContext): BranchResult =>
        withMemberChoices(base, afterKey, (object, branch) => {
          if (isESNull(object) || isUndefined(object)) {
            return [ThrownValue(createError("TypeError", ESString("Cannot convert undefined or null to object"))), branch];
          }
          return bindNormal(propertyKey(raw, branch, "delete"), (key, ready) =>
            withValue(key, ready, (name, current) => {
              if (!isESString(name) || typeof name.value !== "string") {
                throw new UnsupportedAnalysisError("Member delete requires a concrete property key");
              }
              return deleteHostProperty(object, name.value, current) || deleteMember(object, name.value, current);
            }));
        });
      return member.computed ? bindNormal(evaluate(member.property, afterBase), remove)
        : remove(ESString(unsafeCast<ESTree.Identifier>(member.property).name), afterBase);
    });
  }
  if (ast.operator === "typeof" && ast.argument.type === "Identifier") {
    return evaluateBranches(hasBinding(context, ast.argument.name), context,
      branch => bindNormal(evaluate(ast.argument, branch), (argument, after) =>
        UnaryOperatorResolvers.get("typeof")!(argument, after)),
      branch => tuple(ESString("undefined"), branch));
  }
  const apply = (value: Any, after: TExecutionContext): BranchResult => {
    const resolver = UnaryOperatorResolvers.get(ast.operator);
    const effectful = EffectfulUnaryOperatorResolvers.get(ast.operator);
    if (effectful) return effectful(value, after);
    assert(resolver, `Unary operator resolver for ${ast.operator} hasn't been implemented yet`);
    return resolver!(value, after);
  };
  return bindNormal(evaluate(ast.argument, context), (value, after) =>
    ["+", "-", "~"].includes(ast.operator) ? withNumericOperand(value, after, (input, branch) =>
      isSymbolOperand(input) ? symbolTypeError(branch) : apply(input, branch)) : apply(value, after));
};

export const ASTResolvers = new Map<string, ASTResolver<any>>([
  ["Literal", LiteralResolver], ["Identifier", IdentifierResolver],
  ["TemplateLiteral", TemplateLiteralResolver],
  ["MemberExpression", MemberExpressionResolver], ["CallExpression", CallExpressionResolver],
  ["BinaryExpression", BinaryExpressionResolver], ["Program", ProgramResolver],
  ["AssignmentExpression", AssignmentExpressionResolver], ["ReturnStatement", ReturnStatementResolver],
  ["ThisExpression", ThisExpressionResolver], ["ObjectExpression", ObjectExpressionResolver],
  ["ArrayExpression", ArrayExpressionResolver], ["ConditionalExpression", ConditionalExpressionResolver],
  ["FunctionExpression", FunctionExpressionResolver], ["ExpressionStatement", ExpressionStatementResolver],
  ["ArrowFunctionExpression", ArrowFunctionExpressionResolver],
  ["VariableDeclaration", VariableDeclarationResolver], ["FunctionDeclaration", FunctionDeclarationResolver],
  ["SwitchStatement", evaluateSwitch], ["IfStatement", IfStatementResolver], ["EmptyStatement", EmptyStatementResolver],
  ["BlockStatement", BlockStatementResolver], ["NewExpression", NewExpressionResolver],
  ["LogicalExpression", LogicalExpressionResolver], ["TryStatement", TryStatementResolver],
  ["ThrowStatement", ThrowStatementResolver], ["DoWhileStatement", DoWhileStatementResolver],
  ["WhileStatement", WhileStatementResolver], ["ForStatement", ForStatementResolver],
  ["ForInStatement", ForInStatementResolver], ["BreakStatement", BreakStatementResolver],
  ["ContinueStatement", ContinueStatementResolver],
  ["UpdateExpression", UpdateExpressionResolver], ["UnaryExpression", UnaryExpressionResolver],
  ["SequenceExpression", SequenceExpressionResolver]
]);
