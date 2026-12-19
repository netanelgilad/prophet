import { Any, ESNumber, TESNumber, Type, Undefined, WithProperties, isESNull, isESNumber, TESBoolean } from "../types";
import { TExecutionContext } from "../execution-context/ExecutionContext";
import { CollectionRegion, Fact, Knowledge } from "../symbolic/model";
import { compareNumbers, exactIntegerEndpoint, numberBounds, selectValue, strictEquality, negate } from "../symbolic";
import { ESBoolean } from "../boolean/ESBoolean";
import { arithmeticNumber } from "../symbolic/arithmetic";
import { UnsupportedAnalysisError } from "../execution-context/analysis-failure";
import { getProperties, ownPropertyPresence, isArrayIndex, writeSymbolicArraySnapshot } from "../execution-context/Heap";
import { prototypeOf } from "../Object/prototype";
import { getObjectPrototype } from "../Object/prototype";
import { Array as ESArray, TArray } from "./Array";
import { getArrayPrototype, hasDefaultArrayPrototypeIndexedLookup } from "./prototype";

const maximumArrayLength = 0xffffffff;
const maxIndexedTerms = 256;
const maxIndexedLookupKeys = 256;
const maxIndexedGuardFacts = 128;
const maximumStoredIndices = 128;

// The sequence identifies an immutable snapshot of primitive elements. Reads
// are memoized by absolute offset, so independent slices retain element identity.
type SymbolicStore = { index: TESNumber; offset: number; value: TESNumber; guard: TESBoolean };

export type SymbolicSequence = {
  id: object;
  // Store snapshots always refer directly to an immutable base, never a chain.
  base?: SymbolicSequence;
  stores?: ReadonlyArray<SymbolicStore>;
  element: TESNumber;
  reads: Map<number, TESNumber>;
  length?: TESNumber;
  indexedReads: Map<TESNumber, Map<number, TESNumber>>;
};

export type SymbolicArrayShape = {
  kind: "symbolic";
  sequence: SymbolicSequence;
  offset: number;
  minimumLength: number;
  maximumLength: number;
  length?: TESNumber;
};

export type SymbolicNumberArray = Type<"array"> & TArray<TESNumber> &
  WithProperties<{ length: TESNumber }> & { shape: SymbolicArrayShape };

export function symbolicNumberArray(options: {
  minimumLength?: number;
  maximumLength?: number;
  element: TESNumber;
}): SymbolicNumberArray {
  const minimumLength = options.minimumLength === undefined ? 0 : options.minimumLength;
  const maximumLength = options.maximumLength === undefined ? maximumArrayLength : options.maximumLength;
  if (!Number.isInteger(minimumLength) || !Number.isInteger(maximumLength) ||
      minimumLength < 0 || maximumLength > maximumArrayLength || minimumLength > maximumLength) {
    throw new RangeError("Symbolic array lengths require ordered nonnegative uint32 bounds");
  }
  return createView({
    kind: "symbolic",
    sequence: { id: {}, element: cloneTemplate(options.element), reads: new Map(),
      indexedReads: new Map() },
    offset: 0,
    minimumLength,
    maximumLength
  });
}

export function getSymbolicArrayShape(
  value: Any,
  context?: TExecutionContext
): SymbolicArrayShape | undefined {
  let shape = (value as TArray<any>).shape;
  if (!shape || shape.kind !== "symbolic") return undefined;
  if (context && context.value.heap && context.value.heap.has(value)) {
    const stored = context.value.heap.get(value)!.symbolicArray;
    if (!stored) throw new UnsupportedAnalysisError("Symbolic array writes are not yet supported");
    shape = stored;
  }
  if (context && shape.length &&
      getProperties(value as WithProperties, context).length !== shape.length) {
    throw new UnsupportedAnalysisError("Symbolic array length changed outside its snapshot");
  }
  return shape;
}

export function symbolicArrayRegion(value: Any, context?: TExecutionContext): CollectionRegion | undefined {
  const shape = getSymbolicArrayShape(value, context);
  return shape && !shape.sequence.stores ? {
    id: shape.sequence.id,
    start: shape.offset,
    end: shape.offset + shape.maximumLength
  } : undefined;
}

