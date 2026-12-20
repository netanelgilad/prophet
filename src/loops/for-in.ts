import { getFunctionPrototype } from "../Function/prototype";
import { functionDefinition, initialFunctionKeys } from "../Function/definition";
import { isOpaqueReference, opaqueStrings } from "../execution-context/opaque-reference";
import { loopCompletion } from "./completion";
import { ESTree } from "cherow";
import { evaluate, mapCompletions, bindNormal } from "../evaluate";
import { mergeBranchResults, BranchResult, evaluateBranches } from "../execution-context/branches";
import { ExecutionBoundary, ForkedCompletion, isExecutionBoundary, isForkedCompletion } from "../execution-context/Completion";
import {
  UnsupportedAnalysisError, ExecutionBudgetError, analysisFailureContext
} from "../execution-context/analysis-failure";
import {
  TExecutionContext, ExecutionContext, enterEnvironment, setEnvironment, declareBinding
} from "../execution-context/ExecutionContext";
import { assignBinding, bindingReference, declareVar } from "../execution-context/bindings";
import { getPropertyKeys, ownPropertyPresence } from "../execution-context/Heap";
import { withEnumerableOwnProperties, withKeyOrder } from "../Object/enumeration";
import { withValue } from "../conversion/toString";
import { sloppyBoxPrototypes } from "../Function/boxing";
import { getStringPrototype } from "../string/String";
import { getObjectPrototype, prototypeOf } from "../Object/prototype";
import { ESBoolean } from "../boolean/ESBoolean";
import { ESString } from "../string/String";
import { withMemberReference, assignMember } from "../ASTResolvers";
import {
  Any, TESBoolean, Undefined, WithProperties, isESNull, isUndefined,
  isReturnValue, isThrownValue, isBreakValue, isContinueValue, isESString
} from "../types";
import { tuple } from "@deaven/tuple";

// Bounded ordinary ForInStatement following the ECMA ForIn/OfHeadEvaluation
// (EnumerateObjectProperties) and ForInOfBodyEvaluation algorithms (unlabeled
// break/continue only):
// https://tc39.es/ecma262/multipage/ecmascript-language-statements-and-declarations.html#sec-for-in-and-for-of-statements
//
// The head expression runs once. Nullish heads complete with no iterations;
// strings contribute their UTF-16 indices; other primitives contribute none.
// The key list is a snapshot of the enumerable string keys of the object and
// its prototype chain, own keys before inherited, first occurrence winning
// (shadowed inherited keys are skipped), integer indices before insertion
// order inside each holder (the PropertyKeys model already orders so). Only
// the complete ordinary data own-property domain enumerates; unmodeled
// descriptors or unknown keys stop as typed boundaries, never empty sets.
// The VM's Object.prototype contributes no enumerable keys natively, so the
// walk ends at it; objects with no internal link end the chain too.
//
// Visits follow the pinned native mutation semantics: the snapshot fixes
// which keys can be visited, so keys added during iteration are never
// visited; before each visit the key's presence is re-resolved along the
// current chain, so a key deleted before its visit is skipped while an
// inherited key revealed by deleting a shadowing own key is visited, and a
// deleted-then-readded key is visited (all pinned against Node 24.21.0).
//
// let/const heads get a fresh binding per iteration in its own environment,
// so closures capture distinct cells (pinned); var heads share one hoisted
// binding; identifier and member-expression heads assign through the shared
// binding/member machinery. Host work is bounded like the ForStatement
// driver: a per-path body-entry budget and a shared step cap, each retaining
// the actual unfinished context as a typed budget boundary. Statement
// completion values keep the residual (loops complete with Undefined); full
// eval-value semantics remain out of scope under LANG-003.
const maximumForInIterations = 1024;
const maximumForInSteps = 8192;
function enumerationPrototype(value: Any, context: TExecutionContext): Any {
  const kind = (value as {type: string}).type;
  return kind === "number" ? sloppyBoxPrototypes.number! : kind === "boolean" ? sloppyBoxPrototypes.boolean! : prototypeOf(value, context);
}

function budgetBoundary(message: string): ExecutionBoundary {
  return { type: "ExecutionBoundary", kind: "budget", message, frames: [], pendingStatements: [] };
}

type Phase = "bind" | "body";

