import { tuple } from '@deaven/tuple';
import { createError } from '../error/Error';
import { ESBuiltinFunction, ESFunction } from '../Function/Function';
import { getObjectPrototype } from '../Object/prototype';
import { ExecutionBudgetError, markUnsupportedBoundaryObject, UnsupportedAnalysisError } from '../execution-context/analysis-failure';
import { withValue } from '../conversion/toString';
import { ESBoolean } from '../boolean/ESBoolean';
import { isSearchValue } from './search';
import { Any, ESNumber, FunctionBinding, isArray, isESNumber, ThrownValue, Undefined } from '../types';
import { ESString } from '../string/String';
import { Array as ESArray, ArrayValue, TArray } from './Array';
import { pop } from './pop';
import { push } from './push';
import { splice } from './splice';
import { unshift } from './unshift';
import { concat } from './concat';
import { forEach } from './forEach';
import { createValuesIterator } from './iterator';
import { arrayPredicate } from './predicate';
import { reduce } from './reduce';
import { indexOf } from './indexOf';
import { filter } from './filter';
import { map } from './map';
import { reverse } from './reverse';
import { join } from './join';
import { sliceArrayLike } from './slice';

let prototype: ArrayValue | undefined;
let constructor: FunctionBinding | undefined;
const defaultIndexedRead = () => undefined;
const defaultIndexedWrite = () => arrayBoundary('Array.prototype mutation');
const defaultIndexedLookup = {
  read: defaultIndexedRead,
  write: defaultIndexedWrite
};

// Both identities are trust premises. A caller can replace the hook object
// or mutate its read function in place without changing the object identity.
export function hasDefaultArrayPrototypeIndexedLookup(value: Any): boolean {
  return value === getArrayPrototype() &&
    (value as ArrayValue).propertyAccess === defaultIndexedLookup &&
    defaultIndexedLookup.read === defaultIndexedRead;
}

// Mutation algorithms must separately prove the write hook, since read-only
// algorithms do not observe it and must not reject unrelated write metadata.
export function hasDefaultArrayPrototypeIndexedWrite(value: Any): boolean {
  return value === getArrayPrototype() &&
    (value as ArrayValue).propertyAccess === defaultIndexedLookup &&
    defaultIndexedLookup.write === defaultIndexedWrite;
}

export function arrayBoundary(detail: string): never {
  throw new UnsupportedAnalysisError('Array analysis is not yet supported: ' + detail);
}

// Complete standard method names for this intrinsic surface. Missing supported
// methods are not ordinary undefined properties; Symbol APIs remain guarded by
// the shared Symbol boundary. Arbitrary absent string properties stay absent.
const deferred = ['at', 'copyWithin', 'entries', 'fill',
  'find', 'findIndex', 'findLast', 'findLastIndex', 'flat', 'flatMap',
  'includes', 'keys', 'lastIndexOf', 'reduceRight',
  'shift', 'sort', 'toLocaleString', 'toReversed', 'toSorted',
  'toSpliced', 'toString', 'with'];

function method(name: string, length: number, implementation: Parameters<typeof ESBuiltinFunction>[0]) {
  const fn = markUnsupportedBoundaryObject(ESBuiltinFunction(implementation));
  Object.assign(fn.properties, { name: ESString(name), length: ESNumber(length) });
  return Object.assign(fn, { unknownProperties: 'Array method metadata',
    modeledInheritedProperties: ['call', 'apply', 'constructor', 'prototype'],
    unmodeledOwnPropertyInspection: 'Array method descriptors',
    unmodeledPropertyWrites: ['name', 'length', 'caller', 'arguments'],
    unmodeledPropertyReads: ['caller', 'arguments'] });
}

let valuesMethod: ReturnType<typeof method>;
export function getArrayValuesMethod() {
  getArrayPrototype();
  return valuesMethod;
}

