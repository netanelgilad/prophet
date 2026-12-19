import {opaqueReference} from "../src/execution-context/opaque-reference";
import { createHash } from "crypto";
import { readFileSync } from "fs";
import { join } from "path";
import { runFile } from "../src/cli/runtime";
import { evaluateCode, isForkedCompletion, nodeInitialExecutionContext } from "../src";
import { ESBoolean } from "../src/boolean/ESBoolean";
import { ExecutionContext, setVariablesInScope } from "../src/execution-context/ExecutionContext";
import { resolveBoolean, selectValue } from "../src/symbolic";
import { Any, ESNumber, TESBoolean, Undefined } from "../src/types";
import { assertPinnedNode, compareModule, nodeModuleObservation, withModuleGraphFixture } from "./commonjs/oracle";

import { Array as ESArray } from "../src/array/Array";
import { symbolicNumberArray } from "../src/array/symbolic";

beforeAll(assertPinnedNode);

for (const [title, body] of [
  ["fresh ordinary snapshot", `
    const a=[];
    const d=read(a,"length");
    a.push(1);
    const e=read(a,"length");
    const ok=d!==e && d.value===0 && e.value===1 && d.writable && !d.enumerable && !d.configurable &&
      Object.keys(d).join(",")==="value,writable,enumerable,configurable" &&
      !Object.prototype.propertyIsEnumerable.call(a,"length");
    d.value=9;
    module.exports=ok && d.value===9 && a.length===1;
  `],
  ["conversion effects precede lookup", `
    let calls=0;
    const a=[2];
    const key={toString(){calls++;a.push(3);return "length";}};
    module.exports=read(a,key).value===2 && calls===1;
  `],
  ["sparse growth and truncation", `
    const a=[1,,3];
    const initial=read(a,"length");
    a[65536]=4;
    const grown=read(a,"length");
    a.length=1;
    module.exports=initial.value===3 && grown.value===65537 && read(a,"length").value===1;
  `]
]) test("array length descriptor " + title, () => {
  expect(compareModule("const read=Object.getOwnPropertyDescriptor;" + body).loaded).toMatchObject({value:true});
});

function run(source: string, values: Record<string,Any>) {
  return evaluateCode(source,setVariablesInScope(nodeInitialExecutionContext,values));
}

test("a joined length remains correlated with its guard after another write",()=>{
  const source=`
    const a=[];
    if(flag)a.push(1);else a.length=3;
    const d=Object.getOwnPropertyDescriptor(a,"length");
    a.length=0;
    const observed=d.value===1;
    const proof=flag ? observed : d.value===3;
  `;
  for(const flag of [false,true]){
    expect(compareModule("const flag="+flag+";"+source+"module.exports=proof;").loaded).toMatchObject({value:true});
  }
  const [done,ctx]=run(source,{flag:ESBoolean()});
  expect(done===Undefined).toBe(true);
  expect(resolveBoolean(ctx.value.scope.observed as TESBoolean)).toBeUndefined();
  expect(ctx.value.scope.proof).toMatchObject({value:true});
});

test("a bounded symbolic array descriptor keeps the length identity and uncertainty",()=>{
  const a=symbolicNumberArray({minimumLength:1,maximumLength:3,element:ESNumber()});
  const [done,ctx]=run(`
    const length=Object.getOwnPropertyDescriptor(a,"length").value;
    const observed=length===1;
    const proof=length===a.length;
  `,{a});
  expect(done===Undefined).toBe(true);
  expect(resolveBoolean(ctx.value.scope.observed as TESBoolean)).toBeUndefined();
  expect(ctx.value.scope.proof).toMatchObject({value:true});
});

