import { evaluateCode, isForkedCompletion, nodeInitialExecutionContext } from "../src";
import { ESBoolean } from "../src/boolean/ESBoolean";
import { setVariablesInScope } from "../src/execution-context/ExecutionContext";
import { dataAttributes, getProperties } from "../src/execution-context/Heap";
import { opaqueReference } from "../src/execution-context/opaque-reference";
import { installErrorStackHooks } from "../src/node/error-stack";
import { ESObject } from "../src/Object";
import { resolveBoolean } from "../src/symbolic";
import { TESBoolean, Undefined } from "../src/types";
import { assertPinnedNode, compareModule } from "./commonjs/oracle";

beforeAll(assertPinnedNode);

for (const [name, source] of [
  ["repeated non-writable hidden data on a null-prototype settings object", `
    const o=Object.create(null), alias=o;
    Object.defineProperty(o,"default",{configurable:true,value:false});
    const same=Object.defineProperty(alias,"default",{configurable:true,value:true});
    alias.default=false;
    const d=Object.getOwnPropertyDescriptor(o,"default");
    const proof=same===o && d.value===true && !d.enumerable && !d.writable && d.configurable &&
      Object.keys(o).length===0 && !("default" in {...o});
  `],
  ["ordinary assignment defaults persist, explicit undefined differs from omission", `
    const o={a:1,x:2,b:3};
    Object.defineProperty(o,"x",{});
    const before=o.x;
    Object.defineProperty(o,"x",{value:undefined});
    const d=Object.getOwnPropertyDescriptor(o,"x");
    o.x=5;
    const proof=before===2 && d.value===undefined && d.enumerable && d.writable && d.configurable &&
      o.x===5 && Object.keys(o).join(",")==="a,x,b";
  `],
  ["changing visibility keeps insertion order and permits later locking", `
    const o={a:1};
    Object.defineProperty(o,"x",{configurable:true,value:2});
    o.b=3;
    Object.defineProperty(o,"x",{enumerable:true,writable:true});
    o.x=4;
    Object.defineProperty(o,"x",{configurable:false,writable:false});
    o.x=5;
    const proof=o.x===4 && ({...o}).x===4 && !delete o.x && Object.keys(o).join(",")==="a,x,b";
  `],
  ["an inherited descriptor supplies attributes and preserves omitted value identity", `
    const value={},o={x:value},d=Object.create({writable:false,enumerable:false});
    Object.defineProperty(o,"x",d);o.x=42;
    const proof=o.x===value && !o.propertyIsEnumerable("x") && delete o.x;
  `],
  ["descriptor getters can replace the value before omitted fields are resolved", `
    const o={x:1},d={};let log="";
    Object.defineProperty(d,"enumerable",{get:function(){o.x=3;log+="e";return false;}});
    Object.defineProperty(d,"configurable",{get:function(){log+="c";return true;}});
    Object.defineProperty(o,"x",d);
    const result=Object.getOwnPropertyDescriptor(o,"x");
    const proof=log==="ec" && result.value===3 && !result.enumerable && result.writable && result.configurable;
  `],
  ["a getter deletes the previous field so fresh defaults apply", `
    const o={x:1},d={};
    Object.defineProperty(d,"value",{get:function(){delete o.x;return 2;}});
    Object.defineProperty(o,"x",d);
    const result=Object.getOwnPropertyDescriptor(o,"x");
    const proof=result.value===2 && !result.enumerable && !result.writable && !result.configurable;
  `],
  ["a getter creates the field before a generic descriptor applies", `
    const o={},d={};
    Object.defineProperty(d,"enumerable",{get:function(){o.x=3;return false;}});
    Object.defineProperty(o,"x",d);
    const result=Object.getOwnPropertyDescriptor(o,"x");
    const proof=result.value===3 && !result.enumerable && result.writable && result.configurable;
  `],
  ["an abrupt descriptor getter preserves prior effects only", `
    const o={x:1},d={value:3};let caught=false;
    Object.defineProperty(d,"writable",{get:function(){o.x=2;throw 7;}});
    try{Object.defineProperty(o,"x",d);}catch(e){caught=e===7;}
    const proof=caught && o.x===2;
  `],
  ["own prototype spelling and indexed names keep their positions", `
    const o={2:1,1:2};
    Object.defineProperty(o,"__proto__",{configurable:true,value:3});
    Object.defineProperty(o,"__proto__",{value:4,enumerable:true});
    Object.defineProperty(o,"2",{value:5});
    const proof=o.__proto__===4 && Object.getPrototypeOf(o)===Object.prototype && o[2]===5 &&
      Object.keys(o).join(",")==="1,2,__proto__";
  `]
])test("configurable data redefinition: "+name,()=>{
  expect(compareModule(source+"module.exports=proof;").loaded).toMatchObject({value:true});
});

