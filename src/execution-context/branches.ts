import { mergeMapData } from "../collection/map-data";
import { Any, TESBoolean, Undefined, WithProperties, isArray,
  isReturnValue, isThrownValue, isBreakValue, isContinueValue,
  ReturnValue, ThrownValue, BreakValue, ContinueValue } from "../types";
import { getSymbolicArrayShape, mergeSymbolicArrayStores, SymbolicArrayStoreJoinError } from "../array/symbolic";
import { TArray } from "../array/Array";
import { assume, resolveBoolean, selectValue } from "../symbolic";
import { Binding, ExecutionContext, TExecutionContext } from "./ExecutionContext";
import { getArrayElements, getProperties, getPropertyKeys, ownPropertyPresence, HeapEntry, dataAttributes, DataAttributes } from "./Heap";
import { mergePropertyKeys } from "./PropertyKeys";
import { captureExecutionBoundary } from "./analysis-failure";
import { hasExecutionBoundary, isForkedCompletion } from "./Completion";
import { prototypeOf } from "../Object/prototype";
import { ESBoolean } from "../boolean/ESBoolean";
import { mergeEffectTraces } from "../effects/trace";

export function assumeInContext(
  context: TExecutionContext,
  condition: TESBoolean,
  truth: boolean
): TExecutionContext {
  // A concrete predicate without an expression cannot refine any other
  // value. Retaining it on every property lookup burdens later joins.
  if (!condition.expression && condition.value === truth) return context;
  return ExecutionContext({
    ...context.value,
    knowledge: assume(context.value.knowledge || [], condition, truth)
  });
}