export function symbolicActualArrayRegion(
  value: Any, context: TExecutionContext
): CollectionRegion | undefined {
  const shape = getSymbolicArrayShape(value, context);
  if (!shape || shape.sequence.stores || !shape.sequence.length) return undefined;
  if (compareNumbers(ESNumber(shape.offset), shape.sequence.length, "<=",
    context.value.knowledge || []).value !== true) return undefined;
  return { id: shape.sequence.id, start: shape.offset,
    end: { base: shape.sequence.length, offset: 0 } };
}

function unsupported(message: string): never {
  throw new UnsupportedAnalysisError("Symbolic indexed read: " + message);
}

// The shortcut represents an immutable dense own data element. A custom
// receiver/prototype or a declared partial indexed lookup is not this model.
export function assertSymbolicIndexedLookup(
  array: Any, name: string | undefined, context: TExecutionContext
): void {
  getSymbolicArrayShape(array, context);
  const receiver = array as WithProperties;
  const properties = getProperties(receiver, context);
  const hasIndexedOwn = () => {
    if (name !== undefined) return Object.prototype.hasOwnProperty.call(properties, name);
    let visited = 0;
    for (const key in properties) {
      if (!Object.prototype.hasOwnProperty.call(properties, key)) continue;
      if (++visited > maxIndexedLookupKeys || isArrayIndex(key)) return true;
    }
    return false;
  };
  if (receiver.propertyAccess || receiver.unknownProperties || receiver.unmodeledPrototype ||
      receiver.prototype !== getArrayPrototype() ||
      (receiver.unmodeledPropertyReads || []).length > maxIndexedLookupKeys ||
      (receiver.unmodeledPropertyReads || []).some(read =>
        name === undefined ? isArrayIndex(read) : read === name) ||
      hasIndexedOwn()) {
    unsupported("receiver has an unverified indexed lookup");
  }
}

function noInheritedIndex(array: Any, name: string | undefined,
  context: TExecutionContext): boolean {
  let prototype = prototypeOf(array, context);
  const seen = new Set<Any>();
  while (!isESNull(prototype)) {
    if (seen.has(prototype) || prototype !== getArrayPrototype() &&
        prototype !== getObjectPrototype()) return false;
    seen.add(prototype);
    const object = prototype as WithProperties;
    if (object.propertyAccess && !hasDefaultArrayPrototypeIndexedLookup(prototype) ||
        object.unknownProperties || object.unmodeledPrototype ||
        (object.unmodeledPropertyReads || []).length > maxIndexedLookupKeys ||
        (object.unmodeledPropertyReads || []).some(read =>
          name === undefined ? isArrayIndex(read) : read === name)) return false;
    const properties = getProperties(object, context);
    if (name !== undefined) {
      if (Object.prototype.hasOwnProperty.call(properties, name) &&
          ownPropertyPresence(object, name, context).value !== false) return false;
    } else {
      let visited = 0;
      for (const key in properties) {
        if (!Object.prototype.hasOwnProperty.call(properties, key)) continue;
        if (++visited > maxIndexedLookupKeys) return false;
        if (isArrayIndex(key) && ownPropertyPresence(object, key, context).value !== false) return false;
      }
    }
    prototype = prototypeOf(prototype, context);
  }
  return true;
}

// Dense sequence storage has own indices even though its lazy property map
// contains no expanded elements. Preserve the actual length condition rather
// than confusing a missing map key with a hole in the represented array.
export function symbolicOwnIndexPresence(
  array: Any, index: number, context: TExecutionContext
): TESBoolean | undefined {
  const shape = getSymbolicArrayShape(array, context);
  if (!shape) return undefined;
  if ((array as WithProperties).unmodeledOwnPropertyInspection) {
    throw new UnsupportedAnalysisError("Symbolic array own-property inspection is unmodeled");
  }
  assertSymbolicIndexedLookup(array, String(index), context);
  if ((context.value.knowledge || []).length > maxIndexedGuardFacts) {
    throw new UnsupportedAnalysisError("Symbolic array own-property guard fact budget exhausted");
  }
  return indexPresence(shape, ESNumber(index), context.value.knowledge || []);
}

