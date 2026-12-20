import { isObjectValue, withValue } from '../conversion/toString';
import { createError } from '../error/Error';
import { ExecutionBudgetError } from '../execution-context/analysis-failure';
import { BranchResult } from '../execution-context/branches';
import { TExecutionContext } from '../execution-context/ExecutionContext';
import { dataAttributes, getArrayElements, getProperties, isArrayIndex, ownPropertyPresence, writeArrayElements } from '../execution-context/Heap';
import { isOpaqueReference } from '../execution-context/opaque-reference';
import { getObjectPrototype, prototypeOf } from '../Object/prototype';
import { ESString } from '../string/String';
import { resolveBoolean } from '../symbolic';
import { Any, isArray, isESNull, isESNumber, isUndefined, ThrownValue, Undefined } from '../types';
import { Array as ESArray, ArrayValue } from './Array';
import { assertOrdinaryArrayWrite } from './joined-write';
import { assertDefaultSpecies } from './map';
import { arrayBoundary, getArrayPrototype } from './prototype';
import { integer } from './search';
import { assertOrdinaryNewDestinations } from './unshift';

const maximumElements = 1024;

// Primitive ToIntegerOrInfinity cannot run hooks between reading length and
// creating the deleted array. Stop before any object conversion could run.
function position(input: Any, context: TExecutionContext,
  next: (position: number, context: TExecutionContext) => BranchResult): BranchResult {
  return withValue(input, context, (value, branch) => {
    if (isObjectValue(value)) return arrayBoundary('splice position conversion hooks');
    return integer('splice', value, branch, next);
  });
}

export function splice(receiver: Any, args: Any[], context: TExecutionContext): BranchResult {
  return withValue(receiver, context, (value, branch) => {
    if (isESNull(value) || isUndefined(value)) return [ThrownValue(createError('TypeError', ESString())), branch];
    if (!isArray(value)) return arrayBoundary('generic non-array splice receivers');
    const array = value as ArrayValue;
    assertOrdinaryArrayWrite(array);
    if (isOpaqueReference(array) || array.hostSlots || array.ownPropertyModel !== 'unmodeled' ||
      !array.modeledPrototype || prototypeOf(array, branch) !== getArrayPrototype() ||
      dataAttributes(array, branch) || (array.wellKnownSymbols && array.wellKnownSymbols.size)) {
      return arrayBoundary('exotic or custom descriptor splice receivers');
    }
    const elements = getArrayElements(array, branch), properties = getProperties(array, branch);
    const length = properties.length;
    if (!Array.isArray(elements) || !length || !isESNumber(length) || length.value !== elements.length ||
      resolveBoolean(ownPropertyPresence(array, "length", branch), branch.value.knowledge) !== true ||
      Object.keys(properties).some(key => isArrayIndex(key) && Number(key) >= elements.length)) {
      return arrayBoundary('splice requires a known current length and element vector');
    }
    const count = elements.length, inserted = Math.max(0, args.length - 2);
    if (count > maximumElements || inserted > maximumElements) throw new ExecutionBudgetError('splice exceeds 1024 elements');
    return position(args[0] || Undefined, branch, (relative, afterStart) => {
      const start = relative < 0 ? Math.max(count + relative, 0) : Math.min(relative, count);
      return position(args[1] || Undefined, afterStart, (requested, afterDelete) => {
        const removed = args.length === 1 ? count - start : Math.min(Math.max(requested, 0), count - start);
        const finalCount = count - removed + inserted;
        if (finalCount > maximumElements) throw new ExecutionBudgetError('splice exceeds 1024 elements');
        assertDefaultSpecies(array, afterDelete, 'splice');
        for (let i = 0; i < count; i++) {
          if (!Object.prototype.hasOwnProperty.call(elements, i) ||
            !Object.prototype.hasOwnProperty.call(properties, i) || !elements[i] || elements[i] !== properties[i] ||
            resolveBoolean(ownPropertyPresence(array, String(i), afterDelete), afterDelete.value.knowledge) !== true) {
            return arrayBoundary('sparse or conditional-presence splice receivers');
          }
        }
        // New indices might otherwise encounter inherited read-only fields or setters.
        if (finalCount > count) {
          assertOrdinaryNewDestinations(count, finalCount, afterDelete, 'splice');
          for (const link of [getArrayPrototype(), getObjectPrototype()]) {
            if (dataAttributes(link, afterDelete)) return arrayBoundary('custom inherited splice descriptors');
          }
        }
        // All reads, shifts, deletes and the final length Set are now ordinary.
        // One persistent update preserves aliases without mutating older heaps.
        const deleted = ESArray<Any>(elements.slice(start, start + removed));
        const next = elements.slice(0, start).concat(args.slice(2), elements.slice(start + removed));
        return [deleted, writeArrayElements(array, next, afterDelete)];
      });
    });
  });
}