export function mergeContexts(
  condition: TESBoolean,
  base: TExecutionContext,
  consequent: TExecutionContext,
  alternate: TExecutionContext
): TExecutionContext {
  // Completion cleanup can restore both leaves while the original fork base
  // still belongs to the callee. Only balanced active identities may join.
  if (consequent.value.activation !== alternate.value.activation) {
    throw new Error("Cannot merge contexts with different interpreted activations");
  }
  if (consequent.value.formattingStack !== alternate.value.formattingStack) {
    throw new Error("Cannot merge contexts with different active stack formatters");
  }
  if (consequent.value.scheduledBy !== alternate.value.scheduledBy) {
    throw new Error("Cannot merge contexts with different active job origins");
  }
  const knowledge = base.value.knowledge || [];
  const select = (yes: Any, no: Any) => selectValue(condition, yes, no, knowledge);
  const mergeProperties = (
    yes: { [key: string]: Any },
    no: { [key: string]: Any }
  ) => {
    const result: { [key: string]: Any } = Object.create(null);
    new Set([...Object.keys(yes), ...Object.keys(no)]).forEach(name => {
      // Property names are data, including __proto__ and constructor. Never
      // invoke a host setter or read an inherited host property during a join.
      result[name] = select(
        Object.prototype.hasOwnProperty.call(yes, name) ? yes[name] : Undefined,
        Object.prototype.hasOwnProperty.call(no, name) ? no[name] : Undefined
      );
    });
    return result;
  };
  const heap = new Map<object, HeapEntry>(base.value.heap || []);
  const changed = new Set<object>();
  if (consequent.value.heap) consequent.value.heap.forEach((_, value) => changed.add(value));
  if (alternate.value.heap) alternate.value.heap.forEach((_, value) => changed.add(value));
  changed.forEach(value => {
    // Persistent writes replace an entry. A shared entry already describes
    // both paths, including its ordering, presence and prototype choices.
    const shared = consequent.value.heap && consequent.value.heap.get(value);
    if (shared && alternate.value.heap && alternate.value.heap.get(value) === shared) {
      heap.set(value, shared);
      return;
    }
    const object = value as WithProperties;
    const entry: HeapEntry = {
      properties: mergeProperties(
        getProperties(object, consequent),
        getProperties(object, alternate)
      )
    };
    const yesEntry = consequent.value.heap && consequent.value.heap.get(value);
    const noEntry = alternate.value.heap && alternate.value.heap.get(value);
    if ((yesEntry && yesEntry.mapData) || (noEntry && noEntry.mapData)) {
      entry.mapData = mergeMapData(condition, yesEntry && yesEntry.mapData, noEntry && noEntry.mapData);
    }
    if ((yesEntry && yesEntry.functionPrototype) || (noEntry && noEntry.functionPrototype)) {
      // An untouched branch retains its original internal prototype.
      entry.functionPrototype = select(prototypeOf(object, consequent), prototypeOf(object, alternate));
    }
    const presence: { [name: string]: TESBoolean } = Object.create(null);
    Object.keys(entry.properties).forEach(name => {
      presence[name] = select(ownPropertyPresence(object, name, consequent),
        ownPropertyPresence(object, name, alternate)) as TESBoolean;
    });
    entry.presence = presence;
    const yesAttributes = dataAttributes(object, consequent);
    const noAttributes = dataAttributes(object, alternate);
    if (yesAttributes || noAttributes) {
      const attributes = new Map<string, DataAttributes>();
      const ordinary = ESBoolean(true);
      Object.keys(entry.properties).forEach(name => {
        const yes = yesAttributes && yesAttributes.get(name);
        const no = noAttributes && noAttributes.get(name);
        if (!yes && !no) return;
        // On an absent branch the first ordinary assignment creates a fully
        // writable, enumerable, configurable property.
        const bit = (field: keyof DataAttributes) =>
          select(yes ? yes[field] : ordinary, no ? no[field] : ordinary) as TESBoolean;
        attributes.set(name, { writable: bit("writable"), enumerable: bit("enumerable"),
          configurable: bit("configurable") });
      });
      entry.attributes = attributes;
    }
    entry.keyOrder = mergePropertyKeys(condition, getPropertyKeys(object, consequent), getPropertyKeys(object, alternate));
    if (isArray(value)) {
      const leftShape = getSymbolicArrayShape(value, consequent);
      const rightShape = getSymbolicArrayShape(value, alternate);
      if (leftShape && rightShape) entry.symbolicArray = mergeSymbolicArrayStores(condition, leftShape, rightShape, knowledge);
      const yes = getArrayElements(value as TArray<any>, consequent);
      const no = getArrayElements(value as TArray<any>, alternate);
      if (yes && no && yes.length === no.length &&
          Object.keys(yes).join(",") === Object.keys(no).join(",")) {
        // Reuse the selected property for each coherent array index. Repeating
        // select would allocate a different symbolic value for the same slot.
        const left = getProperties(object, consequent), right = getProperties(object, alternate);
        entry.elements = yes.map((item, index) =>
          item === left[index] && no[index] === right[index]
            ? entry.properties[index] : select(item, no[index]));
      }
    }
    heap.set(value, entry);
  });
  const environments = new Map(base.value.environments);
  const records = new Set([
    ...Array.from(consequent.value.environments.keys()),
    ...Array.from(alternate.value.environments.keys())
  ]);
  records.forEach(environment => {
    const yes = consequent.value.environments.get(environment);
    const no = alternate.value.environments.get(environment);
    // A closure created on just one path may escape in a conditional value.
    // Its private environment remains available when that path is selected.
    if (yes === no || !yes || !no) {
      environments.set(environment, (yes || no)!);
      return;
    }
    const merged = new Map<string, Binding>();
    new Set([...Array.from(yes.keys()), ...Array.from(no.keys())]).forEach(name => {
      const a = yes.get(name), b = no.get(name);
      if (!a || !b) {
        // Sloppy eval can add a var to an already existing record on only one
        // path. Treating it as always present would hide an outer binding (or
        // an unresolved name) on the other path. Conditional binding presence
        // needs its own lookup model; never fabricate a universal binding.
        throw new Error("Conditional creation of bindings in an existing environment is not yet supported");
      }
      if (a === b) merged.set(name, a);
      else {
        const initialized = a.initialized === b.initialized ? a.initialized : select(
          typeof a.initialized === "boolean" ? ESBoolean(a.initialized) : a.initialized,
          typeof b.initialized === "boolean" ? ESBoolean(b.initialized) : b.initialized
        ) as TESBoolean;
        merged.set(name, { ...a,
          // Until the implicit value is modeled, a read remains unsupported
          // if either path can retain it. A later overwrite clears the marker.
          unmodeled: a.unmodeled || b.unmodeled,
          initialized: typeof initialized === "boolean" ? initialized :
            initialized.value === undefined ? initialized : initialized.value,
          value: a.value === b.value ? a.value : select(a.value, b.value)
        });
      }
    });
    environments.set(environment, merged);
  });
  return ExecutionContext({
    ...base.value,
    environment: consequent.value.environment,
    environments,
    strict: consequent.value.strict,
    activation: consequent.value.activation,
    scheduledBy: consequent.value.scheduledBy,
    formattingStack: consequent.value.formattingStack,
    sourceFile: consequent.value.sourceFile === alternate.value.sourceFile
      ? consequent.value.sourceFile : undefined,
    thisValue: select(consequent.value.thisValue, alternate.value.thisValue),
    heap,
    effects: consequent.value.effects === undefined && alternate.value.effects === undefined
      ? undefined
      : mergeEffectTraces(condition, consequent.value.effects, alternate.value.effects, knowledge),
    knowledge
  });
}

