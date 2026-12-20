import { createHash } from "crypto";
import { readFileSync } from "fs";
import { evaluateCode, isForkedCompletion, nodeInitialExecutionContext } from "../src";
import { ESBoolean } from "../src/boolean/ESBoolean";
import { setVariablesInScope } from "../src/execution-context/ExecutionContext";
import { opaqueReference } from "../src/execution-context/opaque-reference";
import { ESObject } from "../src/Object";
import { resolveBoolean } from "../src/symbolic";
import { TESBoolean, Undefined } from "../src/types";
import { assertPinnedNode, compareModule, compareModuleGraph } from "./commonjs/oracle";

beforeAll(assertPinnedNode);

for (const [name, body] of [
  ["descriptor copying preserves callable identity and receiver", `
    const src={constructor:function Base(){},listen:function(x){return this===app&&x;},_events:undefined};
    function app(){return 42;}
    const alias=app, original=app.prototype;
    const same=Object.defineProperty(app,"constructor",Object.getOwnPropertyDescriptor(src,"constructor"));
    Object.defineProperty(app,"listen",Object.getOwnPropertyDescriptor(src,"listen"));
    Object.defineProperty(app,"_events",Object.getOwnPropertyDescriptor(src,"_events"));
    const d=Object.getOwnPropertyDescriptor(alias,"listen");
    const proof=same===alias && alias.constructor===src.constructor && alias.listen(7)===7 &&
      d.value===src.listen && d.configurable && d.enumerable && d.writable && alias.propertyIsEnumerable("listen") &&
      alias.hasOwnProperty("_events") && "_events" in app && app._events===undefined &&
      app.prototype===original && new app() instanceof app && app()===42;
  `],
  ["omitted flags and data prevent sloppy and strict replacement", `
    function f(){}
    Object.defineProperty(f,"hidden",{});
    let n=0, caught=false;
    f.hidden=++n;
    function strict(){"use strict";f.hidden=++n;}
    try{strict();}catch(e){caught=e instanceof TypeError;}
    const d=Object.getOwnPropertyDescriptor(f,"hidden");
    const proof=n===2 && caught && f.hidden===undefined && "hidden" in f && f.hasOwnProperty("hidden") &&
      !f.propertyIsEnumerable("hidden") && !d.configurable && !d.enumerable && !d.writable && d.value===undefined;
  `],
  ["inherited read-only data blocks assignment but permits a fresh own definition", `
    function parent(){} function child(){}
    Object.defineProperty(parent,"mode",{value:1});
    Object.setPrototypeOf(child,parent);
    child.mode=2;
    const inherited=child.mode===1 && !child.hasOwnProperty("mode");
    Object.defineProperty(child,"mode",{value:3,writable:true});
    child.mode=4;
    const proof=inherited && child.mode===4 && parent.mode===1 && Object.getPrototypeOf(child)===parent;
  `],
  ["descriptor getters execute in order before committing a fresh field", `
    function f(){} let log="";
    const inherited={configurable:true};
    const source=Object.create(inherited);
    Object.defineProperty(source,"enumerable",{get:function(){log+="e";return 1;}});
    Object.defineProperty(source,"value",{get:function(){log+="v";return 3;}});
    Object.defineProperty(source,"writable",{get:function(){log+="w";return true;}});
    Object.defineProperty(f,{toString:function(){log+="k";return "key";}},source);
    const d=Object.getOwnPropertyDescriptor(f,"key");
    const proof=log==="kevw" && d.value===3 && d.enumerable && d.configurable && d.writable;
  `],
  ["abrupt conversion cannot install a property", `
    function f(){}const d={};let caught=false;
    Object.defineProperty(d,"writable",{get:function(){throw 42;}});
    try{Object.defineProperty(f,"x",d);}catch(e){caught=e===42;}
    const proof=caught && !("x" in f);
  `],
  ["own data can shadow inherited methods", `
    function f(){}
    Object.defineProperty(f,"call",{value:function(){return this===f;}});
    const proof=f.call() && f.hasOwnProperty("call") && f.call!==Function.prototype.call;
  `]
]) test("ordinary function data: "+name,()=>{
  expect(compareModule(body+"module.exports=proof;").loaded).toMatchObject({value:true});
});

for(const body of [
  `function f(){}const alias=f;
   Object.defineProperty(f,"x",{value:2,writable:flag,enumerable:flag,configurable:flag});
   alias.x=3;
   const d=Object.getOwnPropertyDescriptor(f,"x"), changed=alias.x===3;
   const proof=flag ? changed&&d.writable&&d.configurable&&d.enumerable : !changed&&!d.writable&&!d.configurable&&!d.enumerable;`,
  `function f(){}
   if(flag)Object.defineProperty(f,"x",{value:undefined});
   const changed="x" in f;
   const proof=flag ? changed&&f.hasOwnProperty("x") : !changed&&Object.getOwnPropertyDescriptor(f,"x")===undefined;`,
  `function f(){}let n=0;
   if(flag)Object.defineProperty(f,"x",{value:1});
   else Object.defineProperty(f,"x",{get:function(){n++;return 2;}});
   const before=n, changed=f.x===1;
   const proof=before===0 && (flag ? changed&&n===0 : !changed&&n===1);`
]) test("symbolic data attributes and presence: "+body,()=>{
  for(const flag of [false,true])expect(compareModule("const flag="+flag+";"+body+"module.exports=proof;").loaded)
    .toMatchObject({value:true});
  const [done,ctx]=evaluateCode(body,setVariablesInScope(nodeInitialExecutionContext,{flag:ESBoolean()}));
  expect(done).toBe(Undefined);
  expect(resolveBoolean(ctx.value.scope.proof as TESBoolean,ctx.value.knowledge)).toBe(true);
  expect(resolveBoolean(ctx.value.scope.changed as TESBoolean,ctx.value.knowledge)).toBeUndefined();
});