// All callers establish a nonnegative array index and perform their own
// operation-specific admission checks before using this shared predicate.
function indexPresence(shape: SymbolicArrayShape, index: TESNumber, knowledge: Knowledge): TESBoolean {
  // Preserve facts learned directly about a clipped view's length; its relation
  // to the root need not yet be representable by the arithmetic reasoner.
  const direct = compareNumbers(index, shape.length!, "<", knowledge);
  if (direct.value !== undefined || !shape.sequence.length ||
      shape.offset === 0 && shape.sequence.length === shape.length) return direct;
  // For nonnegative indices, i < max(rootLength-offset,0) is equivalent to
  // offset+i < rootLength, including empty suffixes. Numeric offset addition
  // stays exact in the supported uint32 index/length domain.
  const position = shape.offset === 0 ? index : index.value !== undefined ?
    ESNumber(shape.offset + index.value) : arithmeticNumber("+", index, ESNumber(shape.offset), knowledge);
  return compareNumbers(position, shape.sequence.length, "<", knowledge);
}

export function symbolicIndexPresence(array: Any, index: number,
  context: TExecutionContext): boolean | undefined {
  const shape = getSymbolicArrayShape(array, context);
  return shape && indexPresence(shape, ESNumber(index), context.value.knowledge || []).value;
}

// Host undefined means this helper does not handle the array representation;
// language Undefined is the actual result of a read outside the array's length.
export function readSymbolicIndex(
  array: Any,
  index: number | TESNumber,
  context: TExecutionContext
): Any | undefined {
  const shape = getSymbolicArrayShape(array, context);
  if (!shape) return undefined;
  if (typeof index !== "number") return readIndexedTerm(array, index, context);
  if (!Number.isInteger(index) || index < 0) {
    throw new Error("Symbolic array reads require nonnegative integer indices");
  }
  assertSymbolicIndexedLookup(array, String(index), context);
  const knowledge = context.value.knowledge || [];
  const present = indexPresence(shape, ESNumber(index), knowledge);
  if (present.value !== true && !noInheritedIndex(array, String(index), context)) {
    unsupported("possible inherited indexed lookup");
  }
  if (present.value === false) return Undefined;
  const element = readSequenceElement(shape.sequence, shape.offset + index, knowledge);
  return present.value === true ? element : selectValue(present, element, Undefined, knowledge);
}

function readSequenceElement(sequence: SymbolicSequence, absoluteIndex: number, knowledge: Knowledge = []): TESNumber {
  if (sequence.stores) {
    assertStoreSnapshot(sequence);
    return readStores(sequence.stores, ESNumber(absoluteIndex), 0,
      readSequenceElement(sequence.base!, absoluteIndex), knowledge);
  }
  let element = sequence.reads.get(absoluteIndex);
  if (!element) {
    element = cloneTemplate(sequence.element);
    element.expression = { kind: "indexed-element", sequence: sequence.id,
      index: ESNumber(absoluteIndex), offset: 0 };
    element.knowledge = (element.knowledge || []).concat({
      kind: "member", collection: { id: sequence.id, start: absoluteIndex, end: absoluteIndex + 1 }, element
    });
    sequence.reads.set(absoluteIndex, element);
  }
  return element;
}

function readIndexedTerm(array: Any, index: TESNumber, context: TExecutionContext): TESNumber {
  const shape = getSymbolicArrayShape(array, context)!;
  const knowledge = context.value.knowledge || [];
  if (knowledge.length > maxIndexedGuardFacts ||
      (index.knowledge || []).length > maxIndexedGuardFacts) {
    unsupported("indexed read guard fact budget exhausted");
  }
  assertSymbolicIndexedLookup(array, undefined, context);
  if (!noInheritedIndex(array, undefined, context)) {
    unsupported("symbolic key may reach an inherited indexed lookup");
  }
  if (!exactIntegerEndpoint(index, knowledge) ||
      compareNumbers(index, ESNumber(0), ">=", knowledge).value !== true ||
      compareNumbers(index, ESNumber(0xffffffff), "<", knowledge).value !== true) {
    unsupported("index must be a proved nonnegative uint32 array index");
  }
  if (indexPresence(shape, index, knowledge).value !== true) {
    unsupported("index presence in the actual view length is unproved");
  }
  return readIndexedSequence(shape, index, knowledge);
}