export type BranchResult = [Any, TExecutionContext];

// Both alternatives start from the same persistent state. Only the guard is
// added to each path; no branch can mutate the other's bindings or heap.
export function evaluateBranches(
  condition: TESBoolean,
  base: TExecutionContext,
  consequent: (context: TExecutionContext) => BranchResult,
  alternate: (context: TExecutionContext) => BranchResult
): BranchResult {
  const known = resolveBoolean(condition, base.value.knowledge || []);
  if (known !== undefined) {
    const branch = assumeInContext(base, condition, known);
    return captureExecutionBoundary(branch, () => (known ? consequent : alternate)(branch));
  }
  const yesContext = assumeInContext(base, condition, true), noContext = assumeInContext(base, condition, false);
  const yes = captureExecutionBoundary(yesContext, () => consequent(yesContext));
  const no = captureExecutionBoundary(noContext, () => alternate(noContext));
  return mergeBranchResults(condition, base, yes, no);
}

export function mergeBranchResults(
  condition: TESBoolean, base: TExecutionContext,
  yes: BranchResult, no: BranchResult
): BranchResult {
  if (hasExecutionBoundary(yes[0]) || hasExecutionBoundary(no[0])) {
    return [{ type: "ForkedCompletion", state: "partial", condition, base,
      consequent: yes, alternate: no }, base];
  }
  let context: TExecutionContext;
  try { context = mergeContexts(condition, base, yes[1], no[1]); } catch (error) {
    if (!(error instanceof SymbolicArrayStoreJoinError)) throw error;
    // Both branches have already executed. A store-join budget must retain
    // their reached states instead of reporting a boundary at the fork base.
    const stopped = (result: BranchResult): BranchResult => {
      if (isThrownValue(result[0]) || isReturnValue(result[0]) ||
          isBreakValue(result[0]) || isContinueValue(result[0])) return result;
      if (isForkedCompletion(result[0])) {
        const consequent = stopped(result[0].consequent), alternate = stopped(result[0].alternate);
        const state = hasExecutionBoundary(consequent[0]) || hasExecutionBoundary(alternate[0]) ? "partial" : undefined;
        return [{ ...result[0], state, consequent, alternate }, result[1]];
      }
      return captureExecutionBoundary(result[1], () => { throw new SymbolicArrayStoreJoinError(error.message); });
    };
    const consequent = stopped(yes), alternate = stopped(no);
    const state = hasExecutionBoundary(consequent[0]) || hasExecutionBoundary(alternate[0]) ? "partial" : undefined;
    return [{ type: "ForkedCompletion", state, condition, base, consequent, alternate }, base];
  }
  const select = (a: Any, b: Any) => selectValue(condition, a, b, base.value.knowledge || []);
  if (isReturnValue(yes[0]) && isReturnValue(no[0])) {
    return [ReturnValue(select(yes[0].value, no[0].value)), context];
  }
  if (isThrownValue(yes[0]) && isThrownValue(no[0])) {
    return [ThrownValue(select(yes[0].value, no[0].value)), context];
  }
  // Matching loop jumps merge their contexts like matching returns, keeping
  // one jump per kind. A jump against any other completion kind stays a fork:
  // joining a break with a normal value would invent a continuation.
  if (isBreakValue(yes[0]) && isBreakValue(no[0])) {
    return [BreakValue(), context];
  }
  if (isContinueValue(yes[0]) && isContinueValue(no[0])) {
    return [ContinueValue(), context];
  }
  if (isReturnValue(yes[0]) || isReturnValue(no[0]) ||
      isThrownValue(yes[0]) || isThrownValue(no[0]) ||
      isBreakValue(yes[0]) || isBreakValue(no[0]) ||
      isContinueValue(yes[0]) || isContinueValue(no[0]) ||
      isForkedCompletion(yes[0]) || isForkedCompletion(no[0])) {
    return [{ type: "ForkedCompletion", condition, base,
      consequent: yes, alternate: no }, context];
  }
  return [select(yes[0], no[0]), context];
}
