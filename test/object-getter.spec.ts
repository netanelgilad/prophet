import { ESObject } from "../src/Object";
import { ESNumber } from "../src/types";
import { defineDataProperty } from "../src/execution-context/Heap";
import { createCommonJSLoader, evaluateCode, isForkedCompletion, nodeInitialExecutionContext } from "../src";
import { createHTTPModel } from "../src/node/http";
import { ESString } from "../src/string/String";
import { ESBoolean } from "../src/boolean/ESBoolean";
import { runFile } from "../src/cli/runtime";
import { setVariablesInScope } from "../src/execution-context/ExecutionContext";
import { resolveBoolean } from "../src/symbolic";
import { TESBoolean, Undefined } from "../src/types";
import { assertPinnedNode, compareModule, nodeModuleObservation, withModuleGraphFixture } from "./commonjs/oracle";

beforeAll(assertPinnedNode);
for(const [title,source] of [
  ["fresh getter descriptor snapshots, no eager or cached evaluation",`
    let reads=0; const o={tag:3};
    function lazy(){reads++;return this.tag+arguments.length;}
    const same=Object.defineProperty(o,"x",{get:lazy,enumerable:true,configurable:true});
    const d=Object.getOwnPropertyDescriptor(o,"x");
    const metadata=same===o&&d!==Object.getOwnPropertyDescriptor(o,"x")&&d.get===lazy&&
      d.set===undefined&&!("value" in d)&&!("writable" in d)&&d.configurable&&d.enumerable&&
      Object.keys(o).join(",")==="tag,x"&&o.hasOwnProperty("x")&&("x" in o)&&reads===0;
    module.exports=metadata&&o.x===3&&o.x===3&&reads===2&&delete o.x&&!("x" in o);
  `],
  ["inherited dynamic receiver, denied assignments and method call order",`
    const parent={},child=Object.create(parent);let trace="";
    Object.defineProperty(parent,"item",{get(){trace+="g";const obj=this;return function(){return this===obj&&obj===child;};}});
    child.item=1;parent.item=2;
    try{(function(){"use strict";child.item=3;})();}catch(e){if(e instanceof TypeError)trace+="d";}
    module.exports=trace==="d"&&child.item(trace+="a")&&trace==="dga"&&!child.hasOwnProperty("item");
  `],
  ["throwing getter interrupts argument evaluation",`
    const o={},marker={};let log="";
    Object.defineProperty(o,"x",{get(){log+="r";throw marker;}});
    try{o.x(log+="a");}catch(e){if(e===marker)log+="c";}
    module.exports=log==="rc"&&!delete o.x;
  `],
  ["inherited fields and field getter effects before installation",`
    let log="";const descriptor={},o={};
    function lazy(){log+="x";return 5;}
    Object.defineProperty(descriptor,"enumerable",{get(){log+="e";return true;}});
    Object.defineProperty(descriptor,"get",{get(){log+="g";return lazy;}});
    Object.defineProperty(o,"x",Object.create(descriptor));
    module.exports=log==="eg"&&Object.keys(o)[0]==="x"&&o.x===5&&log==="egx";
  `],
  ["missing getter, invalid callable and mixed descriptors",`
    let n=0;const o={};
    Object.defineProperty(o,"x",{set:undefined});
    try{Object.defineProperty(o,"a",{get:undefined,value:undefined});}catch(e){if(e instanceof TypeError)n++;}
    try{Object.defineProperty(o,"b",{get:2});}catch(e){if(e instanceof TypeError)n++;}
    try{Object.defineProperty(o,"c",{get:function(){},writable:false});}catch(e){if(e instanceof TypeError)n++;}
    module.exports=n===3&&"x" in o&&o.x===undefined&&!("a" in o)&&!("b" in o)&&!("c" in o);
  `],
  ["spread rechecks the current descriptor on the original keys",`
    const o={};
    Object.defineProperty(o,"a",{enumerable:true,get(){
      delete o.b;Object.defineProperty(o,"b",{value:2});
      delete o.c;o.c=3;o.d=4;return 1;
    }});
    o.b=1;Object.defineProperty(o,"c",{value:2,configurable:true});
    const copy={...o};
    module.exports=copy.a===1&&!("b" in copy)&&copy.c===3&&!("d" in copy);
  `],
  ["own instance prototype getter and reflection",`
    function Item(){this.tag=7;}
    const p=Item.prototype;
    function lazy(){return this.tag;}
    Object.defineProperty(p,"tagValue",{get:lazy,enumerable:true});
    module.exports=new Item().tagValue===7&&Object.getOwnPropertyDescriptor(p,"tagValue").get===lazy;
  `]
])test("Object.defineProperty getter "+title,()=>{
  expect((compareModule(source).loaded as any).value).toBe(true);
});