type Frontier =
  | { kind: "fork"; condition: TESBoolean; base: TExecutionContext; consequent: Frontier; alternate: Frontier }
  | { kind: "active"; phase: Phase; head: Any; keys: ReadonlyArray<string>; index: number; context: TExecutionContext }
  | { kind: "done"; result: BranchResult };

// Re-resolve whether a snapshot key is still present along the chain: the
// first current holder wins, exactly the shadowing walk the snapshot used.
function presenceInChain(head: Any, key: string, context: TExecutionContext): BranchResult {
  if (isUndefined(head) || isESNull(head)) return tuple(ESBoolean(false), context);
  if (isESString(head)) {
    if (typeof head.value !== "string") throw new UnsupportedAnalysisError(
      "For-in presence checks on an unknown string are not yet supported");
    const index = Number(key);
    if (Number.isInteger(index) && index >= 0 && index < head.value.length) return tuple(ESBoolean(true), context);
    return presenceInChain(prototypeOf(head, context), key, context);
  }
  const object = head as WithProperties;
  return evaluateBranches(ownPropertyPresence(object, key, context), context,
    present => tuple(ESBoolean(true), present),
    absent => {
      const prototype = enumerationPrototype(object, absent);
      if (prototype === undefined || isESNull(prototype)) {
        return tuple(ESBoolean(false), absent);
      }
      return withValue(prototype, absent, (parent, after) => presenceInChain(parent, key, after));
    });
}

// Source functions have only hidden initial own names. Ordinary, strict,
// and arrow functions can differ in which ones exist. No such difference
// matters while both intrinsic ancestors contribute no enumerable keys.
// This is only a for-in certificate, never a complete list of descriptors.
function requireEmptyFunctionChain(value: Any, context: TExecutionContext): void {
  const fn = value as WithProperties;
  const parent = getFunctionPrototype(), root = getObjectPrototype();
  const heap = context.value.heap;
  const expected = initialFunctionKeys(fn);
  function metadata(target: WithProperties, names: string[]) {
    if (isOpaqueReference(target) || "unknownProperties" in target || "propertyAccess" in target ||
        "hostSlots" in target || "unmodeledPrototype" in target || "unmodeledOwnPropertyInspection" in target) return false;
    const wrapper = Object.getOwnPropertyDescriptor(target, "properties");
    if (!wrapper || !wrapper.enumerable || !wrapper.writable || !wrapper.configurable) return false;
    const table = wrapper.value;
    if (!table || typeof table !== "object" || Object.getPrototypeOf(table) !== Object.prototype ||
        Reflect.ownKeys(table).length !== names.length) return false;
    return names.every(name => {
      const slot = Object.getOwnPropertyDescriptor(table, name);
      return !!slot && !!slot.enumerable && !!slot.configurable && !!slot.writable && !!slot.value;
    });
  }
  const parentLink = Object.getOwnPropertyDescriptor(parent, "prototype");
  const rootLink = Object.getOwnPropertyDescriptor(root, "prototype");
  if (!expected || "wellKnownSymbols" in fn ||
      heap && (heap.has(fn) || heap.has(parent) || heap.has(root)) ||
      "prototype" in fn || !parentLink || parentLink.value !== root ||
      !rootLink || !rootLink.value || !isESNull(rootLink.value) ||
      !metadata(fn, expected) ||
      !metadata(parent, ["constructor", "bind", "call", "apply", "toString"]) ||
      !metadata(root, ["constructor", "__proto__", "valueOf", "toString", "hasOwnProperty", "propertyIsEnumerable"])) {
    throw new UnsupportedAnalysisError("For-in requires an unchanged interpreted function and intrinsic prototypes");
  }
}

