import { execFileSync } from "child_process";
import { evaluateCode, nodeInitialExecutionContext } from "../src";
import { ESBoolean } from "../src/boolean/ESBoolean";
import { isExecutionBoundary, isForkedCompletion } from "../src/execution-context/Completion";
import { ExecutionContext, setVariablesInScope } from "../src/execution-context/ExecutionContext";
import { getStringPrototype } from "../src/string/String";
import { resolveBoolean } from "../src/symbolic";
import { Any, Undefined } from "../src/types";
import { assertPinnedNode } from "./commonjs/oracle";

beforeAll(assertPinnedNode);
function run(source: string, inputs: Record<string,Any> = {}) {
  return evaluateCode(source, setVariablesInScope(nodeInitialExecutionContext, inputs));
}

function compare(source: string) {
  const native = execFileSync(process.env.PROPHET_NODE_BINARY || process.execPath,
    ["-e", source + ";process.stdout.write(JSON.stringify(proof));"],
    { encoding: "utf8", timeout: 10000, env: { ...process.env, NODE_OPTIONS: "", NODE_PATH: "" } });
  expect(native).toBe("true");
  const [done,ctx] = run(source);
  expect(isExecutionBoundary(done)).toBe(false);
  expect(ctx.value.scope.proof).toMatchObject({value:true});
}

const methods = ["trim","toLowerCase","toUpperCase","match","charAt","charCodeAt","indexOf",
  "includes","startsWith","lastIndexOf","normalize","replace","substring","concat","slice","toString","valueOf"];

test.each(methods)("String.prototype.%s is a writable non-enumerable configurable own method", method => {
  compare(`const p=String.prototype, d=Object.getOwnPropertyDescriptor(p,"${method}");
    const proof=d.value===p.${method} && typeof d.value==="function" &&
      d.writable===true && d.enumerable===false && d.configurable===true &&
      !("get" in d) && !("set" in d) && Object.keys(d).join(",")==="value,writable,enumerable,configurable";`);
});

test("reads the current own value after key coercion and preserves earlier snapshots", () => {
  compare(`const p=String.prototype, inspect=Object.getOwnPropertyDescriptor;
    const before=inspect(p,"indexOf"), original=p.indexOf;
    let n=0;
    const key={toString(){n++;p.indexOf=undefined;return "indexOf";}};
    const changed=inspect(p,key);
    const replacement=function(){return 123;};
    p.indexOf=replacement;
    const after=inspect(p,"indexOf"); after.writable=false; after.value=0;
    const last=inspect(p,"indexOf");
    const proof=n===1 && before.value===original && original.call("abc","c")===2 &&
      changed.value===undefined && !changed.enumerable && changed.writable && changed.configurable &&
      after!==last && last.value===replacement && last.writable && !last.enumerable && last.configurable;`);
});

test("conditional replacement and computed method name retain the selected identity", () => {
  const [,ctx] = run(`const p=String.prototype, original=p.indexOf;
    if(flag) p.indexOf=1;
    const d=Object.getOwnPropertyDescriptor(p,"indexOf");
    const x=Object.getOwnPropertyDescriptor(p, flag ? "indexOf" : "trim");
    const proof=flag ? d.value===1 && x.value===1 && !d.enumerable :
      d.value===original && x.value===p.trim && d.configurable;`, {flag:ESBoolean()});
  expect(resolveBoolean(ctx.value.scope.proof as ReturnType<typeof ESBoolean>,ctx.value.knowledge)).toBe(true);
});

test.each([
  'Object.getOwnPropertyDescriptor(p,"length")',
  'Object.getOwnPropertyDescriptor(p,"constructor")',
  'Object.getOwnPropertyDescriptor(p,"split")',
  'Object.getOwnPropertyDescriptor(p,"hasOwnProperty")',
  'Object.getOwnPropertyDescriptor(p.indexOf,"name")',
  'Object.getOwnPropertyDescriptor(copy,"indexOf")',
  'Object.getOwnPropertyDescriptor(p,Symbol.iterator)',
  'p.extra=p.trim; Object.getOwnPropertyDescriptor(p,"extra")',
  'delete p.indexOf',
  'Object.defineProperty(p,"indexOf",{value:0})'
])("unsupported descriptor operation %s preserves sibling", operation => {
  const [done]=run(`const p=String.prototype;let ok=false;
    if(flag){${operation};}else{ok=Object.getOwnPropertyDescriptor(p,"indexOf").value===p.indexOf;}`,
    {flag:ESBoolean(),copy:{...getStringPrototype()}});
  if(!isForkedCompletion(done))throw Error("expected a guarded completion");
  expect(done.consequent[0]).toMatchObject({kind:"unsupported"});
  expect(done.alternate[1].value.scope.ok).toMatchObject({value:true});
});

test("conditional lookup retains a fresh descriptor on the supported branch",()=>{
  const [done]=run(`const p=String.prototype;
    const d=Object.getOwnPropertyDescriptor(p,flag?"repeat":"indexOf");
    const ok=d.value===p.indexOf && !d.enumerable;`,{flag:ESBoolean()});
  if(!isForkedCompletion(done))throw Error("expected a guarded completion");
  expect(done.consequent[0]).toMatchObject({kind:"unsupported"});
  expect(done.alternate[1].value.scope.ok).toMatchObject({value:true});
});

test("no invented descriptor for missing, accessor or reconfigured storage",()=>{
  const p=getStringPrototype();
  const properties={...p.properties};
  delete properties.indexOf;
  const attributes=new Map([["indexOf",{writable:ESBoolean(false),enumerable:ESBoolean(true),configurable:ESBoolean(false)}]]);
  for(const entry of [{properties},{properties:p.properties,attributes},
    {properties:{...p.properties,indexOf:{type:"function-getter",get:Undefined}}},
    {properties:p.properties,presence:{indexOf:ESBoolean()}}]){
    const ctx=ExecutionContext({...nodeInitialExecutionContext.value,heap:new Map([[p,entry]])});
    const [done]=evaluateCode('Object.getOwnPropertyDescriptor(String.prototype,"indexOf");',ctx);
    expect(done).toMatchObject({kind:"unsupported"});
  }
});