for(const setup of [
  'const p=Object.create(require("http").IncomingMessage.prototype);',
  'function Item(){}require("util").inherits(Item,require("stream"));const p=Item.prototype;'
])test("a getter can use the child receiver over a guarded native parent "+setup,()=>{
  const source=setup+`
    let reads=0;
    Object.defineProperty(p,"lazy",{enumerable:true,configurable:true,get:function(){reads++;return this.tag;}});
    const o=${setup.includes("function Item")?"new Item()":"Object.create(p)"};o.tag=1;
    module.exports=reads===0&&o.lazy===1&&reads===1;
  `;
  withModuleGraphFixture({"entry.cjs":source},(_,directory)=>{
    expect(nodeModuleObservation(directory+"/entry.cjs")).toEqual({kind:"return",value:{type:"boolean",value:true}});
    const result=runFile({script:"entry.cjs",args:[],runtime:"node@24.21.0",maxSteps:100000},directory);
    if(result.status!=="evaluated")throw Error(result.diagnostic);
    expect((result.completion as any).value).toBe(true);
  });
});

test("getter and writable data choices retain their effects, receiver and unresolved result",()=>{
  const source=`
    let reads=0;const o={};
    if(flag)Object.defineProperty(o,"item",{get(){reads++;return this===o?1:0;}});
    else o.item=2;
    o.item=3;
    const observed=o.item===1;
    const proof=flag?observed&&reads===1:!observed&&o.item===3&&reads===0;
  `;
  for(const flag of [true,false])expect((compareModule("const flag="+flag+";"+source+"module.exports=proof;").loaded as any).value).toBe(true);
  const [done,ctx]=evaluateCode(source,setVariablesInScope(nodeInitialExecutionContext,{flag:ESBoolean()}));
  expect((done as any).type).toBe(Undefined.type);
  expect(ctx.value.scope.proof).toMatchObject({value:true});
  expect(resolveBoolean(ctx.value.scope.observed as TESBoolean)).toBeUndefined();
});

for(const [kind,body] of [
  ["unsupported","Object.defineProperty(o,'x',{set:function(){}});"],
  ["budget","Object.defineProperty(o,'x',{get(){return this.x;}});o.x;"],
  ["unsupported","const vm=require('vm');Object.defineProperty(o,'x',{get(){return 2;}});vm.runInContext('x',vm.createContext(o));"],
  ["unsupported","function C(){} Object.defineProperty(C.prototype,'x',{value:1});"],
  ["unsupported","Object.defineProperty(o,'x',{get(){return 1;}});Object.defineProperty(o,'x',{value:2});"]
])test("incomplete getter keeps a sibling "+body,()=>{
  const [result]=evaluateCode("const o={};if(flag){"+body+"}else{o.y=3;}",setVariablesInScope(nodeInitialExecutionContext,{flag:ESBoolean()}));
  if(!isForkedCompletion(result))throw Error("Expected a guarded getter path");
  expect((result.consequent[0] as any).kind).toBe(kind);
  expect((result.alternate[0] as any).type).toBe("undefined");
});

