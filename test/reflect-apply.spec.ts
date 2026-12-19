import { createHash } from "crypto";
import { readFileSync } from "fs";
import { join } from "path";
import { runFile } from "../src/cli/runtime";
import { evaluateCode, isForkedCompletion, nodeInitialExecutionContext } from "../src";
import { ESBoolean } from "../src/boolean/ESBoolean";
import { setVariablesInScope } from "../src/execution-context/ExecutionContext";
import { resolveBoolean } from "../src/symbolic";
import { Any, ESNumber, TESBoolean, Undefined } from "../src/types";
import { assertPinnedNode, compareModule, nodeModuleObservation, withModuleGraphFixture } from "./commonjs/oracle";
import { opaqueReference, registerOpaqueStrings } from "../src/execution-context/opaque-reference";
import { ESObject } from "../src/Object";

beforeAll(assertPinnedNode);

function run(source:string, inputs: Record<string, Any> = {}) {
  return evaluateCode(source, setVariablesInScope(nodeInitialExecutionContext, inputs));
}

for(const [name,source] of [
  ["detached intrinsic, metadata and strict arguments forwarding", `
    const apply=Reflect.apply;
    function f(a,b){"use strict";return this===false && arguments.length===2 && a===1 && b===2;}
    function wrap(){"use strict";return apply(f,false,arguments);}
    f.apply=function(){return false;};
    Function.prototype.apply=function(){return false;};
    module.exports=apply===Reflect.apply && apply.length===3 && apply.name==="apply" &&
      apply.prototype===undefined && wrap(1,2) && apply.call({},f,false,[1,2]);
  `],
  ["length coercion once before sparse and inherited reads",`
    let trace="";
    const list=Object.create({1:2});
    list.length={valueOf(){trace+="v";list[0]=1;return "3.9";}};
    function f(a,b,c){"use strict";trace+="f";return a===1 && b===2 && c===undefined && arguments.length===3;}
    module.exports=Reflect.apply(f,null,list) && trace==="vf";
  `],
  ["callability after evaluating arguments but before accessing length",`
    let trace="",count=0;
    const list={length:{valueOf(){trace+="v";throw "error";}}};
    function read(){trace+="r";return list;}
    function f(){trace+="f";throw "inside";}
    try{Reflect.apply({},null,read());}catch(e){if(e instanceof TypeError)count++;}
    try{Reflect.apply(f,null,list);}catch(e){if(e==="error")count++;}
    try{Reflect.apply(f,null,[]);}catch(e){if(e==="inside")count++;}
    try{new Reflect.apply(f,null,read());}catch(e){if(e instanceof TypeError)count++;}
    module.exports=count===4 && trace==="rvfr";
  `],
  ["nullish and primitive lists reject, Function.apply still accepts null",`
    function f(){return arguments.length;}
    function rejects(list){try{Reflect.apply(f,null,list);}catch(e){return e instanceof TypeError;}}
    let count=0;
    try{Reflect.apply(f,null);}catch(e){if(e instanceof TypeError)count++;}
    try{Reflect.apply(Symbol(),null,[]);}catch(e){if(e instanceof TypeError)count++;}
    module.exports=count===2 && rejects(null) && rejects(undefined) && rejects(false) && rejects("hi") &&
      rejects(2) && rejects(Symbol()) && f.apply(null,null)===0 && Reflect.apply(f,null,{})===0 &&
      Reflect.apply(f,null,{length:-1})===0 && Reflect.apply(f,null,{length:4096})===4096;
  `]
]) test("Reflect.apply "+name,()=>{
  expect(compareModule(source).loaded).toMatchObject({value:true});
});

test("symbolic targets and argument lists retain effects, identity and uncertainty",()=>{
  const source=`
    const left=[0],right=[1];
    let result,uncertain=false;
    try{result=Reflect.apply(flag?Array.prototype.push:null,flag?left:right,flag?[3]:null);}
    catch(e){uncertain=e instanceof TypeError;}
    const proof=right.length===1 && (flag?result===2 && left[1]===3 && !uncertain:left.length===1 && uncertain);
  `;
  for(const flag of [true,false])expect(compareModule("const flag="+flag+";"+source+"module.exports=proof;").loaded).toMatchObject({value:true});
  const [done,after]=run(source,{flag:ESBoolean()});
  expect(done).toBe(Undefined);
  expect(after.value.scope.proof).toMatchObject({value:true});
  expect(resolveBoolean(after.value.scope.uncertain as TESBoolean,[])).toBeUndefined();
});

