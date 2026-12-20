import { execFileSync } from 'child_process';
import { evaluateCode, nodeInitialExecutionContext } from '../src';
import { Array as ESArray } from '../src/array/Array';
import { ESBoolean } from '../src/boolean/ESBoolean';
import { isExecutionBoundary, isForkedCompletion } from '../src/execution-context/Completion';
import { ExecutionContext, setVariablesInScope } from '../src/execution-context/ExecutionContext';
import { getArrayElements } from '../src/execution-context/Heap';
import { opaqueReference } from '../src/execution-context/opaque-reference';
import { randomNumber, resolveBoolean } from '../src/symbolic';
import { Any, ESNumber } from '../src/types';
import { assertPinnedNode } from './commonjs/oracle';

beforeAll(assertPinnedNode);
function run(source: string, inputs: { [name: string]: Any } = {}) {
  return evaluateCode(source, setVariablesInScope(nodeInitialExecutionContext, inputs));
}

test.each([
  `const a = []; let caught = false;
   try { new a.splice(); } catch(e) { caught = e instanceof TypeError; }
   const proof = caught && a.splice === Array.prototype.splice && a.splice === [].splice &&
     !a.hasOwnProperty('splice') && a.splice.name === 'splice' && a.splice.length === 2 &&
     a.splice.prototype === undefined;`,
  `const x = {}, a = [1, x, undefined, 4], alias = a; a.tag = 7;
   const d = a.splice(-3.8, 2.9, x, 3, 9); d[0].n = 5;
   const proof = d !== a && d.length === 2 && d[0] === x && d[1] === undefined &&
     d.hasOwnProperty("1") && alias.length === 5 && a.tag === 7 && a[0] === 1 &&
     a[1].n === 5 && a[2] === 3 && a[3] === 9 && a[4] === 4;`,
  `const a = [1,2,3], e = a.splice(), z = a.splice(1, undefined), d = a.splice("1");
   const proof = e !== z && !e.length && !z.length && d.length === 2 && d[0] === 2 && d[1] === 3 &&
     a.length === 1 && !a.hasOwnProperty("1") && !a.hasOwnProperty("2");`,
  `const a = [2]; a.splice(Infinity, -3, 3); a.splice(-Infinity, NaN, 1);
   const d = a.splice(true, Infinity);
   const proof = a.length === 1 && a[0] === 1 && d.length === 2 && d[0] === 2 && d[1] === 3;`,
  `const apply = Function.prototype.bind.call(Function.prototype.apply, Array.prototype.splice);
   const a = ["X","get"]; const d = apply(a,[0,1,"Map","prototype"]);
   const proof = d[0] === "X" && a[0] === "Map" && a[1] === "prototype" && a[2] === "get";`,
  `const a = [1,2]; function arg(){a[0] = 8; return a;}
   const d = a.splice(null, 1, arg()); const proof = d[0] === 8 && a[0] === a && a[1] === 2;`,
  ...['null','undefined'].map(base => `let caught = false; try { Array.prototype.splice.call(${base}); }
    catch(e){caught = e instanceof TypeError;} const proof = caught;`)
])('dense splice agrees with pinned Node on %s', source => {
  const native = execFileSync(process.env.PROPHET_NODE_BINARY || process.execPath,
    ['-e', source + ';process.stdout.write(JSON.stringify(proof));'],
    { encoding: 'utf8', timeout: 10000, env: { ...process.env, NODE_OPTIONS: '', NODE_PATH: '' } });
  expect(native).toBe('true');
  const result = run(source);
  expect(isExecutionBoundary(result[0])).toBe(false);
  expect(result[1].value.scope.proof).toMatchObject({ value: true });
});