for(const setup of [
  'const headers={};Object.defineProperty(headers,"x",{enumerable:true,get(){calls++;return "value";}});',
  `const headers={a:{toString(){
    headers.a="safe";delete headers.b;
    Object.defineProperty(headers,"b",{enumerable:true,get(){calls++;return "after";}});
    return "safe";
  }},b:"before"};`,
  `const val={},headers={a:val};
    Object.defineProperty(val,"toString",{get(){calls++;headers.a="safe";return function(){return "safe";};}});`
])test("HTTP overlay cannot replay accessors or changed headers "+setup,()=>{
  const source=`
    const h=require("http");
    let calls=0;
    ${setup}
    const s=h.createServer(function(req,res){
      res.setHeader("other","1");
      res.writeHead(200,headers);
      res.end();
    });
    s.listen(0,"127.0.0.1");module.exports=s;
  `;
  const model=createHTTPModel();
  const [server,loaded]=createCommonJSLoader({"/app/main.cjs":source},
    {builtins:{http:model.module}}).load("/app/main.cjs",nodeInitialExecutionContext);
  const [,ready]=model.completeListen(server,loaded);
  const {result}=model.deliverRequest(server,{method:ESString("GET"),url:ESString("/")},ready);
  expect((result[0] as any).kind).toBe("unsupported");
  expect((result[0] as any).message).toContain("HTTP header");
});

test("conditional own getter and inherited fallback keep the selected receiver",()=>{
  const source=`
    const p={},o=Object.create(p);let n=0;
    Object.defineProperty(p,"key",{get(){n++;return this===o?1:0;}});
    if(flag)Object.defineProperty(o,"key",{get(){n+=2;return this===o?2:0;}});
    const v=o.key;
    const proof=flag?v===2&&n===2:v===1&&n===1;
  `;
  const [done,ctx]=evaluateCode(source,setVariablesInScope(nodeInitialExecutionContext,{flag:ESBoolean()}));
  expect((done as any).type).toBe("undefined");
  expect((ctx.value.scope.proof as any).value).toBe(true);
});

test("a getter and lazy stack can share a joined key with distinct caching behavior",()=>{
  const source=`
    const o={};let n=0;
    Error.stackTraceLimit=0;
    Error.prepareStackTrace=function(){n++;return 3;};
    const flag=Math.random()<0.5;
    if(flag)Object.defineProperty(o,"stack",{get(){n++;return 2;}});
    else Error.captureStackTrace(o);
    const a=o.stack,b=o.stack;
    module.exports=flag?a===2&&b===2&&n===2:a===3&&b===3&&n===1;
  `;
  withModuleGraphFixture({"entry.cjs":source},(_,directory)=>{
    for(const selected of ["true","false"]){
      withModuleGraphFixture({"entry.cjs":source.replace("Math.random()<0.5",selected)},(_,fixed)=>{
        expect(nodeModuleObservation(fixed+"/entry.cjs")).toEqual({kind:"return",value:{type:"boolean",value:true}});
      });
    }
    const result=runFile({script:"entry.cjs",args:[],runtime:"node@24.21.0",maxSteps:100000},directory);
    if(result.status!=="evaluated")throw Error(result.diagnostic);
    expect((result.completion as any).value).toBe(true);
  });
});

for(const setup of [
  "const p={},child=Object.create(p);",
  "const p={},child=Object.create(Object.create(p));",
  "function C(){}const p=C.prototype,child=new C();"
])test("sandbox copying cannot silently skip an inherited getter "+setup,()=>{
  const source=setup+`
    const vm=require("vm");let n=0;
    Object.defineProperty(p,"x",{get(){n++;return 7;}});
    const kind=vm.runInContext("typeof x",vm.createContext(child));
    const proof=n>0&&kind==="number";
  `;
  withModuleGraphFixture({"entry.cjs":source+"module.exports=proof;"},(_,directory)=>{
    expect(nodeModuleObservation(directory+"/entry.cjs")).toEqual({kind:"return",value:{type:"boolean",value:true}});
  });
  const [done]=evaluateCode(source,nodeInitialExecutionContext);
  expect((done as any).kind).toBe("unsupported");
});

test("large hidden snapshots do not recurse once per non-enumerable property",()=>{
  const o=ESObject();
  let ctx=setVariablesInScope(nodeInitialExecutionContext,{o});
  for(let i=0;i<1024;i++)ctx=defineDataProperty(o,String(i),ESNumber(i),{
    enumerable:ESBoolean(false),writable:ESBoolean(true),configurable:ESBoolean(true)
  },ctx);
  const [done,after]=evaluateCode("const copy={...o};const proof=Object.keys(copy).length===0;",ctx);
  expect((done as any).type).toBe("undefined");
  expect((after.value.scope.proof as any).value).toBe(true);
});