function readIndexedSequence(shape: SymbolicArrayShape, index: TESNumber, knowledge: Knowledge): TESNumber {
  if (shape.sequence.stores) {
    assertStoreSnapshot(shape.sequence);
    return readStores(shape.sequence.stores, index, shape.offset,
      readIndexedSequence({ ...shape, sequence: shape.sequence.base! }, index, knowledge), knowledge);
  }

  let offsets = shape.sequence.indexedReads.get(index);
  if (offsets && offsets.has(shape.offset)) return offsets.get(shape.offset)!;
  if (shape.sequence.indexedReads.size >= maxIndexedTerms && !offsets ||
      offsets && offsets.size >= maxIndexedTerms) {
    unsupported("indexed read term budget exhausted");
  }
  const bounds = numberBounds(index, index.knowledge || []);
  let element: TESNumber;
  let sharedConcreteElement = false;
  // Two concrete possibilities are a bounded ordinary selection. This is
  // never used for the arbitrary uint32-range path.
  if (bounds.lower && bounds.upper && bounds.lower.inclusive && bounds.upper.inclusive &&
      bounds.upper.value === bounds.lower.value + 1 &&
      shape.minimumLength > bounds.upper.value) {
    const lower = bounds.lower.value, upper = bounds.upper.value;
    const first = readSequenceElement(shape.sequence, shape.offset + lower);
    const second = readSequenceElement(shape.sequence, shape.offset + upper);
    const condition = strictEquality(index, ESNumber(lower), knowledge);
    // A resolved selection can return a cached concrete element. Its facts
    // belong to its concrete position, so never append this key's membership
    // to that shared object.
    if (condition.value !== undefined) {
      return condition.value ? first : second;
    }
    element = selectValue(condition, first, second, knowledge) as TESNumber;
    sharedConcreteElement = element === first || element === second;
  } else {
    element = cloneTemplate(shape.sequence.element);
    element.expression = { kind: "indexed-element", sequence: shape.sequence.id,
      index, offset: shape.offset };
  }
  if (!sharedConcreteElement) {
    element.knowledge = (element.knowledge || []).concat({
      kind: "member", collection: { id: shape.sequence.id,
        index: { base: index, offset: shape.offset } }, element
    });
  }
  if (!offsets) {
    offsets = new Map();
    shape.sequence.indexedReads.set(index, offsets);
  }
  offsets.set(shape.offset, element);
  return element;
}

export function sliceSymbolicArray(
  array: Any,
  start: number,
  context: TExecutionContext
): SymbolicNumberArray {
  const shape = getSymbolicArrayShape(array, context);
  if (!shape) throw new Error("Expected a symbolic dense array");
  const normalizedStart = Number.isNaN(start) ? 0 : Math.trunc(start);
  if (normalizedStart < 0) {
    throw new Error("Symbolic Array.slice requires a nonnegative start");
  }
  const parentLength = (array as SymbolicNumberArray).properties.length;
  const bounds = refinedLengthBounds(shape, parentLength, context);
  const skip = Math.min(normalizedStart, bounds.maximumLength);
  const child = createView({
    kind: "symbolic",
    sequence: shape.sequence,
    offset: shape.offset + skip,
    minimumLength: Math.max(0, bounds.minimumLength - skip),
    maximumLength: Math.max(0, bounds.maximumLength - skip)
  });
  if (skip === 0) {
    child.properties.length = parentLength;
    child.shape.length = parentLength;
    return child;
  }
  const childLength = child.properties.length;
  childLength.knowledge = (childLength.knowledge || []).concat({
    kind: "order", left: childLength, right: parentLength,
    strict: skip > 0 && bounds.minimumLength > skip
  });
  if (childLength.value === undefined && bounds.minimumLength >= skip) {
    childLength.expression = {
      kind: "binary", operator: "-", left: parentLength, right: ESNumber(skip)
    };
  }
  return child;
}

function createView(shape: SymbolicArrayShape): SymbolicNumberArray {
  const array = ESArray<TESNumber>();
  const length = boundedLength(shape.minimumLength, shape.maximumLength);
  shape.length = length;
  if (shape.offset === 0 && !shape.sequence.length) shape.sequence.length = length;
  return {
    ...array,
    type: "array",
    shape,
    properties: { ...array.properties, length }
  };
}