test.each([
  `const a = [1,2], b = [3]; const d = (flag ? a : b).splice(0,1,7);
   const proof = flag ? d[0] === 1 && a[0] === 7 && b[0] === 3 : d[0] === 3 && a[0] === 1 && b[0] === 7;`,
  `const a = [1,2]; const d = a.splice(flag ? 0 : -1, 1, 8);
   const proof = flag ? d[0] === 1 && a[0] === 8 : d[0] === 2 && a[1] === 8;`,
  `const a = [1,2]; const d = a.splice(0, flag ? 1 : 2);
   const proof = flag ? d.length === 1 && a.length === 1 : d.length === 2 && a.length === 0;`
])('conditional splice preserves aliases and branch correlation on %s', source => {
  const [, context] = run(source, { flag: ESBoolean() });
  expect(resolveBoolean(context.value.scope.proof as ReturnType<typeof ESBoolean>, context.value.knowledge)).toBe(true);
});

test('splice preserves symbolic items and persistent snapshots', () => {
  const prior = randomNumber(), next = randomNumber(), a = ESArray([prior]);
  const [, context] = run(`const d = a.splice(0,1,next);
    const proof = d[0] === prior && a[0] === next; const unknown = d[0] === a[0];`, { a, prior, next });
  expect(getArrayElements(a, nodeInitialExecutionContext)).toEqual([prior]);
  expect(getArrayElements(a, context)).toEqual([next]);
  expect(resolveBoolean(context.value.scope.proof as ReturnType<typeof ESBoolean>, context.value.knowledge)).toBe(true);
  expect(resolveBoolean(context.value.scope.unknown as ReturnType<typeof ESBoolean>, context.value.knowledge)).toBeUndefined();
});

test.each([
  '[,].splice(0)', 'a.constructor = {}; a.splice(0)', 'a.splice(open)', 'a.splice(0, open)',
  'a.splice({valueOf(){return 1;}})', 'Array.prototype.splice.call({length:1})',
  'Array.prototype.splice.call(opaque)', 'Array.prototype.splice(0)', 'large.splice(0)', 'full.splice(0,0,1)'
])('splice stops before unsafe mutation and preserves sibling on %s', operation => {
  const a = ESArray([ESNumber(1)]);
  const [done] = run(`let marker = 0; if (flag) { marker = 1; ${operation}; } else { marker = 2; }`,
    { a, flag: ESBoolean(), open: randomNumber(), opaque: opaqueReference(ESArray([])),
      large: ESArray(new Array(1025).fill(ESNumber(1))), full: ESArray(new Array(1024).fill(ESNumber(1))) });
  if (!isForkedCompletion(done)) throw new Error('expected fork');
  expect(isExecutionBoundary(done.consequent[0])).toBe(true);
  expect(done.consequent[1].value.scope.marker).toMatchObject({ value: 1 });
  expect(getArrayElements(a, done.consequent[1])).toEqual([ESNumber(1)]);
  expect(done.alternate[1].value.scope.marker).toMatchObject({ value: 2 });
});

test("a merged index and its deleted copy preserve the same selection", () => {
  const [done, after] = run(`
    const a=[1]; if (flag) a[0]=2;
    const direct=a[0], deleted=a.splice(0);
    const proof=deleted[0]===direct && (flag ? direct===2 : direct===1);
  `, {flag:ESBoolean()});
  expect(isExecutionBoundary(done)).toBe(false);
  expect(after.value.scope.proof).toMatchObject({value:true});
});

test("incoherent heap entries stop before removing or returning the wrong value", () => {
  const item=ESNumber(1);
  for (const entry of [
    {properties:{length:ESNumber(1), "0":ESNumber(2)}, elements:[item]},
    {properties:{length:ESNumber(1), "0":item, "1":item}, elements:[item]},
    {properties:{length:ESNumber(1), "0":item}, elements:{0:item,length:1}},
    {properties:{length:ESNumber(1), "0":item}, elements:[item], presence:{length:ESBoolean(false)}}
  ]) {
    const a=ESArray([item]);
    const ctx=ExecutionContext({...nodeInitialExecutionContext.value,heap:new Map([[a,entry]])});
    const [done,after]=evaluateCode("a.splice(0);",setVariablesInScope(ctx,{a}));
    expect(isExecutionBoundary(done) && done.kind).toBe("unsupported");
    expect(getArrayElements(a,after)).toBe(entry.elements);
  }
});