for(const [title,target,key] of [
  ["index",ESArray([ESNumber(1)]),"0"],
  ["custom name",ESArray([]),"other"],
  ["invalid storage",{...ESArray([]),properties:{length:ESNumber(-1)}},"length"],
  ["missing length",{...ESArray([]),properties:{}},"length"],
  ["unmodeled reads",{...ESArray([]),unmodeledPropertyReads:["length"]},"length"],
  ["unknown shape",ESArray(),"length"],
  ["segmented shape",ESArray([],"segments"),"length"],
  ["unclassified",{},"length"],
  ["unknown properties",{...ESArray([]),unknownProperties:"opaque"},"length"],
  ["host array",{...ESArray([]),ownPropertyModel:"host-data"},"length"],
  ["unmodeled writes",{...ESArray([]),unmodeledPropertyWrites:["length"]},"length"],
  ["custom prototype",ESArray([],undefined,ESArray([])),"length"]
] as Array<[string,Any,string]>) test("array descriptor preserves the completed sibling for "+title,()=>{
  const [done]=run(`
    const read=Object.getOwnPropertyDescriptor;
    let proof=false;
    if(flag){read(target,"${key}");}else proof=read([],"length").value===0;
  `,{flag:ESBoolean(),target});
  if(!isForkedCompletion(done))throw Error("Expected a typed boundary");
  expect(done.consequent[0]).toMatchObject({kind:"unsupported"});
  expect(done.alternate[1].value.scope.proof).toMatchObject({value:true});
});

test("unchanged gopd 1.2.0 exports the intrinsic after probing array length",()=>{
  const sources:Record<string,string>={
    "entry.cjs":`
      const read=require("gopd");
      module.exports=read===Object.getOwnPropertyDescriptor && read([1],"length").value===1;
    `
  };
  for(const [file,digest] of [
    ["package.json","33ace32dc861f6da9d1fd9d0a44c66e8c6ff3b13358d070683c1c2978ff5f19f"],
    ["gOPD.js","48a04dcb3fb5cccb6c8541a3a8227b8d9f881ea3ffef3177ac4bb0338556b839"],
    ["index.js","8f8092ee3aaa2932a71e9f264a9b273dc33f7c52f4cdb0815956fccf80230d8c"]
  ]) {
    const path="node_modules/gopd/"+file;
    const bytes=readFileSync(path);
    expect(createHash("sha256").update(bytes).digest("hex")).toBe(digest);
    sources[path]=bytes.toString("utf8");
  }
  withModuleGraphFixture(sources,(_,directory)=>{
    expect(nodeModuleObservation(join(directory,"entry.cjs"))).toEqual({kind:"return",value:{type:"boolean",value:true}});
    const result=runFile({script:"entry.cjs",args:[],runtime:"node@24.21.0",maxSteps:100000},directory);
    expect(result.completion).toMatchObject({value:true});
    for(const file of ["index.js","gOPD.js"]) expect(result.input.sources.has(join(directory,"node_modules/gopd/"+file))).toBe(true);
  });
});

for(const variant of ["opaque","negative","fractional","NaN","unknown","mismatch","oversized","negative zero"]){
  test("rejects unverified array length metadata for "+variant,()=>{
    const a=ESArray<Any>([]);
    if(variant==="opaque")opaqueReference(a);
    const length=variant==="negative"?-1:variant==="fractional"?0.5:variant==="NaN"?NaN:
      variant==="mismatch"?1:variant==="oversized"?0x100000000:variant==="negative zero"?-0:undefined;
    const context=variant==="opaque"?nodeInitialExecutionContext:ExecutionContext({
      ...nodeInitialExecutionContext.value,
      heap:new Map([[a,{properties:{length:ESNumber(length)},elements:variant==="mismatch"?[]:undefined}]])
    });
    const [done]=evaluateCode(`
      const d=Object.getOwnPropertyDescriptor(flag?a:[],"length");
      const proof=d.writable;
    `,setVariablesInScope(context,{flag:ESBoolean(),a}));
    if(!isForkedCompletion(done))throw Error("Expected the invalid storage guard");
    expect(done.consequent[0]).toMatchObject({kind:"unsupported"});
    expect(done.alternate[1].value.scope.proof).toMatchObject({value:true});
  });
}

test("excessive joined descriptor storage preserves the completed sibling",()=>{
  let length:Any=ESNumber(0);
  for(let i=1;i<=128;i++)length=selectValue(ESBoolean(),ESNumber(i),length);
  const a=ESArray<Any>([]);
  const context=ExecutionContext({...nodeInitialExecutionContext.value,
    heap:new Map([[a,{properties:{length}}]])});
  const [done]=evaluateCode('const proof=Object.getOwnPropertyDescriptor(flag?a:[], "length").value===0;',
    setVariablesInScope(context,{flag:ESBoolean(),a}));
  if(!isForkedCompletion(done))throw Error("Expected the choice budget");
  expect(done.consequent[0]).toMatchObject({kind:"budget"});
  expect(done.alternate[1].value.scope.proof).toMatchObject({value:true});
});
