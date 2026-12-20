import { readMember } from '../ASTResolvers';
import { createError } from '../error/Error';
import { bindNormal } from '../evaluate';
import { BranchResult, evaluateBranches } from '../execution-context/branches';
import { TExecutionContext } from '../execution-context/ExecutionContext';
import { dataAttributes, getArrayElements, getProperties, isArrayIndex, ownPropertyPresence, writeJoinedArrayProperty } from '../execution-context/Heap';
import { isOpaqueReference } from '../execution-context/opaque-reference';
import { prototypeOf } from '../Object/prototype';
import { ESString } from '../string/String';
import { choiceOf, resolveBoolean } from '../symbolic';
import { Any, ESNumber, isArray, isESNull, isESNumber, isUndefined, ThrownValue, Undefined } from '../types';
import { ArrayValue } from './Array';
import { assertOrdinaryArrayWrite } from './joined-write';
import { arrayBoundary, getArrayPrototype } from './prototype';

export function pop(receiver: Any, context: TExecutionContext): BranchResult {
  let remaining = 256;
  function select(value: Any, current: TExecutionContext,
    next: (leaf: Any, branch: TExecutionContext) => BranchResult, depth = 0): BranchResult {
    if (--remaining < 0 || depth > 16) return arrayBoundary('pop receiver or length choices exceed the supported work limit');
    const choice = choiceOf(value);
    if (!choice) return next(value, current);
    return evaluateBranches(choice.condition, current,
      yes => select(choice.consequent, yes, next, depth + 1),
      no => select(choice.alternate, no, next, depth + 1));
  }
  return select(receiver, context, (value, branch) => {
    if (isESNull(value) || isUndefined(value)) return [ThrownValue(createError('TypeError', ESString())), branch];
    if (!isArray(value)) return arrayBoundary('generic non-array pop receivers');
    const array = value as ArrayValue;
    assertOrdinaryArrayWrite(array);
    const properties = getProperties(array, branch);
    if (!properties || !Object.prototype.hasOwnProperty.call(properties, 'length') || !properties.length) {
      return arrayBoundary('pop requires an own length value');
    }
    if (isOpaqueReference(array) || array.hostSlots || array.ownPropertyModel !== 'unmodeled' ||
        !array.modeledPrototype || prototypeOf(array, branch) !== getArrayPrototype() || dataAttributes(array, branch) ||
        resolveBoolean(ownPropertyPresence(array, 'length', branch), branch.value.knowledge) !== true) {
      return arrayBoundary('exotic or custom descriptor pop receivers');
    }
    // Merged arrays can have a complete own-property table without a common
    // vector. Use the table for Get, including conditional holes and inherited
    // elements. Ordinary deletion and length Set can then commit together.
    return bindNormal(readMember(array, 'length', branch, {operation: 'Array.pop'}), (size, current) =>
      select(size, current, (length, ready) => {
        if (!isESNumber(length) || typeof length.value !== 'number' || !Number.isInteger(length.value) ||
            length.value < 0 || length.value > 0xffffffff) return arrayBoundary('pop requires finite array lengths');
        const count = length.value;
        assertStorage(array, count, ready);
        const next = ESNumber(Math.max(0, count - 1));
        const finish = (result: Any, after: TExecutionContext): BranchResult =>
          [result, writeJoinedArrayProperty(array, 'length', next, next, after)];
        return count === 0 ? finish(Undefined, ready) :
          bindNormal(readMember(array, String(count - 1), ready, {operation: 'Array.pop'}), finish);
      }));
  });
}

// A present vector is a second representation of the same slots. Check both
// directions before returning a value or changing either representation.
// Iterate stored keys only, including for arrays near the uint32 length limit.
function assertStorage(array: ArrayValue, count: number, current: TExecutionContext): void {
  const elements = getArrayElements(array, current);
  if (elements !== undefined && (!Array.isArray(elements) || elements.length !== count)) {
    return arrayBoundary('inconsistent pop length');
  }
  const properties = getProperties(array, current);
  let keys = 0;
  // A supplied heap can claim a slot is present without supplying a
  // corresponding value. Do not let Get hand a host undefined to the VM.
  const entry = current.value.heap && current.value.heap.get(array);
  const presence = entry && entry.presence;
  if (presence) for (const key in presence) {
    if (!Object.prototype.hasOwnProperty.call(presence, key)) continue;
    if (++keys > 4096) return arrayBoundary('pop exceeds the supported storage limit');
    if (isArrayIndex(key) && !Object.prototype.hasOwnProperty.call(properties, key) &&
        resolveBoolean(presence[key], current.value.knowledge) !== false) {
      return arrayBoundary('missing pop element value');
    }
  }
  for (const key in properties) {
    if (!Object.prototype.hasOwnProperty.call(properties, key)) continue;
    if (++keys > 4096) return arrayBoundary('pop exceeds the supported storage limit');
    if (!isArrayIndex(key)) continue;
    const present = resolveBoolean(ownPropertyPresence(array, key, current), current.value.knowledge);
    if (present !== false && (Number(key) >= count || !properties[key])) {
      return arrayBoundary('inconsistent pop element storage');
    }
    if (elements && Object.prototype.hasOwnProperty.call(elements, key) !== present) {
      return arrayBoundary('inconsistent pop element presence');
    }
  }
  if (elements) for (const key in elements) {
    if (Object.prototype.hasOwnProperty.call(elements, key) &&
        (!isArrayIndex(key) || !elements[key] || elements[key] !== properties[key])) {
      return arrayBoundary('incomplete pop element storage');
    }
  }
}