// Snapshot the chain's enumerable string keys, own before inherited, first
// occurrence winning. The continuation receives the deduplicated key list.
function withChainKeys(head: Any, context: TExecutionContext,
  continuation: (keys: ReadonlyArray<string>, context: TExecutionContext) => BranchResult): BranchResult {
  // Hidden own properties shadow inherited names. A hidden property created
  // by the body does not retroactively remove a key from this snapshot.
  const walk = (current: Any, seen: ReadonlyArray<string>, visible: ReadonlyArray<string>,
    walkContext: TExecutionContext, depth = 0): BranchResult => {
    if (depth > 64) throw new ExecutionBudgetError("For-in prototype depth exceeds 64");
    if (isUndefined(current) || isESNull(current)) return continuation(visible, walkContext);
    if (functionDefinition(current)) {
      requireEmptyFunctionChain(current, walkContext);
      return continuation(visible, walkContext);
    }
    const listed = opaqueStrings(current);
    if (listed) {
      // Registered host exports have no inherited enumerable string keys in
      // the pristine runtime. Never assume this after a prototype mutation.
      const heap = walkContext.value.heap;
      if (heap && (heap.has(current) || heap.has(getObjectPrototype()) || heap.has(getFunctionPrototype()))) {
        throw new UnsupportedAnalysisError("Host enumeration after prototype mutation");
      }
      const merged = visible.concat(listed.filter(key => !seen.includes(key)));
      if (merged.length > 1024) throw new ExecutionBudgetError("For-in key snapshot exceeds 1024 entries");
      return continuation(merged, walkContext);
    }
    if (isESString(current) && typeof current.value === "string" && current.value.length > 1024) throw new ExecutionBudgetError("For-in string snapshot exceeds 1024 entries");
    if ([getObjectPrototype(), getStringPrototype(), sloppyBoxPrototypes.number, sloppyBoxPrototypes.boolean].includes(current as any)) {
      const intrinsic = current as WithProperties;
      return withKeyOrder(getPropertyKeys(intrinsic, walkContext), walkContext, (keys, after) => {
        if (keys.length > 1024 + Object.keys(intrinsic.properties).length) throw new ExecutionBudgetError("For-in intrinsic key snapshot exceeds 1024 added entries");
        const added = keys.filter(key => !Object.prototype.hasOwnProperty.call(intrinsic.properties, key));
        if (seen.length + added.length > 1024) throw new ExecutionBudgetError("For-in key snapshot exceeds 1024 entries");
        const fresh = added.filter(key => !seen.includes(key));
        return walk(prototypeOf(intrinsic, after), seen.concat(fresh), visible.concat(fresh), after, depth + 1);
      });
    }
    return withEnumerableOwnProperties(current, walkContext, (_object, keys, after, all) => {
      if (seen.length + all.length > 1024) throw new ExecutionBudgetError("For-in key snapshot exceeds 1024 entries");
      const merged = visible.concat(keys.filter(key => !seen.includes(key)));
      const prototype = enumerationPrototype(current, after);
      if (prototype === undefined || isESNull(prototype)) return continuation(merged, after);
      return withValue(prototype, after, (parent, ready) =>
        walk(parent, seen.concat(all.filter(key => !seen.includes(key))), merged, ready, depth + 1));
    });
  };
  return walk(head, [], [], context);
}

