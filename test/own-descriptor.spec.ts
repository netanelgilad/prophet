import {evaluateCode,isForkedCompletion,nodeInitialExecutionContext} from "../src";
import {ESBoolean} from "../src/boolean/ESBoolean";
import {setVariablesInScope} from "../src/execution-context/ExecutionContext";
import {resolveBoolean} from "../src/symbolic";
import {TESBoolean,Undefined} from "../src/types";
import {assertPinnedNode,compareModule} from "./commonjs/oracle";

beforeAll(assertPinnedNode);

for(const [title,source] of [
  ["fresh snapshots with data attributes and no inherited fields",`
    const read=Object.getOwnPropertyDescriptor;
    const parent={x:1},child=Object.create(parent);
    const inherited=read(child,"x");
    const value={};
    Object.defineProperty(child,"x",{value:value,enumerable:true});
    const first=read(child,"x"),second=read.call(null,child,"x");
    first.value=4;
    module.exports=inherited===undefined && first!==second &&
      second.value===value && child.x===value && second.enumerable &&
      !second.writable && !second.configurable && !("get" in second) &&
      Object.keys(second).length===4;
  `],
  ["getter reflection is distinct from invocation",`
    function fn(){} function child(){}
    Object.setPrototypeOf(child,fn);
    let reads=0;
    function lazy(){reads++;return this===child;}
    Object.defineProperty(fn,"load",{get:lazy,configurable:true});
    const d=Object.getOwnPropertyDescriptor(fn,"load");
    const missing=Object.getOwnPropertyDescriptor(child,"load");
    const reflected=missing===undefined && reads===0 && d.get===lazy &&
      d.set===undefined && "set" in d && !("value" in d) && !("writable" in d) &&
      d.configurable && !d.enumerable;
    module.exports=reflected && d.get.call(child) && reads===1;
  `],
  ["key conversion happens once before observing the target and after coercibility",`
    const o={};let trace="",caught=false;
    const k={toString:function(){trace+="key";o.x=undefined;return "x";}};
    try{Object.getOwnPropertyDescriptor(null,k);}catch(e){caught=e instanceof TypeError;}
    const d=Object.getOwnPropertyDescriptor(o,k);
    module.exports=caught && trace==="key" && "value" in d && d.value===undefined &&
      d.configurable && d.writable && d.enumerable && !("set" in d);
  `],
  ["a UTF-16 index is an enumerable, read-only own property",`
    const read=Object.getOwnPropertyDescriptor;
    const d=read("ab",1),size=read("ab","length");
    module.exports=d.value==="b" && d.enumerable && !d.configurable && !d.writable &&
      size.value===2 && !size.enumerable && !size.writable && !size.configurable &&
      read("ab","01")===undefined && read(false,"valueOf")===undefined;
  `],
  ["metadata, nonconstruction and missing arguments",`
    const f=Object.getOwnPropertyDescriptor;let count=0;
    try{new f({},"x");}catch(e){if(e instanceof TypeError)count++;}
    try{f();}catch(e){if(e instanceof TypeError)count++;}
    module.exports=count===2 && f.length===2 && f.name==="getOwnPropertyDescriptor" &&
      f.prototype===undefined && f({undefined:2}).value===2;
  `]
])test("own descriptor "+title,()=>expect(compareModule(source).loaded).toMatchObject({value:true}));

for(const source of [
  `function f(){} let n=0;
   if(flag)Object.defineProperty(f,"x",{get:function(){n++;return 3;}});
   else f.x=undefined;
   const d=Object.getOwnPropertyDescriptor(f,"x");
   const observed="get" in d;
   const proof=n===0 && (flag?observed && !("value" in d):!observed && "value" in d && d.writable);`,
  `const a={};
   if(flag)a.x=undefined;
   const d=Object.getOwnPropertyDescriptor(a,"x");
   const observed=d!==undefined;
   const proof=flag?observed && d.value===undefined:!observed;`
])test("conditional descriptor preserves key presence and shape",()=>{
  for(const flag of [true,false])expect(compareModule("const flag="+flag+";"+source+"module.exports=proof;").loaded)
    .toMatchObject({value:true});
  const [done,ctx]=evaluateCode(source,setVariablesInScope(nodeInitialExecutionContext,{flag:ESBoolean()}));
  expect(done).toBe(Undefined);
  expect(ctx.value.scope.proof).toMatchObject({value:true});
  expect(resolveBoolean(ctx.value.scope.observed as TESBoolean)).toBeUndefined();
});

test("an unmodeled target does not become a missing property",()=>{
  const [done]=evaluateCode('const d=Object.getOwnPropertyDescriptor(flag?Math:{x:1},"x");const proof=d.value===1;',
    setVariablesInScope(nodeInitialExecutionContext,{flag:ESBoolean()}));
  if(!isForkedCompletion(done))throw Error("Expected a guarded result");
  expect(done.consequent[0]).toMatchObject({type:"ExecutionBoundary",kind:"unsupported"});
  expect(done.alternate[1].value.scope.proof).toMatchObject({value:true});
});

test("recursive key conversion stops only its path and releases the depth budget",()=>{
  const [done]=evaluateCode(`
    const read=Object.getOwnPropertyDescriptor,o={x:1};
    const key={toString(){return read(o,key);}};
    const result=flag?read(o,key):read(o,"x").value;
  `,setVariablesInScope(nodeInitialExecutionContext,{flag:ESBoolean()}));
  if(!isForkedCompletion(done))throw Error("Expected a guarded result");
  expect(done.consequent[0]).toMatchObject({type:"ExecutionBoundary",kind:"budget"});
  expect(done.alternate[1].value.scope.result).toMatchObject({value:1});
});