function boundedLength(minimum: number, maximum: number): TESNumber {
  if (minimum === maximum) return ESNumber(minimum);
  const length = ESNumber();
  length.knowledge = [
    { kind: "finite", subject: length },
    { kind: "integer", subject: length },
    { kind: "order", left: ESNumber(minimum), right: length, strict: false },
    { kind: "order", left: length, right: ESNumber(maximum), strict: false }
  ];
  return length;
}

function refinedLengthBounds(
  shape: SymbolicArrayShape,
  length: TESNumber,
  context: TExecutionContext
): { minimumLength: number; maximumLength: number } {
  let minimumLength = shape.minimumLength;
  let maximumLength = shape.maximumLength;
  const bounds = numberBounds(length, context.value.knowledge || []);
  if (bounds.lower) {
    minimumLength = Math.max(minimumLength,
      bounds.lower.inclusive ? Math.ceil(bounds.lower.value) : Math.floor(bounds.lower.value) + 1);
  }
  if (bounds.upper) {
    maximumLength = Math.min(maximumLength,
      bounds.upper.inclusive ? Math.floor(bounds.upper.value) : Math.ceil(bounds.upper.value) - 1);
  }
  return { minimumLength, maximumLength };
}

function cloneTemplate(template: TESNumber): TESNumber {
  if (template.type !== "number" || template.expression || Object.keys(template.properties).length) {
    throw new Error("Symbolic array elements require a plain numeric template");
  }
  const result = ESNumber(template.value);
  result.knowledge = (template.knowledge || []).map((fact): Fact => {
    if ((fact.kind === "finite" || fact.kind === "notNaN" || fact.kind === "integer") &&
        fact.subject === template) {
      return { kind: fact.kind, subject: result };
    }
    if (fact.kind === "order") {
      const leftIsTemplate = fact.left === template;
      const rightIsTemplate = fact.right === template;
      const bound = leftIsTemplate ? fact.right : fact.left;
      if (leftIsTemplate !== rightIsTemplate && typeof bound.value === "number" &&
          !Number.isNaN(bound.value) && !bound.expression && !Object.keys(bound.properties).length) {
        return {
          kind: "order", strict: fact.strict,
          left: leftIsTemplate ? result : ESNumber(bound.value),
          right: rightIsTemplate ? result : ESNumber(bound.value)
        };
      }
    }
    throw new Error("Symbolic array element templates require only local numeric facts and literal bounds");
  });
  return result;
}

// Guards and position terms remain bounded before any general solver calls.
const maximumStoreGuardNodes = 256;
const maximumStoreGuardDepth = 16;
function assertStoreTerms(values: ReadonlyArray<Any>, maximumNodes: number, maximumDepth: number): void {
  const heights = new Map<Any,number>(), active = new Set<Any>();
  let nodes = 0;
  const visit = (value: Any, depth: number): number => {
    const known = heights.get(value);
    if (depth > maximumDepth || known !== undefined && depth+known > maximumDepth)
      throw new SymbolicArrayStoreJoinError("Symbolic array store guard depth budget exhausted");
    if (known !== undefined) return known;
    if (active.has(value) || ++nodes > maximumNodes)
      throw new SymbolicArrayStoreJoinError("Symbolic array store guard node budget exhausted");
    active.add(value);
    const expression = (value as TESBoolean).expression;
    const children: Any[] = [];
    if (expression) switch (expression.kind) {
      case "select": children.push(expression.condition,expression.consequent,expression.alternate); break;
      case "compare": children.push(expression.left,expression.right); if(expression.refinement)children.push(expression.refinement); break;
      case "strict-equal": case "binary": children.push(expression.left,expression.right); break;
      case "not": case "unary": case "truthy": case "typeof": children.push(expression.operand); break;
      case "indexed-element": children.push(expression.index); break;
      case "string-slice": children.push(expression.operand,expression.start); if(expression.end)children.push(expression.end); break;
      default: break;
    }
    let height = 0;
    for (const child of children) height = Math.max(height,visit(child,depth+1)+1);
    active.delete(value); heights.set(value,height); return height;
  };
  for (const value of values) visit(value,0);
}
function assertStoreGuards(stores: ReadonlyArray<SymbolicStore>, extra?: TESBoolean): void {
  const guards: Any[] = stores.map(store=>store.guard);
  if (extra) guards.push(extra);
  assertStoreTerms(guards,maximumStoreGuardNodes,maximumStoreGuardDepth);
}
function assertStorePosition(index: TESNumber): void {
  assertStoreTerms([index],64,8);
}