for(const operation of [
  'Object.defineProperty(f,"x",{value:1});Object.defineProperty(f,"x",{value:2})',
  'Object.defineProperty(f,"length",{value:1})', 'Object.defineProperty(f,"prototype",{value:1})',
  'Object.defineProperty(f,"caller",{value:1})', 'Object.defineProperty(f,"arguments",{value:1})',
  'Object.defineProperty(f,"0",{value:1})', 'Object.defineProperty(f,"toString",{value:1})',
  'Object.defineProperty(f,"valueOf",{value:1})', 'Object.defineProperty(f,Symbol(),{value:1})',
  'Object.defineProperty(()=>1,"x",{value:1})', 'Object.defineProperty(f.bind(null),"x",{value:1})',
  'Object.defineProperty(Math.floor,"x",{value:1})',
  'Object.defineProperty(f,"x",{value:1});delete f.x',
  'Object.defineProperty(f,"x",{value:1});Object.keys(f)',
  'Object.defineProperty(f,"x",{value:1});const copy={...f}'
])test("unsupported function definition or inspection keeps the valid sibling: "+operation,()=>{
  const [done]=evaluateCode('function f(){}if(flag){'+operation+';}else Object.defineProperty(f,"x",{value:4});const proof=f.x===4;',
    setVariablesInScope(nodeInitialExecutionContext,{flag:ESBoolean()}));
  if(!isForkedCompletion(done))throw Error("Expected a partial result");
  expect(done.consequent[0]).toMatchObject({type:"ExecutionBoundary",kind:"unsupported"});
  expect(done.alternate[1].value.scope.proof).toMatchObject({value:true});
});

test("descriptor conversion rechecks own presence after a getter mutates the target",()=>{
  const [done,ctx]=evaluateCode(`
    function f(){}const source={};
    Object.defineProperty(source,"value",{get:function(){f.x=3;return 4;}});
    Object.defineProperty(f,"x",source);
  `,nodeInitialExecutionContext);
  expect(done).toMatchObject({kind:"unsupported",message:expect.stringMatching(/redefinition/)});
  expect(evaluateCode("const prior=f.x;",ctx)[1].value.scope.prior).toMatchObject({value:3});
});

test("opaque descriptor sources and augmented function targets do not become ordinary",()=>{
  const [,initial]=evaluateCode("function f(){}",nodeInitialExecutionContext);
  for(const descriptor of [opaqueReference(ESObject()),Object.assign(ESObject(),{prototype:opaqueReference(ESObject())})]){
    const [done]=evaluateCode('Object.defineProperty(f,"x",d);',setVariablesInScope(initial,{d:descriptor}));
    expect(done).toMatchObject({kind:"unsupported"});
  }
  opaqueReference(initial.value.scope.f);
  expect(evaluateCode('Object.defineProperty(f,"x",{value:1});',initial)[0]).toMatchObject({kind:"unsupported"});
});

test("merge-descriptors 1.0.3 copies fresh data to an ordinary function and skips existing fields",()=>{
  const files:{[file:string]:string}={"entry.cjs":`
    const merge=require("merge-descriptors");
    function app(){return 42;}
    app.label="original";
    const data={label:"replacement",constructor:function Base(){},on:function(){return this;},_events:undefined};
    Object.defineProperty(data,"hidden",{value:3});
    const same=merge(app,data,false);
    const d=Object.getOwnPropertyDescriptor(app,"hidden");
    module.exports=same===app && app()===42 && app.label==="original" && app.constructor===data.constructor &&
      app.on()===app && app.hasOwnProperty("_events") && app._events===undefined &&
      d.value===3 && !d.writable && !d.enumerable && !d.configurable;
  `};
  for(const [name,hash] of [
    ["package.json","6321e7d658510186de8976bd577ef59a1dcc4f1371d238ce2e676e484d1ebbed"],
    ["index.js","5e15ebd1a4719ebe9c54b07ec135a60e18b070218ff2858e14baf0761271ffda"]
  ]){
    const file="node_modules/merge-descriptors/"+name;
    const content=readFileSync(file);
    expect(createHash("sha256").update(content).digest("hex")).toBe(hash);
    files[file]=content.toString();
  }
  expect(compareModuleGraph(files).loaded).toMatchObject({value:true});
});
