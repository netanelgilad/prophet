import { execFileSync } from "child_process";
import { evaluateCode, isExecutionBoundary, isForkedCompletion, nodeInitialExecutionContext } from "../src";
import { ESBoolean } from "../src/boolean/ESBoolean";
import { setVariablesInScope } from "../src/execution-context/ExecutionContext";
import { getProperties } from "../src/execution-context/Heap";
import { ESObject } from "../src/Object";
import { ESString } from "../src/string/String";
import { resolveBoolean } from "../src/symbolic";
import { Any, TESBoolean, Undefined } from "../src/types";
import { assertPinnedNode } from "./commonjs/oracle";

beforeAll(assertPinnedNode);
function run(source: string, inputs: Record<string, Any> = {}) {
  return evaluateCode(source, setVariablesInScope(nodeInitialExecutionContext, inputs));
}

for (const [name, source] of [
  ["fresh data default attributes, metadata and receiver identity", `
    const object={a:1}, f=Object.defineProperty, list=["v"];
    const same=f(object,"hidden",{value:list});
    object.hidden=42; object.after=true;
    list.push(2);
    const proof="defineProperty" in Object && f.name==="defineProperty" && f.length===3 &&
      f.prototype===undefined && object===same && object.hidden===list && object.hidden.length===2 &&
      "hidden" in object && object.hasOwnProperty("hidden") && Object.keys(object).join(",")==="a,after";
  `],
  ["spread, for-in and inherited shadowing", `
    function C(){}
    C.prototype={secret:7,visible:true};
    const child=new C(); child.a=1;
    Object.defineProperty(child,"secret",{value:9});
    Object.defineProperty(child,"other",{enumerable:1});
    let seen=""; for(const key in child)seen+=key;
    const copy={...child};
    const proof=seen==="aothervisible" && !("secret" in copy) && "other" in copy &&
      child.secret===9 && copy.other===undefined;
  `],
  ["writable but hidden values stay hidden after assignment", `
    const target={};
    Object.defineProperty(target,"x",{value:2,writable:true});
    target.x+=2;
    Object.defineProperty(target,3,{value:4,enumerable:true});
    target[3]=5;
    const proof=target.x===4 && target[3]===4 && Object.keys(target).join()==="3";
  `],
  ["strict and sloppy assignment respect inherited read-only data", `
    const proto={}; Object.defineProperty(proto,"x",{value:3});
    function C(){} C.prototype=proto;
    const c=new C();
    const assigned=(c.x=2);
    function strict(){ "use strict"; c.x=4; }
    let caught=false; try{strict();}catch(e){caught=e instanceof TypeError;}
    const proof=caught && assigned===2 && c.x===3 && !c.hasOwnProperty("x");
  `],
  ["key conversion effects, inherited descriptor fields and abrupt completion", `
    const target={}; let n=0;
    function D(){} D.prototype={writable:true,enumerable:true,value:"earlier"};
    const d=new D();
    const key={toString(){n+=1;d.value=42;return "x";}};
    Object.defineProperty(target,key,d);
    const first=target.x;target.x=1;
    let caught=false;
    try{Object.defineProperty(target,{toString(){throw 27;}},null);}catch(e){caught=e===27;}
    const proof=first===42 && target.x===1 && caught && n===1 && Object.keys(target)[0]==="x";
  `],
  ["invalid target precedes conversion, invalid descriptor follows conversion", `
    let n=0,c=0;const k={toString(){n+=1;return "x";}};
    try{Object.defineProperty(null,k,{});}catch(e){if(e instanceof TypeError)c+=1;}
    try{Object.defineProperty({},k,0);}catch(e){if(e instanceof TypeError)c+=1;}
    try{new Object.defineProperty({},k,{});}catch(e){if(e instanceof TypeError)c+=1;}
    const proof=n===1 && c===3;
  `],
  ["prototype spellings are ordinary keys", `
    const target={};
    Object.defineProperty(target,"__proto__",{value:3});
    Object.defineProperty(target,"constructor",{value:4,enumerable:true});
    target.next=1;
    const proof=target.__proto__===3 && target.constructor===4 &&
      Object.keys(target).join(",")==="constructor,next";
  `]
]) test("Object.defineProperty " + name, () => {
  expect(execFileSync(process.env.PROPHET_NODE_BINARY || process.execPath,
    ["-e",source + ";process.stdout.write(String(proof));"],{encoding:"utf8",timeout:10000})).toBe("true");
  const [done, context] = run(source);
  expect(done).toBe(Undefined);
  expect(context.value.scope.proof).toMatchObject({value:true});
});

test("fresh descriptor attributes are heap-local and follow the defining branch", () => {
  const target=ESObject(), flag=ESBoolean();
  const [done,after]=run(`
    if(flag)Object.defineProperty(target,"x",{value:3});else target.x=3;
    target.x=4;
    const keys=Object.keys(target).length;
    const changed=target.x===4;
    const proof=flag ? !changed && keys===0 : changed && keys===1;
  `,{target,flag});
  expect(done).toBe(Undefined);
  expect(resolveBoolean(after.value.scope.changed as TESBoolean,[])).toBeUndefined();
  expect(after.value.scope.proof).toMatchObject({value:true});
  expect(getProperties(target,nodeInitialExecutionContext)).toEqual({});
});

test("conditional creation and symbolic enumerable/writable fields preserve both alternatives", () => {
  const [done,after]=run(`
    const t={};
    if(on)Object.defineProperty(t,"present",{});
    Object.defineProperty(t,"x",{value:0,writable:on,enumerable:on});
    t.x=5;
    const proof=on ? "present" in t && t.x===5 && Object.keys(t).join()==="x" :
      !("present" in t) && t.x===0 && Object.keys(t).length===0;
  `,{on:ESBoolean()});
  expect(done).toBe(Undefined);
  expect(after.value.scope.proof).toMatchObject({value:true});
});