for(const [expression,kind] of [
  ["Reflect.apply(unknown,null,list)","unsupported"],
  ["Reflect.apply(f,null,opaque)","unsupported"],
  ["Reflect.apply(f,null,partial)","unsupported"],
  ["Reflect.apply(f,null,{length:open})","unsupported"],
  ["Reflect.apply(f,null,{length:4097})","budget"],
  ["Reflect.apply(Reflect.apply,null,a)","budget"]
]) test("an unresolved branch stops before invocation beside a normal sibling "+expression,()=>{
  const [done]=run(`
    let trace="",result;
    function f(x){trace+="f";return x;}
    const list={length:{valueOf(){trace+="v";return 1;}},0:4};
    const a=[Reflect.apply,null];a[2]=a;
    try{result=flag?${expression}:Reflect.apply(f,null,list);}catch(e){trace+="c";}
  `,{flag:ESBoolean(),unknown:{},opaque:opaqueReference(ESObject()),partial:ESObject(undefined,"unmodeled"),open:ESNumber()});
  if(!isForkedCompletion(done))throw Error("Expected a guarded stop beside a return");
  expect(done.consequent[0]).toMatchObject({type:"ExecutionBoundary",kind});
  expect(done.consequent[1].value.scope.trace).toMatchObject({value:""});
  expect(done.alternate[1].value.scope.trace).toMatchObject({value:"vf"});
  expect(done.alternate[1].value.scope.result).toMatchObject({value:4});
});

for(const source of ["Reflect.apply=1","Reflect.apply.name=1","Reflect.apply.call=1","Object.getOwnPropertyDescriptor(Reflect,'apply')"])
  test("unsupported intrinsic mutation or descriptor "+source,()=>{
    expect(run(source)[0]).toMatchObject({kind:"unsupported"});
  });

test("unchanged call-bind-apply-helpers 1.0.2 exports the intrinsic",()=>{
  const sources:Record<string,string>={
    "entry.cjs":'const app=require("call-bind-apply-helpers/reflectApply");module.exports=app===Reflect.apply && app(function(n){return n+1;},null,[2])===3;'
  };
  for(const [file,digest] of [
    ["package.json","59639b628c6846f674857c6a613fd47e2e4d2a24036cdf0f7a62ac634f4c8a5f"],
    ["reflectApply.js","e3ee45fb4c54bdb5f76ad4ef42780da004412ddb6d668993de4b9014efe246ff"]
  ]) {
    const path="node_modules/call-bind-apply-helpers/"+file;
    const bytes=readFileSync(path);
    expect(createHash("sha256").update(bytes).digest("hex")).toBe(digest);
    sources[path]=bytes.toString("utf8");
  }
  withModuleGraphFixture(sources,(_,directory)=>{
    expect(nodeModuleObservation(join(directory,"entry.cjs"))).toEqual({kind:"return",value:{type:"boolean",value:true}});
    const result=runFile({script:"entry.cjs",args:[],runtime:"node@24.21.0",maxSteps:100000},directory);
    expect(result.completion).toMatchObject({value:true});
    expect(result.input.sources.has(join(directory,"node_modules/call-bind-apply-helpers/reflectApply.js"))).toBe(true);
  });
});

for(const list of [{type:"array"},{type:"function"},{type:"symbol"}])test("partial list metadata never proves empty "+list.type,()=>{
  const [done,after]=run("let called=false;function f(){called=true;}Reflect.apply(f,null,list);",{list});
  expect(done).toMatchObject({kind:"unsupported"});
  expect(after.value.scope.called).toMatchObject({value:false});
});

for(const length of ["opaque","inherited"])test("unclassified length conversion stops before hooks "+length,()=>{
  const opaque=opaqueReference(ESObject());
  registerOpaqueStrings(opaque,opaque.properties);
  const inherited=Object.assign(ESObject(),{prototype:opaque});
  const [done]=run(`
    let trace="";
    inherited.valueOf=function(){trace+="v";return 1;};
    function f(){trace+="f";}
    Reflect.apply(f,null,{length:flag?${length}:1});
  `,{opaque,inherited,flag:ESBoolean()});
  if(!isForkedCompletion(done))throw Error("Expected a guarded stop before conversion");
  expect(done.consequent[0]).toMatchObject({kind:"unsupported"});
  expect(done.consequent[1].value.scope.trace).toMatchObject({value:""});
  expect(done.alternate[1].value.scope.trace).toMatchObject({value:"f"});
});