export function getArrayPrototype(): ArrayValue {
  if (prototype) return prototype;
  // Array.prototype itself is an empty array exotic. Passing its actual parent
  // avoids recursively requesting this singleton from the ordinary array helper.
  prototype = markUnsupportedBoundaryObject(ESArray([], 'elements', getObjectPrototype()));
  Object.assign(prototype, { unmodeledPropertyReads: deferred,
    unmodeledOwnPropertyInspection: 'Array.prototype descriptors',
    propertyAccess: defaultIndexedLookup });
  valuesMethod = method('values', 0, function*(self, _args, context) {
    return withValue(self, context, (receiver, branch) =>
      tuple(createValuesIterator(receiver, branch), branch));
  });
  Object.assign(prototype.properties, {
    values: Object.assign(valuesMethod, {unmodeledPropertyWrites: [
      ...valuesMethod.unmodeledPropertyWrites, "call", "apply", "prototype", "constructor"
    ]}),
    pop: method('pop', 0, function*(self, _args, context) { return pop(self, context); }),
    push: method('push', 1, function*(self, args, context) { return push(self, args, context); }),
    splice: method('splice', 2, function*(self, args, context) { return splice(self, args, context); }),
    unshift: method('unshift', 1, function*(self, args, context) { return unshift(self, args, context); }),
    reverse: method('reverse', 0, function*(self, args, context) {
      if (self === prototype) return arrayBoundary('Array.prototype mutation');
      if (!isArray(self)) return arrayBoundary('generic non-array reverse receivers');
      return yield* reverse(self as TArray<Any>, args, context);
    }),
    join: method('join', 1, function*(self, args, context) {
      if (!isArray(self)) return arrayBoundary('generic non-array join receivers');
      return yield* join(self as TArray<Any>, args, context);
    }),
    slice: method('slice', 2, function*(self, args, context) {
      return sliceArrayLike(self, args, context);
    }),
    concat: method('concat', 1, function*(self, args, context) { return concat(self, args, context); }),
    forEach: method('forEach', 1, function*(self, args, context) { return forEach(self, args, context); }),
    some: method('some', 1, function*(self, args, context) { return arrayPredicate('some', self, args, context); }),
    every: method('every', 1, function*(self, args, context) { return arrayPredicate('every', self, args, context); }),
    reduce: method('reduce', 1, function*(self, args, context) { return reduce(self, args, context); }),
    indexOf: method('indexOf', 1, function*(self, args, context) { return indexOf(self, args, context); }),
    filter: method('filter', 1, function*(self, args, context) { return filter(self, args, context); }),
    map: method('map', 1, function*(self, args, context) { return map(self, args, context); })
  });
  // Both lazy getters publish identities before following the constructor link.
  Object.assign(prototype.properties, { constructor: getArrayConstructor() });
  return prototype;
}

export function getArrayConstructor(): FunctionBinding {
  if (constructor) return constructor;
  constructor = markUnsupportedBoundaryObject(ESFunction(function*(_self: Any, args, context) {
    // Only a lone Number specifies a length. All other arguments are
    // elements, copied by identity without any primitive conversion.
    if (args.length !== 1) return tuple(ESArray<Any>(args.slice()), context);
    return withValue(args[0], context, (value, branch) => {
      if (!isSearchValue(value)) return arrayBoundary('Array constructor unclassified argument');
      if (!isESNumber(value)) return [ESArray<Any>([value]), branch];
      const length = value.value;
      if (typeof length !== 'number') return arrayBoundary('Array constructor open length');
      if (!Number.isInteger(length) || length < 0 || length > 0xffffffff) {
        return [ThrownValue(createError('RangeError', ESString('Invalid array length'))), branch];
      }
      if (length > 4096) throw new ExecutionBudgetError('Array constructor exceeds 4096 positions');
      return [ESArray<Any>(new Array<Any>(length)), branch];
    });
  }));
  Object.assign(constructor, {
    unmodeledPropertyReads: ['from', 'fromAsync', 'of', 'caller', 'arguments'],
    unmodeledPropertyWrites: ['prototype', 'length', 'name', 'caller', 'arguments', 'from', 'fromAsync', 'isArray', 'of'],
    unmodeledOwnPropertyInspection: 'Array constructor descriptors'
  });
  Object.assign(constructor.properties, {
    prototype: getArrayPrototype(), name: ESString('Array'), length: ESNumber(1),
    isArray: method('isArray', 1, function*(_self, args, context) {
      return withValue(args[0] || Undefined, context, (value, branch) => {
        if (!isSearchValue(value)) return arrayBoundary('isArray unclassified value');
        return [ESBoolean(isArray(value)), branch];
      });
    })
  });
  return constructor;
}
