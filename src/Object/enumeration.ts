import { resolveBoolean } from "../symbolic";
import { ExecutionBudgetError, unsupportedPropertyError } from "../execution-context/analysis-failure";
import { Any, WithProperties, Undefined, isUndefined, isESNull, isESNumber, isESBoolean, isESString } from "../types";
import { ESObject } from "../Object";
import { ESString } from "../string/String";
import { TExecutionContext } from "../execution-context/ExecutionContext";
import { dataAttributes, getPropertyKeys, ownPropertyPresence, writeProperty } from "../execution-context/Heap";
import { PropertyKeys } from "../execution-context/PropertyKeys";
import { BranchResult, evaluateBranches } from "../execution-context/branches";
import { withValue } from "../conversion/toString";
import { bindNormal } from "../evaluate";
import { readMember } from "../ASTResolvers";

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
    if (object.unknownProperties || object.unmodeledOwnPropertyInspection || object.ownPropertyModel !== "enumerable-data") {
      throw unsupportedPropertyError(object, "Own property enumeration is not yet supported for unmodeled descriptors or keys");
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
  return withEnumerableOwnProperties(source, context, (object, keys, initial) => {
    const copy = (index: number, current: TExecutionContext): BranchResult => {
      if (index === keys.length) return [Undefined, current];
      const key = keys[index];
      return evaluateBranches(ownPropertyPresence(object, key, current), current,
        branch => bindNormal(readMember(object, key, branch), (value, after) =>
          copy(index + 1, writeProperty(target, key, value, after))),
        branch => copy(index + 1, branch));
    };
    return copy(0, initial);
  });
}