test("unsupported non-configurable redefinition retains the alternative and prior effects", () => {
  const flag=ESBoolean();
  const [done]=run(`
    const o={};let n=0;
    if(flag)Object.defineProperty(o,"k",{value:3});
    Object.defineProperty(o,"k",{value:(n=1)});
    n=2;
  `,{flag});
  if(!isForkedCompletion(done))throw Error("Missing conditional stop");
  for(const [value,after] of [done.consequent,done.alternate]){
    const active=resolveBoolean(flag,after.value.knowledge);
    expect(isExecutionBoundary(value)).toBe(active);
    expect(after.value.scope.n).toMatchObject({value:active?1:2});
  }
});

test("setters, open keys, exotic targets and unknown descriptor reads stay unsupported", () => {
  for(const source of [
    'Object.defineProperty({},"x",{set(value){}});',
    'Object.defineProperty({},key,{});',
    'Object.defineProperty([],"x",{});',
    'Object.defineProperty(Object.prototype,"x",{});',
    'Object.defineProperty({},"x",partial);',
    'Object.defineProperty(partial,"x",{});'
  ]) expect(run(source,{key:ESString(),partial:Object.assign(ESObject(),{unknownProperties:"partial"})})[0])
    .toMatchObject({type:"ExecutionBoundary",kind:"unsupported"});
});

test("for-in keeps symbolic visibility including a hidden shadow of inherited data", () => {
  const [done,after]=run(`
    function F(){} F.prototype={x:5};
    const o=new F();
    Object.defineProperty(o,"x",{value:1,enumerable:flag});
    let visited=false;
    for(const key in o)visited=true;
    const proof=flag ? visited : !visited;
  `,{flag:ESBoolean()});
  expect(done).toBe(Undefined);
  expect(resolveBoolean(after.value.scope.visited as TESBoolean,[])).toBeUndefined();
  expect(after.value.scope.proof).toMatchObject({value:true});
});

test("for-in captures inherited enumerable keys before the body installs a hidden own shadow", () => {
  const source=`
    function C(){} C.prototype={last:1};
    const child=new C();child.first=1;
    let keys="";
    for (const key in child) {
      keys+=key;
      if(key==="first")Object.defineProperty(child,"last",{value:2});
    }
    const proof=keys==="firstlast" && child.last===2 && Object.keys(child).length===1;
  `;
  expect(execFileSync(process.env.PROPHET_NODE_BINARY || process.execPath,
    ["-e",source+";process.stdout.write(String(proof));"],{encoding:"utf8",timeout:10000})).toBe("true");
  const [done,after]=run(source);
  expect(done).toBe(Undefined);
  expect(after.value.scope.proof).toMatchObject({value:true});
});

test("read-only assignment in strict code throws only on the non-writable branch", () => {
  const [done,after]=run(`
    "use strict";
    const o={};
    Object.defineProperty(o,"x",{value:1,writable:allowed,configurable:allowed});
    let caught=false;
    try{o.x=2;}catch(e){caught=e instanceof TypeError;}
    const proof=allowed ? o.x===2 && !caught : o.x===1 && caught;
  `,{allowed:ESBoolean()});
  expect(done).toBe(Undefined);
  expect(after.value.scope.proof).toMatchObject({value:true});
});

test("an assignment can create a writable enumerable property on the absent branch", () => {
  const [done,after]=run(`
    const o={};
    if(hidden)Object.defineProperty(o,"x",{value:1});
    o.x=3;
    const proof=hidden ? o.x===1 && Object.keys(o).length===0 :
      o.x===3 && Object.keys(o).length===1;
  `,{hidden:ESBoolean()});
  expect(done).toBe(Undefined);
  expect(after.value.scope.proof).toMatchObject({value:true});
});

for (const field of ["enumerable","configurable","writable"]) {
  test("an unclassified " + field + " stops only its branch before later descriptor checks", () => {
    const [direct] = run(`Object.defineProperty({},"x",{${field}:other});`,{other:{type:"unclassified"}});
    expect(direct).toMatchObject({type:"ExecutionBoundary",kind:"unsupported"});
    const [done] = run(`
      const target = {};
      if (flag) Object.defineProperty(target,"x",{${field}:other,get:undefined});
      else Object.defineProperty(target,"x",{value:1});
    `, {flag:ESBoolean(),other:{type:"unclassified"}});
    if (!isForkedCompletion(done)) throw Error("Expected a stopped branch beside normal completion");
    expect(done.consequent[0]).toMatchObject({type:"ExecutionBoundary",kind:"unsupported",
      message:expect.stringContaining(field)});
    expect(done.alternate[0]).toBe(Undefined);
  });
}

test("deep assignment skips irrelevant attributes but never bypasses a possible read-only ancestor", () => {
  const ancestor = ESObject();
  let input = ancestor;
  for (let i=0;i<140;i++) {
    const child = ESObject();
    child.prototype = input;
    input = child;
  }
  const [done,after] = run(`
    Object.defineProperty(ancestor,"locked",{value:1});
    input.free = 2;
    const seen = input.free;
    input.locked = 3;
  `,{input,ancestor});
  expect(after.value.scope.seen).toMatchObject({value:2});
  expect(done).toMatchObject({type:"ExecutionBoundary",kind:"budget"});
  expect(getProperties(input,after)).not.toHaveProperty("locked");
});
