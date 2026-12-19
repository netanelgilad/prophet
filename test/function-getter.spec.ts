import {evaluateCode, isForkedCompletion, nodeInitialExecutionContext} from "../src";
import {ESBoolean} from "../src/boolean/ESBoolean";
import {setVariablesInScope} from "../src/execution-context/ExecutionContext";
import {resolveBoolean} from "../src/symbolic";
import {TESBoolean, Undefined} from "../src/types";
import {assertPinnedNode, compareModule} from "./commonjs/oracle";

beforeAll(assertPinnedNode);

for(const [title,source] of [
  ["deferred, repeated reads and member invocation",`
    const f=new Function("return function (x){return x}")();
    let reads=0;
    const same=Object.defineProperty(f,"lazy",{enumerable:true,configurable:true,get:function(){
      reads++;
      if(this!==f || arguments.length!==0)throw 1;
      return function(){return this===f;};
    }});
    const initial=same===f && "lazy" in f && f(4)===4 && reads===0;
    module.exports=initial && f.lazy() && f.lazy() && reads===2;
  `],
  ["inherited receiver and strict versus sloppy assignment",`
    function A(){} function B(){}
    A.tag=1; B.tag=2;
    Object.setPrototypeOf(A,B);
    let reads=0,caught=false;
    Object.defineProperty(B,"result",{get:function(){reads++;return this.tag;}});
    A.result=8;B.result=9;
    try{(function(){"use strict";A.result=3;})();}catch(e){caught=e instanceof TypeError;}
    module.exports=caught && reads===0 && A.result===1 && B.result===2 && reads===2;
  `],
  ["throws and lookup order",`
    function f(){} let trace="";
    const marker={};
    Object.defineProperty(f,"task",{get:function(){trace+="get";throw marker;}});
    try{f.task(trace+="arg");}catch(e){if(e===marker)trace+="caught";}
    module.exports=trace==="getcaught";
  `],
  ["mixed data and getter descriptors are invalid even with explicit undefined",`
    function f(){} let n=0;
    try{Object.defineProperty(f,"a",{get:undefined,value:undefined});}catch(e){if(e instanceof TypeError)n++;}
    try{Object.defineProperty(f,"b",{get:function(){},writable:false});}catch(e){if(e instanceof TypeError)n++;}
    try{Object.defineProperty(f,"c",{get:3});}catch(e){if(e instanceof TypeError)n++;}
    Object.defineProperty(f,"d",{get:undefined});
    module.exports=n===3 && !("a" in f) && !("b" in f) && !("c" in f) && "d" in f && f.d===undefined;
  `]
])test("interpreted function getters: "+title,()=>{
  expect(compareModule(source).loaded).toMatchObject({value:true});
});

test("a conditional getter preserves the ordinary value, read effects and receiver",()=>{
  const source=`
    function f(){} let reads=0;
    if(flag)Object.defineProperty(f,"item",{get:function(){reads++;return this===f?1:0;}});
    else f.item=2;
    const before=reads;
    const observed=f.item===1;
    const proof=before===0 && (flag?observed && reads===1:!observed && reads===0);
  `;
  for(const flag of [false,true])expect(compareModule("const flag="+flag+";"+source+"module.exports=proof;").loaded)
    .toMatchObject({value:true});
  const [done,ctx]=evaluateCode(source,setVariablesInScope(nodeInitialExecutionContext,{flag:ESBoolean()}));
  expect(done).toBe(Undefined);
  expect(ctx.value.scope.proof).toMatchObject({value:true});
  expect(resolveBoolean(ctx.value.scope.observed as TESBoolean)).toBeUndefined();
});

for(const descriptor of ['{set:function(){}}','{get:function(){return f.x;}}']){
  test("incomplete getter path preserves its sibling "+descriptor,()=>{
    const [done]=evaluateCode(`
      function f(){}
      if(flag)Object.defineProperty(f,"x",${descriptor});
      const proof=f.x===undefined;
    `,setVariablesInScope(nodeInitialExecutionContext,{flag:ESBoolean()}));
    if(!isForkedCompletion(done))throw Error("Expected partial result");
    expect(done.consequent[0]).toMatchObject({type:"ExecutionBoundary",kind:descriptor.includes("set:")?"unsupported":"budget"});
    expect(done.alternate[1].value.scope.proof).toMatchObject({value:true});
  });
}

test("legacy vm sandbox copying cannot expose an internal getter slot",()=>{
  const [done]=evaluateCode(`
    const vm=require("vm");
    function f(){}
    Object.defineProperty(f,"item",{get:function(){return 1;},enumerable:true});
    vm.runInContext("item",vm.createContext(f));
  `,nodeInitialExecutionContext);
  expect(done).toMatchObject({type:"ExecutionBoundary",kind:"unsupported"});
});

for(const key of ["0","valueOf","toString","name","caller","prototype","length","arguments"]) {
  test("unmodeled function accessor key "+key+" stops before invocation",()=>{
    const [done,ctx]=evaluateCode(`
      function f(){}
      let reads=0;
      Object.defineProperty(f,"${key}",{get:function(){reads++;return 1;}});
      f["${key}"];
    `,nodeInitialExecutionContext);
    expect(done).toMatchObject({type:"ExecutionBoundary",kind:"unsupported"});
    expect(ctx.value.scope.reads).toMatchObject({value:0});
  });
}

test("a host-augmented interpreted function cannot bypass descriptor storage",()=>{
  const [,base]=evaluateCode("function f(){}",nodeInitialExecutionContext);
  const target=base.value.scope.f;
  Object.assign(target,{propertyAccess:{read(name:string,context:typeof base){
    if(name==="x")return [ESBoolean(false),context];
    return undefined;
  }}});
  const [done]=evaluateCode('Object.defineProperty(f,"x",{get:function(){return true;}});f.x;',base);
  expect(done).toMatchObject({type:"ExecutionBoundary",kind:"unsupported"});
});

test("a symbolic choice of function sandboxes cannot expose accessor storage",()=>{
  const [done]=evaluateCode(`
    const vm=require("vm");
    function a(){}function b(){}
    Object.defineProperty(a,"x",{get:function(){return 3;}});
    vm.runInContext("typeof x",vm.createContext(flag?a:b));
  `,setVariablesInScope(nodeInitialExecutionContext,{flag:ESBoolean()}));
  expect(done).toMatchObject({type:"ExecutionBoundary",kind:"unsupported"});
});