export function evaluateForInStatement(ast: ESTree.ForInStatement, context: TExecutionContext, captureValue = false): BranchResult {
  const outer = context.value.environment;
  const savedLoopBudget = context.value.loopBudget;
  let sharedSteps = 0;

  // Only single identifier declarations, plain identifiers and member
  // expressions may head the loop; anything else stops before any effect.
  const declaration = ast.left.type === "VariableDeclaration" ? ast.left : undefined;
  let declarationName: string | undefined;
  if (declaration) {
    if (declaration.declarations.length !== 1 || declaration.declarations[0].id.type !== "Identifier" ||
        declaration.declarations[0].init) {
      throw new UnsupportedAnalysisError("For-in declarations require exactly one identifier without an initializer");
    }
    declarationName = declaration.declarations[0].id.name;
  } else if (ast.left.type !== "Identifier" && ast.left.type !== "MemberExpression") {
    throw new UnsupportedAnalysisError("For-in binding patterns are not yet supported");
  }
  const lexical = declaration && declaration.kind !== "var";

  // Lexical heads run the head expression and every iteration inside a loop
  // declarative environment; each iteration then gets its own sibling with
  // the key prebound, so closures capture distinct cells.
  const loopStart = lexical ? declareBinding(enterEnvironment(context, "block"), declarationName!, declaration!.kind, false, Undefined) : context;
  // Lazily hoist a var head into scope the first time it is assigned, mirroring
  // how the shared declaration resolver treats plain var declarations.
  const assignableVar = (current: TExecutionContext, name: string): TExecutionContext =>
    declareVar(current, name);

  const bindKey = (key: string, current: TExecutionContext): BranchResult => {
    if (declaration && declaration.kind === "var") {
      const withDeclaration = assignableVar(current, declarationName!);
      const reference = bindingReference(withDeclaration, declarationName!);
      return bindNormal(assignBinding(withDeclaration, declarationName!, ESString(key), reference),
        (value, after) => tuple(value, after));
    }
    if (declaration) {
      let iteration = enterEnvironment(current, "block");
      iteration = declareBinding(iteration, declarationName!, declaration.kind, true, ESString(key));
      return tuple(ESString(key), iteration);
    }
    if (ast.left.type === "Identifier") {
      const name = (ast.left as ESTree.Identifier).name;
      const reference = bindingReference(current, name);
      return assignBinding(current, name, ESString(key), reference);
    }
    return withMemberReference(ast.left as ESTree.MemberExpression, current,
      (object, name, afterReference) => assignMember(object, name, ESString(key), afterReference));
  };

  const finish = (current: TExecutionContext, broke = false): Frontier => ({
    kind: "done", result: loopCompletion(ast.body, setEnvironment(current, outer),
      captureValue, maximumForInIterations, "For-in loop", broke)
  });

  const isDoneValue = (value: Any): boolean =>
    isExecutionBoundary(value) || isThrownValue(value) || isReturnValue(value) ||
    isBreakValue(value) || isContinueValue(value);

  const expand = (evaluated: BranchResult, leaf: Extract<Frontier, { kind: "active" }>): Frontier => {
    const value = evaluated[0];
    if (isForkedCompletion(value)) {
      const forked = value as ForkedCompletion;
      return { kind: "fork", condition: forked.condition, base: forked.base,
        consequent: expand(forked.consequent, leaf), alternate: expand(forked.alternate, leaf) };
    }
    if (leaf.phase === "body") {
      if (isBreakValue(value)) {
        return finish(evaluated[1], true);
      }
      // Continue advances straight to the next key; only return, throw and
      // stops finish the loop from the body.
      if (isContinueValue(value)) {
        return nextKey({ ...leaf, index: leaf.index + 1, context: evaluated[1] });
      }
    }
    if (isDoneValue(value)) return { kind: "done", result: evaluated };
    if (leaf.phase === "bind") {
      const remaining = evaluated[1].value.loopBudget ? evaluated[1].value.loopBudget.remaining : maximumForInIterations;
      if (remaining <= 0) {
        return { kind: "done", result: tuple(
          budgetBoundary("For-in loop exceeded its per-path iteration budget"), evaluated[1]) };
      }
      const budgeted = ExecutionContext({ ...evaluated[1].value, loopBudget: { remaining: remaining - 1 } });
      return { kind: "active", phase: "body", head: leaf.head, keys: leaf.keys, index: leaf.index, context: budgeted };
    }
    // A normally completed body advances to the next key; re-seeking from the
    // same index would revisit the current key forever.
    return leaf.phase === "body"
      ? nextKey({ ...leaf, index: leaf.index + 1, context: evaluated[1] })
      : nextKey({ ...leaf, context: evaluated[1] });
  };

  // Advance to the next still-present snapshot key, skipping keys deleted
  // before their visit; the loop finishes when the snapshot is exhausted.
  const nextKey = (leaf: Extract<Frontier, { kind: "active" }>): Frontier => {
    const seek = (index: number, current: TExecutionContext): Frontier => {
      if (index >= leaf.keys.length) {
        return finish(current);
      }
      const key = leaf.keys[index];
      let presence: BranchResult;
      try {
        presence = presenceInChain(leaf.head, key, current);
      } catch (error) {
        if (!(error instanceof UnsupportedAnalysisError) && !(error instanceof ExecutionBudgetError)) throw error;
        const checkpoint = analysisFailureContext(error) || current;
        const boundary: ExecutionBoundary = { type: "ExecutionBoundary",
          kind: error.kind, message: error.message, frames: [], pendingStatements: [] };
        return { kind: "done", result: tuple(boundary, checkpoint) };
      }
      const value = presence[0];
      if (isForkedCompletion(value)) {
        const forked = value as ForkedCompletion;
        return { kind: "fork", condition: forked.condition, base: forked.base,
          consequent: seekFrom(forked.consequent, index), alternate: seekFrom(forked.alternate, index) };
      }
      if (isExecutionBoundary(value) || isThrownValue(value) || isReturnValue(value)) {
        return { kind: "done", result: presence };
      }
      const decided = (value as TESBoolean).value;
      if (decided !== true) return seek(index + 1, presence[1]);
      return { kind: "active", phase: "bind", head: leaf.head, keys: leaf.keys, index, context: presence[1] };
    };
    const seekFrom = (node: BranchResult, index: number): Frontier => {
      const value = node[0];
      if (isForkedCompletion(value)) {
        return { kind: "fork", condition: value.condition, base: value.base,
          consequent: seekFrom(value.consequent, index), alternate: seekFrom(value.alternate, index) };
      }
      if (isExecutionBoundary(value) || isThrownValue(value) || isReturnValue(value)) {
        return { kind: "done", result: node };
      }
      const decided = (value as TESBoolean).value;
      if (decided !== true) return seek(index + 1, node[1]);
      return { kind: "active", phase: "bind", head: leaf.head, keys: leaf.keys, index, context: node[1] };
    };
    return seek(leaf.index, leaf.context);
  };

  const evaluatePhase = (leaf: Extract<Frontier, { kind: "active" }>): BranchResult => {
    if (leaf.phase === "bind") return bindKey(leaf.keys[leaf.index], leaf.context);
    return evaluate(ast.body, leaf.context);
  };

  const stopAllActives = (frontier: Frontier): Frontier => {
    if (frontier.kind === "done") return frontier;
    if (frontier.kind === "active") {
      return { kind: "done", result: tuple(
        budgetBoundary("For-in loop exceeded its shared evaluation step budget"), frontier.context) };
    }
    return { kind: "fork", condition: frontier.condition, base: frontier.base,
      consequent: stopAllActives(frontier.consequent), alternate: stopAllActives(frontier.alternate) };
  };

  const advanceOne = (frontier: Frontier): [Frontier, boolean] => {
    sharedSteps++;
    if (frontier.kind === "done") return [frontier, false];
    if (frontier.kind === "active") {
      return [expand(evaluatePhase(frontier), frontier), true];
    }
    const [consequent, advancedConsequent] = advanceOne(frontier.consequent);
    if (advancedConsequent) {
      return [{ kind: "fork", condition: frontier.condition, base: frontier.base,
        consequent, alternate: frontier.alternate }, true];
    }
    const [alternate, advancedAlternate] = advanceOne(frontier.alternate);
    return [{ kind: "fork", condition: frontier.condition, base: frontier.base,
      consequent, alternate }, advancedAlternate];
  };

  const collapse = (frontier: Frontier): BranchResult => {
    if (frontier.kind === "done") return frontier.result;
    if (frontier.kind === "fork") {
      return mergeBranchResults(frontier.condition, frontier.base,
        collapse(frontier.consequent), collapse(frontier.alternate));
    }
    throw new Error("For-in frontier still holds an active leaf after its budgets were exhausted");
  };

  const restoreLoopBudget = (node: BranchResult): BranchResult => {
    const restore = (current: TExecutionContext): TExecutionContext => {
      if (savedLoopBudget === undefined) {
        if (current.value.loopBudget === undefined) return current;
        const value = { ...current.value };
        delete value.loopBudget;
        return ExecutionContext(value);
      }
      return ExecutionContext({ ...current.value, loopBudget: savedLoopBudget });
    };
    const value = node[0];
    if (isForkedCompletion(value)) {
      return [{ ...value, consequent: restoreLoopBudget(value.consequent),
        alternate: restoreLoopBudget(value.alternate) }, restore(node[1])];
    }
    return [value, restore(node[1])];
  };

  // The head runs once; its value drives the snapshot. Symbolic heads and
  // unmodelable chains stop as typed boundaries from the shared helpers.
  const start: BranchResult = bindNormal(evaluate(ast.right, loopStart), (head, afterHead) =>
    withValue(head, afterHead, (selectedHead, selectedContext) => withChainKeys(selectedHead, selectedContext, (keys, afterKeys) => {
      const entered = ExecutionContext({ ...afterKeys.value, loopBudget: { remaining: maximumForInIterations } });
      let frontier: Frontier = nextKey({ kind: "active", phase: "bind", head: selectedHead, keys, index: 0, context: entered });
      for (;;) {
        if (sharedSteps >= maximumForInSteps) {
          frontier = stopAllActives(frontier);
          break;
        }
        const [next, advanced] = advanceOne(frontier);
        frontier = next;
        if (!advanced) break;
      }
      return collapse(frontier);
    })));

  return mapCompletions(restoreLoopBudget(start), (value, after) =>
    tuple(value, setEnvironment(after, outer)));
}
