import { Array as ESArray } from "../array/Array";
import { withKeyObservation } from "../effects";
import { resolveBoolean } from "../symbolic";
import { ExecutionBudgetError, UnsupportedAnalysisError, unsupportedPropertyError } from "../execution-context/analysis-failure";
import { Any, WithProperties, Undefined, isThrownValue, isUndefined, isESNull, isESNumber, isESBoolean, isESString } from "../types";
import { functionDefinition } from "../Function/definition";
import { ESObject } from "../Object";
import { ESString } from "../string/String";
import { TExecutionContext } from "../execution-context/ExecutionContext";
import { dataAttributes, getPropertyKeys, ownPropertyPresence, writeProperty } from "../execution-context/Heap";
import { PropertyKeys } from "../execution-context/PropertyKeys";
import { isForkedCompletion, isExecutionBoundary } from "../execution-context/Completion";
import { BranchResult, evaluateBranches } from "../execution-context/branches";
import { withValue } from "../conversion/toString";
import { bindNormal } from "../evaluate";
import { readMember } from "../ASTResolvers";
import { originalInstancePrototype } from "./setPrototypeOf";

type KeyContinuation = (source: WithProperties, keys: ReadonlyArray<string>, context: TExecutionContext) => BranchResult;

export function withKeyOrder(order: PropertyKeys, context: TExecutionContext,
  continuation: (keys: ReadonlyArray<string>, context: TExecutionContext) => BranchResult): BranchResult {
  return order.kind === "choice" ? evaluateBranches(order.condition, context,
    branch => withKeyOrder(order.consequent, branch, continuation),
    branch => withKeyOrder(order.alternate, branch, continuation)) : continuation(order.keys, context);
}

// Include non-enumerable data keys in this snapshot. Consumers decide visibility.
// Unknown descriptors or keys are coverage errors, never silently empty sets.
// String boxing is local: only its UTF-16 indexed characters are enumerable.
function withOwnDataKeys(source: Any, context: TExecutionContext,
  continuation: KeyContinuation): BranchResult {
  return withValue(source, context, (value, branch) => {
    if (isUndefined(value) || isESNull(value) || isESNumber(value) || isESBoolean(value)) {
      return continuation(ESObject(), [], branch);
    }
    if (isESString(value)) {
      if (typeof value.value !== "string") throw new Error("Own property enumeration of an unknown string is not yet supported");
      const properties: { [name: string]: Any } = Object.create(null);
      for (let index = 0; index < value.value.length; index++) properties[index] = ESString(value.value.charAt(index));
      const boxed = ESObject(properties);
      return continuation(boxed, Object.keys(properties), branch);
    }
    const object = value as WithProperties;
    if (object.ownPropertyModel === "host-data") {
      return withKeyObservation(object, branch, (started, finish) => {
        let splits = 128;
        return withKeyOrder(getPropertyKeys(object, started), started, (keys, initial) => {
          const collect = (start: number, selected: string[], current: TExecutionContext, depth: number): BranchResult => {
            for (let i = start; i < keys.length; i++) {
              const key = keys[i], present = ownPropertyPresence(object, key, current);
              const known = resolveBoolean(present, current.value.knowledge);
              if (known) selected.push(key);
              else if (known === undefined) {
                if (depth >= 16 || --splits < 0) throw new ExecutionBudgetError("Host key enumeration exceeds conditional key budget");
                return evaluateBranches(present, current,
                  yes => collect(i + 1, selected.concat(key), yes, depth + 1),
                  no => collect(i + 1, selected.slice(), no, depth + 1));
              }
            }
            const snapshot = ESArray(selected.map(key => ESString(key)));
            return continuation(object, selected, finish(snapshot, current));
          };
          return collect(0, [], initial, 0);
        });
      });
    }
    if (object.unknownProperties || object.unmodeledOwnPropertyInspection || object.ownPropertyModel !== "enumerable-data") {
      return withKeyObservation(object, branch, () => {
        const message = "Own property enumeration is not yet supported for unmodeled descriptors or keys";
        // Instance constructor slots and function metadata are not enumerable.
        // Do not expose either through a raw property-bag snapshot.
        if (originalInstancePrototype(object) || functionDefinition(object)) throw new UnsupportedAnalysisError(message);
        throw unsupportedPropertyError(object, message);
      });
    }
    if (object.unmodeledPropertyReads && object.unmodeledPropertyReads.length) {
      throw unsupportedPropertyError(object, "Own property enumeration cannot assume unmodeled properties are absent");
    }
    return withKeyOrder(getPropertyKeys(object, branch), branch, (keys, after) => continuation(object, keys, after));
  });
}

