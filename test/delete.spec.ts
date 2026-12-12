import { execFileSync } from "child_process";
import { evaluateCode, isExecutionBoundary, isForkedCompletion, nodeInitialExecutionContext } from "../src";
import { ESBoolean } from "../src/boolean/ESBoolean";
import { setVariablesInScope } from "../src/execution-context/ExecutionContext";
import { dataAttributes, getProperties, markPartialIntrinsic, removeProperty } from "../src/execution-context/Heap";
import { ESObject } from "../src/Object";
import { ESString } from "../src/string/String";
import { Any, ESNumber, Undefined } from "../src/types";
import { assertPinnedNode } from "./commonjs/oracle";

beforeAll(assertPinnedNode);
function run(source: string, inputs: Record<string, Any> = {}) {
  return evaluateCode(source, setVariablesInScope(nodeInitialExecutionContext, inputs));
}

for (const [name, source] of [
  ["own data, alias, absent and inherited properties", `
    const o={x:1,y:undefined}, alias=o;
    const proof=delete o.x && !("x" in alias) && delete o.x && delete o.y &&
      delete alias.toString && "toString" in o && Object.keys(o).length===0;`],
  ["shadow deletion reveals an inherited nonconfigurable property", `
    const proto={};Object.defineProperty(proto,"p",{value:7,writable:true});
    function C(){} C.prototype=proto;
    const child=new C();child.p=9;
    const proof=child.p===9 && delete child.p && child.p===7 && delete child.p && proto.p===7;`],
  ["deleting a configurable property discards its descriptor and insertion order", `
    const o={a:0};
    Object.defineProperty(o,"b",{configurable:true,value:2});
    o.c=3;const ok=delete o.b;
    o.b=4;
    const proof=ok && o.b===4 && Object.keys(o).join(",")==="a,c,b";`],
  ["nonconfigurable properties fail silently or throw under strict mode", `
    const o={};Object.defineProperty(o,"fixed",{value:42,writable:true});
    function strict(){ "use strict";return delete o.fixed; }
    let caught=false;try{strict();}catch(e){caught=e instanceof TypeError;}
    const proof=caught && !(delete o.fixed) && o.fixed===42;`],
  ["computed keys evaluate once in order and can alter the target", `
    let trace="";const o={x:1};
    function object(){trace+="o";return o;}
    function key(){trace+="k";return {toString(){trace+="s";o.y=2;return "y";}};}
    const ok=delete object()[key()];
    try{delete o[{toString(){throw "X";}}];}catch(e){trace+=e;}
    const proof=ok && trace==="oksX" && !("y" in o) && o.x===1;`],
  ["nullish bases evaluate key expressions before TypeError without coercing", `
    let trace="";
    function key(){trace+="k";return {toString(){trace+="s";return "x";}};}
    try{delete null[key()];}catch(e){if(e instanceof TypeError)trace+="n";}
    try{delete undefined.x;}catch(e){if(e instanceof TypeError)trace+="u";}
    const proof=trace==="knu";`],
  ["numeric keys and prototype spellings are ordinary data", `
    const o={0:2,constructor:1};Object.defineProperty(o,"__proto__",{value:3,configurable:true});
    const proof=delete o[0] && delete o.constructor && delete o.__proto__ &&
      !o.hasOwnProperty("__proto__") && !o.hasOwnProperty("constructor") && !("0" in o);`]
]) test("delete " + name, () => {
  expect(execFileSync(process.env.PROPHET_NODE_BINARY || process.execPath,
    ["-e",source + ";process.stdout.write(String(proof));"],{encoding:"utf8",timeout:10000})).toBe("true");
  const [done, context] = run(source);
  expect(done).toBe(Undefined);
  expect(context.value.scope.proof).toMatchObject({value:true});
});