function assertStoreSnapshot(sequence: SymbolicSequence): void {
  if (!sequence.base || sequence.base.base || sequence.base.stores || !sequence.stores ||
      sequence.stores.length > maximumStoredIndices) {
    throw new UnsupportedAnalysisError("Symbolic array store snapshot exceeds its supported representation");
  }
  assertStoreGuards(sequence.stores);
  for (const store of sequence.stores) assertStorePosition(store.index);
}

function storeSequence(base: SymbolicSequence, stores: ReadonlyArray<SymbolicStore>): SymbolicSequence {
  return { id: {}, base, stores, element: base.element, length: base.length, reads: new Map(), indexedReads: new Map() };
}

function storePosition(index: TESNumber, offset: number, knowledge: Knowledge): TESNumber {
  return offset === 0 ? index : arithmeticNumber("+", index, ESNumber(offset), knowledge);
}

function sameStorePosition(left: TESNumber, leftOffset: number, right: TESNumber,
  rightOffset: number, knowledge: Knowledge): TESBoolean {
  // Translate a literal position into the other view's coordinates. This
  // preserves the original key equality guard (i === 0, rather than i+2 === 2).
  if (right.value !== undefined) return strictEquality(left,ESNumber(right.value+rightOffset-leftOffset),knowledge);
  if (left.value !== undefined) return strictEquality(ESNumber(left.value+leftOffset-rightOffset),right,knowledge);
  if (leftOffset === rightOffset) {
    const direct = strictEquality(left,right,knowledge);
    if (direct.value !== undefined) return direct;
  }
  const a = storePosition(left,leftOffset,knowledge), b = storePosition(right,rightOffset,knowledge);
  const equality = strictEquality(a,b,knowledge);
  if (equality.value !== undefined) return equality;
  const first = exactIntegerEndpoint(a,knowledge), second = exactIntegerEndpoint(b,knowledge);
  if (first && second && (first.base === second.base || !!first.base.id && first.base.id === second.base.id) && first.offset === second.offset)
    return ESBoolean(true);
  return equality;
}

function readStores(stores: ReadonlyArray<SymbolicStore>, index: TESNumber, offset: number,
  baseValue: TESNumber, knowledge: Knowledge): TESNumber {
  assertStoreGuards(stores);
  assertStorePosition(index);
  let result = baseValue;
  for (const store of stores) {
    const matches = sameStorePosition(index,offset,store.index,store.offset,knowledge);
    const changed = selectValue(matches,store.value,result,knowledge) as TESNumber;
    result = selectValue(store.guard,changed,result,knowledge) as TESNumber;
  }
  // Selected replacement values never acquire immutable-base membership facts.
  return result;
}