// Include the complete key list in the continuation so for-in can remember
// non-enumerable shadows while snapshotting visible keys before the first body.
export function withEnumerableOwnProperties(source: Any, context: TExecutionContext,
  continuation: (object: WithProperties, visible: ReadonlyArray<string>, after: TExecutionContext,
    all: ReadonlyArray<string>) => BranchResult): BranchResult {
  let remainingForks = 128;
  return withOwnDataKeys(source, context, (object, keys, after) => {
    const attributes = dataAttributes(object, after);
    if (!attributes) return continuation(object, keys, after, keys);
    const collect = (start: number, selected: string[], current: TExecutionContext): BranchResult => {
      for (let index = start; index < keys.length; index++) {
        const key = keys[index], descriptor = attributes.get(key);
        if (!descriptor) { selected.push(key); continue; }
        const visible = resolveBoolean(descriptor.enumerable, current.value.knowledge);
        if (visible) selected.push(key);
        else if (visible === undefined) {
          if (--remainingForks < 0) throw new ExecutionBudgetError("Own enumeration exceeds 128 unresolved visibility checks");
          return evaluateBranches(descriptor.enumerable, current,
            yes => collect(index + 1, selected.concat(key), yes),
            no => collect(index + 1, selected.slice(), no));
        }
      }
      return continuation(object, selected, current, keys);
    };
    return collect(0, [], after);
  });
}

// CopyDataProperties snapshots keys once, checks current own presence, reads
// through the VM, and creates target data fields without consulting a setter.
export function copyDataProperties(target: WithProperties, source: Any, context: TExecutionContext): BranchResult {
  return withOwnDataKeys(source, context, (object, keys, initial) => {
    let remainingForks = 128;
    const copy = (start: number, current: TExecutionContext, depth = 0): BranchResult => {
      // Iterate on normal completion, including large hidden snapshots.
      // Only an abrupt sibling needs a continuation for the remaining keys.
      if (depth >= 32) throw new ExecutionBudgetError("Object spread exceeds 32 pending completions");
      for (let index = start; index < keys.length; index++) {
        const key = keys[index];
        const skip = (branch: TExecutionContext): BranchResult => [Undefined, branch];
        const read = (branch: TExecutionContext) => bindNormal(readMember(object, key, branch), (value, after) =>
          [Undefined, writeProperty(target, key, value, after)]);
        const step = evaluateBranches(ownPropertyPresence(object, key, current), current, branch => {
          // An earlier getter can delete and redefine a later key, changing
          // its enumerability in either direction without changing the snapshot.
          const table = dataAttributes(object, branch);
          const descriptor = table && table.get(key);
          if (!descriptor) return read(branch);
          if (resolveBoolean(descriptor.enumerable, branch.value.knowledge) === undefined && --remainingForks < 0) {
            throw new ExecutionBudgetError("Own enumeration exceeds 128 unresolved visibility checks");
          }
          return evaluateBranches(descriptor.enumerable, branch, read, skip);
        }, skip);
        if (isForkedCompletion(step[0])) return bindNormal(step, (_value, branch) => copy(index + 1, branch, depth + 1));
        if (isThrownValue(step[0]) || isExecutionBoundary(step[0])) return step;
        current = step[1];
      }
      return [Undefined, current];
    };
    return copy(0, initial);
  });
}