for (const body of [
  `const o={};
    if(flag)o.x=2;
    Object.defineProperty(o,"x",{value:3});
    const d=Object.getOwnPropertyDescriptor(o,"x"), change=d.writable;
    const proof=d.value===3 && (flag ? d.enumerable&&d.configurable&&change : !d.enumerable&&!d.configurable&&!change);`,
  `const o={};
    Object.defineProperty(o,"x",{value:flag?1:2,configurable:true,writable:flag,enumerable:flag});
    Object.defineProperty(o,"x",{configurable:false});
    o.x=3;
    const d=Object.getOwnPropertyDescriptor(o,"x"), change=d.value===3;
    const proof=!d.configurable && (flag?change&&d.enumerable&&d.writable:d.value===2&&!d.writable&&!d.enumerable);`,
  `const o={x:1}, d=flag ? {value:undefined} : {writable:false};
    Object.defineProperty(o,"x",d);
    const change=o.x===undefined;
    const proof=flag ? change&&Object.getOwnPropertyDescriptor(o,"x").writable :
      o.x===1&&!Object.getOwnPropertyDescriptor(o,"x").writable;`
]) test("omitted fields preserve prior symbolic state: "+body,()=>{
  for(const flag of [false,true])expect(compareModule("const flag="+flag+";"+body+"module.exports=proof;").loaded)
    .toMatchObject({value:true});
  const [done,ctx]=evaluateCode(body,setVariablesInScope(nodeInitialExecutionContext,{flag:ESBoolean()}));
  expect(done).toBe(Undefined);
  expect(resolveBoolean(ctx.value.scope.proof as TESBoolean,ctx.value.knowledge)).toBe(true);
  expect(resolveBoolean(ctx.value.scope.change as TESBoolean,ctx.value.knowledge)).toBeUndefined();
});

for (const setup of [
  "Object.defineProperty(o,'x',{value:1,configurable:!flag});",
  "if(flag)Object.defineProperty(o,'x',{configurable:true,get:function(){calls++;return 2;}});else o.x=1;",
  "if(flag)Object.defineProperty(o,'x',{value:1});else o.x=1;",
  "Error.stackTraceLimit=0;if(flag)Error.captureStackTrace(o);else o.stack=1;"
])test("guarded previous slots retain ordinary siblings: "+setup,()=>{
  const flag=ESBoolean();
  const key=setup.includes("captureStackTrace")?"stack":"x";
  const [done]=evaluateCode(`
    const o={};let calls=0;
    ${setup}
    Object.defineProperty(o,"${key}",{value:++calls});
    const proof=calls===1 && o.${key}===1;`,
    setVariablesInScope(installErrorStackHooks(nodeInitialExecutionContext),{flag}));
  if(!isForkedCompletion(done))throw Error("Expected a conditional boundary");
  const paths=[done.consequent,done.alternate];
  const denied=paths.find(([,ctx])=>resolveBoolean(flag,ctx.value.knowledge)===true)!;
  const allowed=paths.find(([,ctx])=>resolveBoolean(flag,ctx.value.knowledge)===false)!;
  expect(denied[0]).toMatchObject({kind:"unsupported",message:expect.stringMatching(/redefinition/)});
  expect(denied[1].value.scope.calls).toMatchObject({value:1});
  expect(allowed[1].value.scope.proof).toMatchObject({value:true});
});

test("prior state remains immutable and ordinary writes still respect read-only data",()=>{
  const o=ESObject();
  const [,prior]=evaluateCode('Object.defineProperty(o,"x",{value:1,configurable:true});',
    setVariablesInScope(nodeInitialExecutionContext,{o}));
  const [done,after]=evaluateCode('Object.defineProperty(o,"x",{value:2,writable:true});',prior);
  expect(done).toBe(Undefined);
  expect(getProperties(o,prior).x).toMatchObject({value:1});
  expect(dataAttributes(o,prior)!.get("x")!.writable.value).toBe(false);
  expect(getProperties(o,after).x).toMatchObject({value:2});
  expect(dataAttributes(o,after)!.get("x")!.writable.value).toBe(true);
});

test("an opaque descriptor cannot prove omission on a configurable target",()=>{
  const [done]=evaluateCode('const o={x:2};Object.defineProperty(o,"x",source);',
    setVariablesInScope(nodeInitialExecutionContext,{source:opaqueReference(ESObject())}));
  expect(done).toMatchObject({kind:"unsupported"});
});
