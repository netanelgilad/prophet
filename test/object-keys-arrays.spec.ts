import { evaluateCode, isForkedCompletion, nodeInitialExecutionContext } from "../src";
import { Array as ESArray } from "../src/array/Array";
import { symbolicNumberArray } from "../src/array/symbolic";
import { ESBoolean } from "../src/boolean/ESBoolean";
import { ExecutionContext, setVariablesInScope } from "../src/execution-context/ExecutionContext";
import { HeapEntry } from "../src/execution-context/Heap";
import { opaqueReference } from "../src/execution-context/opaque-reference";
import { resolveBoolean } from "../src/symbolic";
import { Any, ESNumber, TESBoolean } from "../src/types";
import { assertPinnedNode, compareModule } from "./commonjs/oracle";

beforeAll(assertPinnedNode);

function run(source: string, extra: Record<string, Any> = {}) {
  return evaluateCode(source,setVariablesInScope(nodeInitialExecutionContext,{flag:ESBoolean(),...extra}));
}

for(const source of [
  'const a=[,undefined,,null];Object.prototype[0]="inherited";const proof=Object.keys(a).join()==="1,3";',
  'const a=[];a.z=1;a[3]=undefined;a["01"]=2;a[1]=3;a["4294967295"]=4;const proof=Object.keys(a).join()==="1,3,z,01,4294967295";',
  'const a=[Symbol(),function(){}];const keys=Object.keys(a);a.length=0;a[3]=a;const proof=keys.join()==="0,1" && Object.keys(a).join()==="3";',
  'const a=[1,2,3];a.length=flag?1:2;a.length=4;a[3]=9;const s=Object.keys(a).join();const proof=flag?s==="0,3":s==="0,1,3";',
  'const a=[];if(flag){a.z=1;a.y=2;}else{a.y=3;a.z=4;}a[2]=1;const s=Object.keys(a).join();const proof=flag?s==="2,z,y":s==="2,y,z";',
  'const a=[];if(flag)a[1]=42;const s=Object.keys(a).join();const proof=flag?s==="1":s==="";',
  'const a=/a(b)/.exec("ab");const proof=Object.keys(a).join()==="0,1,index,input,groups";',
  'const a=[1,2];const b=Object.keys(a);b[0]="x";const proof=Object.keys(a)!==b && Object.keys(a)[0]==="0";'
])test("Object.keys matches pinned Node for "+source,()=>{
  for(const flag of [true,false]) {
    expect(compareModule("const flag="+flag+";"+source+"module.exports=proof;").loaded).toMatchObject({value:true});
  }
  const [,ctx]=run(source);
  expect(resolveBoolean(ctx.value.scope.proof as TESBoolean,ctx.value.knowledge)).toBe(true);
});

test("a conditional index cannot establish universal ownership",()=>{
  const [,ctx]=run('const a=[];if(flag)a[1]=2;const proof=Object.keys(a).length===1;');
  expect(resolveBoolean(ctx.value.scope.proof as TESBoolean,ctx.value.knowledge)).toBeUndefined();
});

for(const [kind,input] of Object.entries({
  opaque:opaqueReference(ESArray([])),
  symbolic:symbolicNumberArray({element:ESNumber()}),
  unknown:ESArray(),
  hook:Object.assign(ESArray([]),{propertyAccess:{read(){throw Error("unexpected read");}}}),
  partial:Object.assign(ESArray([]),{unknownProperties:"other keys"}),
  guarded:Object.assign(ESArray([]),{unmodeledOwnPropertyInspection:"unknown own descriptors"})
}))test("Object.keys retains a completed sibling for "+kind+" arrays",()=>{
  const [done]=run('let effects=0;function arg(){effects++;return flag?input:[42];}const proof=Object.keys(arg())[0]==="0";',{input:input as Any});
  if(!isForkedCompletion(done))throw Error("Expected an explicit stop");
  expect(done.consequent[0]).toMatchObject({kind:"unsupported"});
  expect(done.consequent[1].value.scope.effects).toMatchObject({value:1});
  expect(done.alternate[1].value.scope.proof).toMatchObject({value:true});
});

for(const issue of ["stale","attributes","incomplete order","depth","ghost key","missing length","unknown length","missing value"])test("Object.keys guards "+issue,()=>{
  const a=ESArray([ESNumber(1)]);
  const entry:HeapEntry={properties:{...a.properties},elements:[ESNumber(1)]};
  if(issue==="ghost key")entry.presence={extra:ESBoolean(true)};
  if(issue==="missing length")delete entry.properties.length;
  if(issue==="unknown length")entry.properties.length=ESNumber();
  if(issue==="missing value")entry.properties[0]=undefined as unknown as Any;
  if(issue==="stale")entry.properties.length=ESNumber(0);
  if(issue==="attributes")entry.attributes=new Map([["0",{enumerable:ESBoolean(false),writable:ESBoolean(true),configurable:ESBoolean(true)}]]);
  if(issue==="incomplete order")entry.keyOrder={kind:"keys",keys:["length"]};
  if(issue==="depth"){
    entry.keyOrder={kind:"keys",keys:["0","length"]};
    for(let i=0;i<65;i++)entry.keyOrder={kind:"choice",condition:ESBoolean(),consequent:entry.keyOrder,alternate:entry.keyOrder};
  }
  const context=ExecutionContext({...nodeInitialExecutionContext.value,heap:new Map([[a,entry]])});
  const [done]=evaluateCode("Object.keys(a);",setVariablesInScope(context,{a}));
  expect(done).toMatchObject({kind:issue==="depth"?"budget":"unsupported"});
});

test("Object.keys work scales with stored names on a long sparse array",()=>{
  const a=ESArray<Any>([]);
  a.value!.length=0xffffffff;
  a.properties.length=ESNumber(0xffffffff);
  a.value![0xfffffffe]=a.properties["4294967294"]=ESNumber(1);
  const [,ctx]=run('const proof=Object.keys(a).join()==="4294967294";',{a});
  expect(ctx.value.scope.proof).toMatchObject({value:true});
});