export function assignSymbolicArray(
  array: Any, name: string | TESNumber, assigned: Any, context: TExecutionContext
): [Any, TExecutionContext] {
  const shape = getSymbolicArrayShape(array, context)!;
  const receiver = array as WithProperties;
  const symbolic = typeof name !== "string";
  if ((!symbolic && !isArrayIndex(name as string)) || !isESNumber(assigned)) {
    throw new UnsupportedAnalysisError("Symbolic array stores require a present integer index and numeric value");
  }
  if (receiver.unmodeledOwnPropertyInspection || receiver.unmodeledPropertyWrites && receiver.unmodeledPropertyWrites.length) {
    throw new UnsupportedAnalysisError("Symbolic array stores require ordinary writable own elements");
  }
  assertSymbolicIndexedLookup(array, symbolic ? undefined : name as string, context);
  const knowledge = context.value.knowledge || [];
  const index = symbolic ? name as TESNumber : ESNumber(Number(name));
  if (knowledge.length > maxIndexedGuardFacts || (index.knowledge || []).length > maxIndexedGuardFacts) {
    throw new UnsupportedAnalysisError("Symbolic array store guard fact budget exhausted");
  }
  assertStorePosition(index);
  if (symbolic && (!exactIntegerEndpoint(index,knowledge) ||
      compareNumbers(index,ESNumber(0),">=",knowledge).value !== true ||
      compareNumbers(index,ESNumber(0xffffffff),"<",knowledge).value !== true)) {
    throw new UnsupportedAnalysisError("Symbolic array store index must be a proved nonnegative uint32 integer");
  }
  if (indexPresence(shape,index,knowledge).value !== true) {
    throw new UnsupportedAnalysisError("Symbolic array store index presence is unproved");
  }
  if (shape.sequence.stores) assertStoreSnapshot(shape.sequence);
  const prior = shape.sequence.stores || [];
  // Only unconditional identical positions can be superseded without retaining
  // history. This preserves repeated concrete overwrites at the record cap.
  const position = storePosition(index,shape.offset,knowledge);
  const stores = prior.filter(store => {
    if (store.guard.value !== true) return true;
    if (store.offset === shape.offset && (store.index === index || !!store.index.id && store.index.id === index.id)) return false;
    const other = storePosition(store.index,store.offset,knowledge);
    if (position === other || !!position.id && position.id === other.id ||
        position.value !== undefined && other.value !== undefined && position.value === other.value) return false;
    // Reconstructed exact integer expressions can denote the same position
    // without sharing identity. This write's path facts establish equivalence;
    // a later branch join guards its resulting snapshot before exposing it.
    return sameStorePosition(index,shape.offset,store.index,store.offset,knowledge).value !== true;
  });
  if (stores.length >= maximumStoredIndices) throw new UnsupportedAnalysisError("Symbolic array store index budget exhausted");
  stores.push({index,offset:shape.offset,value:assigned,guard:ESBoolean(true)});
  const sequence = storeSequence(shape.sequence.base || shape.sequence,stores);
  return [assigned,writeSymbolicArraySnapshot(receiver,{...shape,sequence},context)];
}

export class SymbolicArrayStoreJoinError extends UnsupportedAnalysisError {}

export function mergeSymbolicArrayStores(
  condition: TESBoolean, left: SymbolicArrayShape, right: SymbolicArrayShape, knowledge: Knowledge
): SymbolicArrayShape {
  if (left === right || left.sequence === right.sequence) return left;
  if (left.sequence.stores) assertStoreSnapshot(left.sequence);
  if (right.sequence.stores) assertStoreSnapshot(right.sequence);
  const base = left.sequence.base || left.sequence;
  if (base !== (right.sequence.base || right.sequence) || left.offset !== right.offset || left.length !== right.length) {
    throw new SymbolicArrayStoreJoinError("Symbolic array store joins require the same base and view length");
  }
  const first = left.sequence.stores || [], second = right.sequence.stores || [];
  assertStoreGuards(first,condition); assertStoreGuards(second,condition);
  // Retain the previous concrete union capacity even when both branches changed
  // all 128 positions: the conditional values need only one record per key.
  if (first.every(store=>store.index.value !== undefined) && second.every(store=>store.index.value !== undefined)) {
    const indices = new Set<number>();
    for (const store of first.concat(second)) {
      indices.add(store.index.value!+store.offset);
      if (indices.size > maximumStoredIndices) throw new SymbolicArrayStoreJoinError("Symbolic array store join index budget exhausted");
    }
    const stores: SymbolicStore[] = [];
    for (const index of indices) stores.push({index:ESNumber(index),offset:0,guard:ESBoolean(true),
      value:selectValue(condition,readSequenceElement(left.sequence,index,knowledge),
        readSequenceElement(right.sequence,index,knowledge),knowledge) as TESNumber});
    return {...left,sequence:storeSequence(base,stores)};
  }
  let common = 0;
  while (common < first.length && common < second.length && first[common] === second[common]) common++;
  if (first.length + second.length - common > maximumStoredIndices)
    throw new SymbolicArrayStoreJoinError("Symbolic array store join index budget exhausted");
  const stores = first.slice(0,common);
  const append = (tail: ReadonlyArray<SymbolicStore>, guard: TESBoolean) => {
    for (let i=common;i<tail.length;i++) {
      // Construct conjunction as a shared Boolean DAG, without opening choices.
      const prior = tail[i];
      const combined: TESBoolean = prior.guard.value === true ? guard :
        {...ESBoolean(),expression:{kind:"select",condition:guard,consequent:prior.guard,alternate:ESBoolean(false)}};
      stores.push({...prior,guard:combined});
    }
  };
  append(first,condition); append(second,negate(condition,knowledge));
  assertStoreGuards(stores);
  return {...left,sequence:storeSequence(base,stores)};
}
