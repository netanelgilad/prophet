import { Array as ESArray } from "../src/array/Array";
import { execFileSync } from "child_process";
import { evaluateCode, isExecutionBoundary, isForkedCompletion, nodeInitialExecutionContext } from "../src";
import { ESBoolean } from "../src/boolean/ESBoolean";
import { setVariablesInScope } from "../src/execution-context/ExecutionContext";
import { ESObject } from "../src/Object";
import { resolveBoolean } from "../src/symbolic";
import { Any, ESNumber, Undefined } from "../src/types";
import { assertPinnedNode } from "./commonjs/oracle";

beforeAll(assertPinnedNode);
function run(source: string, inputs: Record<string, Any> = {}) {
  return evaluateCode(source, setVariablesInScope(nodeInitialExecutionContext, inputs));
}

for (const [name, source] of [
  ["shared method, metadata, no construction and callable check even when empty", `
    const f=Array.prototype.some;
    let a=false,b=false,c=false;
    try{f.call(null,()=>true);}catch(e){a=e instanceof TypeError;}
    try{[].some();}catch(e){b=e instanceof TypeError;}
    try{new f();}catch(e){c=e instanceof TypeError;}
    const proof=a && b && c && f.name==="some" && f.length===1 && f.prototype===undefined &&
      f===[].some && ![].hasOwnProperty("some") && Array.prototype.some(()=>true)===false;`],
  ["effects, truthy object, argument order, thisArg and early return", `
    const a=[0,1,2], self={n:0};
    const found=a.some(function(v,i,receiver){
      if (this!==self || receiver!==a || v!==i || i===2) throw 42;
      this.n=this.n+1;
      if(i===1)return {valueOf(){throw 42;}};
      return "";
    },self);
    const proof=found===true && self.n===2;`],
  ["holes, inherited values, explicit undefined and current values under a saved length", `
    const a=[0,,,undefined,4]; let seen="";
    const found=a.some((v,i)=>{
      seen=seen+i;
      if(i===0){a.push(9);Object.prototype[2]=7;a[4]=5;}
      if(i===2 && v!==7 || i===3 && v!==undefined || i===4 && v!==5) throw 42;
      return v===9;
    });
    const proof=found===false && seen==="0234";`],
  ["shrink and fill change only the remaining visits", `
    const a=[1,,3,4];let n=0;
    const result=a.some((v,i)=>{n=n+v;if(i===0)a[1]=6;if(i===1)a.length=2;return 0;});
    const proof=n===7 && !result;`],
  ["length conversion mutates generic receiver before iteration or invalid callback", `
    let n=0, caught=false;
    const a={length:{valueOf(){n=n+1;a[1]=9;return 2.9;}},2:7};
    try{Array.prototype.some.call(a,null);}catch(e){caught=e instanceof TypeError;}
    const hit=Array.prototype.some.call(a,(v,i,r)=>r===a && i===1 && v===9);
    const proof=caught && n===2 && hit && !Array.prototype.some.call(a,v=>v===7);`],
  ["a guest throw preserves the visited prefix", `
    let n=0,caught=false;
    try{[0,1,2].some(i=>{n=n+1;if(i===1)throw 19;return false;});}
    catch(e){caught=e===19;}const proof=caught && n===2;`],
  ["a large length does not prevent a first-position match", `
    const proof=Array.prototype.some.call({0:true,length:Infinity},v=>v);`]
]) test("some " + name, () => {
  expect(execFileSync(process.env.PROPHET_NODE_BINARY || process.execPath,
    ["-e", source + ";process.stdout.write(String(proof));"], {encoding:"utf8",timeout:10000})).toBe("true");
  const [done, context] = run(source);
  expect(done).toBe(Undefined);
  expect(context.value.scope.proof).toMatchObject({value:true});
});

test("a symbolic hit controls later effects and leaves the result undecided", () => {
  const [done,context]=run(`
    const box={calls:0};
    const found=[1,2].some(n=>{box.calls=box.calls+1;return n===1 && flag;});
    const proof=flag ? found && box.calls===1 : !found && box.calls===2;
  `, {flag:ESBoolean()});
  expect(done).toBe(Undefined);
  expect(context.value.scope.found).toMatchObject({value:undefined});
  expect(context.value.scope.proof).toMatchObject({value:true});
});