test("symbolic configurability keeps both outcomes and strict exceptions", () => {
  const [done,after]=run(`
    const o={};Object.defineProperty(o,"x",{value:9,configurable:flag});
    const ok=delete o.x;
    function strict(){"use strict";delete o.x;}
    let caught=false;try{strict();}catch(e){caught=e instanceof TypeError;}
    const proof=flag?ok&&!caught&&!("x" in o):!ok&&caught&&o.x===9;
  `,{flag:ESBoolean()});
  expect(done).toBe(Undefined);
  expect(after.value.scope.proof).toMatchObject({value:true});
  expect(after.value.scope.ok).toMatchObject({value:undefined});
});

test("conditional keys and own absence keep order and the initial heap", () => {
  const o=ESObject({a:ESNumber(1),b:ESNumber(2)});
  const [done,after]=run(`
    if(flag)o.x=1;
    const absent=delete o.x;
    const ok=delete o[flag?"a":"b"];
    const proof=absent&&ok&&!("x" in o)&&(flag?Object.keys(o).join()==="b":Object.keys(o).join()==="a");
  `,{flag:ESBoolean(),o});
  expect(done).toBe(Undefined);
  expect(after.value.scope.proof).toMatchObject({value:true});
  expect(getProperties(o,nodeInitialExecutionContext)).toEqual(o.properties);
  expect(Object.keys(o.properties)).toEqual(["a","b"]);
});

test("unsupported receivers preserve the completing sibling", () => {
  const [done]=run(`const o={x:1};const ok=delete (flag?[]:o).x;const proof=ok&&!("x" in o);`,{flag:ESBoolean()});
  if(!isForkedCompletion(done))throw Error("missing fork");
  expect(isExecutionBoundary(done.consequent[0])).toBe(true);
  expect(done.alternate[1].value.scope.proof).toMatchObject({value:true});
});

test("open keys and partial or exotic receivers remain explicit", () => {
  for(const source of ['delete o[key];','delete input.x;','delete partial.x;','delete [].x;','delete "a"[0];']){
    const [done]=run(source,{o:ESObject(),key:ESString(),input:{type:"unclassified"},
      partial:Object.assign(ESObject(),{unknownProperties:"partial"})});
    expect(done).toMatchObject({type:"ExecutionBoundary",kind:"unsupported"});
  }
});

test("conditional deletion and recreation retain unrelated descriptors", () => {
  const [done,after]=run(`
    const o={a:1};
    Object.defineProperty(o,"x",{value:2,enumerable:true,configurable:true});
    Object.defineProperty(o,"y",{value:3,enumerable:true});
    if(flag)delete o.x;
    o.x=4;
    const fixed=!(delete o.y)&&o.y===3;
    const proof=fixed&&(flag?o.x===4&&Object.keys(o).join()==="a,y,x":
      o.x===2&&Object.keys(o).join()==="a,x,y");
  `,{flag:ESBoolean()});
  expect(done).toBe(Undefined);
  expect(after.value.scope.proof).toMatchObject({value:true});
});

test("low-level removal requires proven configurability and leaves earlier heaps intact", () => {
  const o=ESObject();
  const [done,after]=run(`
    Object.defineProperty(o,"x",{value:1,configurable:flag});
    Object.defineProperty(o,"y",{value:2,configurable:true});
  `,{o,flag:ESBoolean()});
  expect(done).toBe(Undefined);
  expect(()=>removeProperty(o,"x",after)).toThrow("requires a configurable data property");
  const next=removeProperty(o,"y",after);
  expect(dataAttributes(o,after)!.has("y")).toBe(true);
  expect(dataAttributes(o,next)!.has("y")).toBe(false);
  expect(dataAttributes(o,next)!.has("x")).toBe(true);
});

test("deferred intrinsic names never prove own absence", () => {
  const o=markPartialIntrinsic(ESObject(),"test",["deferred"]);
  const [done]=run("delete o.deferred;",{o});
  expect(done).toMatchObject({type:"ExecutionBoundary",kind:"unsupported"});
});
