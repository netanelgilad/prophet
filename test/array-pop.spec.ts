import { execFileSync } from 'child_process';
import { evaluateCode, isExecutionBoundary, isForkedCompletion, nodeInitialExecutionContext } from '../src';
import { Array as ESArray, ArrayValue } from '../src/array/Array';
import { ESBoolean } from '../src/boolean/ESBoolean';
import { ExecutionContext, setVariablesInScope } from '../src/execution-context/ExecutionContext';
import { getArrayElements } from '../src/execution-context/Heap';
import { opaqueReference } from '../src/execution-context/opaque-reference';
import { resolveBoolean } from '../src/symbolic';
import { Any, ESNumber, TESBoolean } from '../src/types';
import { assertPinnedNode } from './commonjs/oracle';

beforeAll(assertPinnedNode);
function run(source: string, inputs: Record<string, Any> = {}) {
  return evaluateCode(source, setVariablesInScope(nodeInitialExecutionContext, {flag: ESBoolean(), ...inputs}));
}

for (const source of [
  'const f=[].pop;let caught=false;try{new f();}catch(e){caught=e instanceof TypeError;}' +
  'const proof=caught && f===Array.prototype.pop && f.name==="pop" && f.length===0 && f.prototype===undefined;',
  'const a=[];const proof=a.pop()===undefined && a.length===0 && !a.hasOwnProperty("0");',
  'const x={},a=[1,x],alias=a; a.tag=7; const v=a.pop();v.changed=true;' +
  'const proof=v===x && x.changed && a.length===1 && !(1 in alias) && alias[0]===1 && a.tag===7;',
  'const a=[,undefined,,];const v=a.pop();const proof=v===undefined && a.length===2 && a.hasOwnProperty("1") && ' +
  'a.pop()===undefined && !a.hasOwnProperty("1") && !(0 in a);',
  'const a=[0,1];const got=Array.prototype.pop.call(a,a.push(2));const proof=got===2 && a.length===2 && a[1]===1;',
  'const a=[1]; let failed=false; function fail(){throw 1;}try{a.pop(fail());}catch(e){failed=true;}' +
  'const proof=failed && a.length===1 && a[0]===1;',
  'const a=[];a[4294967294]=5;const proof=a.pop()===5 && a.length===4294967294 && !(4294967294 in a) && a.pop()===undefined;',
  'const a=[1];a[0]=a; const proof=a.pop()===a && a.length===0;',
  ...['null','undefined'].map(base => 'let proof=false;try{Array.prototype.pop.call('+base+');}catch(e){proof=e instanceof TypeError;}'),
  'Object.prototype[1]=42;const a=new Array(2);const v=a.pop();const proof=v===42 && a.length===1 && !a.hasOwnProperty("1") && a[1]===42;',
  'const a=[1];if(flag)a[0]=2;const prior=a[0],v=a.pop();const proof=v===prior && (flag?v===2:v===1);',
  'const a=[1];a.pop=function(){return 2;};const proof=a.pop()===2 && a.length===1 && Array.prototype.pop.call(a)===1;',
  'const a=[1];if(flag)a[1]=2;const v=a.pop();const proof=flag?v===2&&a.length===1&&a[0]===1:v===1&&a.length===0&&!(0 in a);',
  'const a=new Array(2);if(flag)a[1]=4;const v=a.pop();const proof=a.length===1 && !(1 in a) && (flag?v===4:v===undefined);',
  'const a=[1],b=[2];const v=(flag?a:b).pop();const proof=flag?v===1&&a.length===0&&b[0]===2:v===2&&b.length===0&&a[0]===1;',
  'const a=[1];if(flag)a.x=1;else a.y=2;a.pop();const proof=flag?a.x===1&&!("y" in a):a.y===2&&!("x" in a);'
]) test('pinned pop '+source, () => {
  for (const flag of [true,false]) {
    const native=execFileSync(process.env.PROPHET_NODE_BINARY || process.execPath,
      ['--no-global-search-paths','-e','const flag='+flag+';'+source+'process.stdout.write(String(proof));'],
      {encoding:'utf8',timeout:10000,env:{NODE_OPTIONS:'',NODE_PATH:''}});
    expect(native).toBe('true');
  }
  const [done,ctx]=run(source);
  if (!ctx.value.scope.proof) throw Error('No proof: '+(done as any).message);
  expect(resolveBoolean(ctx.value.scope.proof as TESBoolean,ctx.value.knowledge)).toBe(true);
});

test('older heaps and unknown values are preserved',()=>{
  const item=ESNumber(), a=ESArray<Any>([item]);
  const [,ctx]=run('const v=a.pop();const unknown=v===2;', {a});
  expect(ctx.value.scope.v).toBe(item);
  expect(resolveBoolean(ctx.value.scope.unknown as TESBoolean,ctx.value.knowledge)).toBeUndefined();
  expect(getArrayElements(a,nodeInitialExecutionContext)).toEqual([item]);
  expect(getArrayElements(a,ctx)).toEqual([]);
});

for (const receiver of ['{}','Array.prototype','open','opaque','custom','large']) test('guarded pop receiver '+receiver,()=>{
  const [done]=run('const a=[4];const v=Array.prototype.pop.call(flag?'+receiver+':a);const proof=v===4 && a.length===0;', {
    open: ESArray(), opaque: opaqueReference(ESArray([ESNumber(7)])),
    custom: Object.assign(ESArray([ESNumber(8)]),{unmodeledPropertyReads:['0']}),
    large: ESArray(new Array(4097).fill(ESNumber(1)))
  });
  if (!isForkedCompletion(done)) throw Error('Expected a guarded receiver');
  expect(done.consequent[0]).toMatchObject({kind:'unsupported'});
  const [before,after]=[done.consequent[1],done.alternate[1]];
  expect(getArrayElements(before.value.scope.a as ArrayValue,before)).toHaveLength(1);
  expect(after.value.scope.proof).toMatchObject({value:true});
});

test('incoherent array storage stops before returning or deleting a slot',()=>{
  const item=ESNumber(1);
  for (const entry of [
    {properties:{length:ESNumber(1), "0":ESNumber(2)},elements:[item]},
    {properties:{length:ESNumber(1), "0":item},elements:{0:item,length:1}},
    {properties:{length:ESNumber(1), "0":item},elements:[item],presence:{0:ESBoolean(false)}},
    {properties:{length:ESNumber(1), "0":item},elements:[item],presence:{length:ESBoolean(false)}},
    {properties:{length:ESNumber(1)},elements:[item]},
    {properties:{length:ESNumber(1)},presence:{'0':ESBoolean(true)}},
    {properties:{length:ESNumber(1)},elements:new Array(1),presence:{'0':ESBoolean(true)}},
    {properties:{length:ESNumber(1)},presence:{'2':ESBoolean(true)}},
    {properties:{length:ESNumber(1)},presence:{'0':ESBoolean()}},
    {properties:{},presence:{length:ESBoolean(true)}}
  ]) {
    const a=ESArray([item]);
    const ctx=ExecutionContext({...nodeInitialExecutionContext.value,heap:new Map([[a,entry]])});
    const [done,after]=evaluateCode('a.pop();',setVariablesInScope(ctx,{a}));
    expect(isExecutionBoundary(done) && done.kind).toBe('unsupported');
    expect(getArrayElements(a,after)).toBe(entry.elements);
  }
});