test("conditional presence still visits an own undefined", () => {
  const [done,context]=run(`
    const a=[,];if(flag)a[0]=undefined;
    const found=a.some(x=>x===undefined);
    const proof=flag ? found : !found;
  `, {flag:ESBoolean()});
  expect(done).toBe(Undefined);
  expect(context.value.scope.proof).toMatchObject({value:true});
});

test("an early hit avoids a later unsupported lookup and retains both branches", () => {
  const flag=ESBoolean();
  const input=Object.assign(ESObject({"0":ESNumber(1),length:ESNumber(2)}),{unknownProperties:"partial"});
  const [done]=run("const found=Array.prototype.some.call(input,x=>flag);",{flag,input});
  if (!isForkedCompletion(done)) throw new Error("missing fork");
  for(const [value,ctx] of [done.consequent,done.alternate]){
    const hit=resolveBoolean(flag,ctx.value.knowledge);
    expect(hit).toBeDefined();
    if(hit) expect(value).toBe(Undefined);
    else expect(isExecutionBoundary(value)).toBe(true);
  }
});

test("visited-position budget preserves earlier callback writes", () => {
  const [done,context]=run(`
    let n=0;
    Array.prototype.some.call({0:1,length:4097},v=>{n=n+1;return false;});
  `);
  expect(done).toMatchObject({type:"ExecutionBoundary",kind:"budget"});
  expect(context.value.scope.n).toMatchObject({value:1});
});

test("conditional callbacks separate a guest TypeError from a later conditional throw", () => {
  const [done,context]=run(`
    let trace="";
    try{
      [1,2,3].some(valid ? function(v){
        trace+=v;
        if(v===2)throw 42;
        return hit;
      } : null);
    }catch(e){trace+=(e===42?"thrown":"invalid");}
    const proof=valid ? (hit ? trace==="1" : trace==="12thrown") : trace==="invalid";
  `, {valid:ESBoolean(),hit:ESBoolean()});
  expect(done).toBe(Undefined);
  expect(context.value.scope.proof).toMatchObject({value:true});
});

test("an open length stops after conversion and before a callback type error", () => {
  const [done,context]=run(`
    let trace="";
    try{Array.prototype.some.call({length:{valueOf(){trace+="length";return open;}}},null);}
    catch(e){trace+="caught";}
  `, {open:ESNumber()});
  expect(done).toMatchObject({type:"ExecutionBoundary",kind:"unsupported"});
  expect(context.value.scope.trace).toMatchObject({value:"length"});
});

test("the unresolved continuation budget preserves each earlier successful prefix", () => {
  const input=ESArray(Array.from({length:17},()=>ESBoolean()));
  let [done]=run("let calls=0; const hit=input.some(v=>{calls+=1;return v;});",{input});
  let hits=0;
  while(isForkedCompletion(done)){
    expect(done.consequent[0]).toBe(Undefined);
    expect(done.consequent[1].value.scope.calls).toMatchObject({value:++hits});
    expect(done.consequent[1].value.scope.hit).toMatchObject({value:true});
    done=done.alternate[0];
  }
  expect(hits).toBe(16);
  expect(done).toMatchObject({type:"ExecutionBoundary",kind:"budget"});
});

test("an unsupported callback result preserves the reached callback and normal sibling", () => {
  const [done]=run(`
    let calls=0;
    const hit=[0].some(()=>{calls+=1;return flag?true:other;});
  `,{flag:ESBoolean(),other:{type:"unclassified"}});
  if(!isForkedCompletion(done))throw Error("missing partial fork");
  expect(done.consequent[0]).toBe(Undefined);
  expect(done.consequent[1].value.scope.hit).toMatchObject({value:true});
  expect(done.alternate[0]).toMatchObject({type:"ExecutionBoundary",kind:"unsupported"});
  expect(done.alternate[1].value.scope.calls).toMatchObject({value:1});
});

test("primitive receivers and unclassified callback values need more information", () => {
  expect(run("Array.prototype.some.call('x',()=>true);")[0]).toMatchObject({type:"ExecutionBoundary",kind:"unsupported"});
  expect(run("[].some(other);",{other:{type:"unclassified"}})[0]).toMatchObject({type:"ExecutionBoundary",kind:"unsupported"});
});
