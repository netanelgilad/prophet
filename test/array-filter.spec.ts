import { execFileSync } from "child_process";
import { evaluateCode, nodeInitialExecutionContext, isExecutionBoundary, isForkedCompletion } from "../src";
import { ESBoolean } from "../src/boolean/ESBoolean";
import { Array as ESArray } from "../src/array/Array";
import { setVariablesInScope } from "../src/execution-context/ExecutionContext";
import { resolveBoolean } from "../src/symbolic";
import { ESObject } from "../src/Object";
import { Any, ESNumber, Undefined } from "../src/types";
import { assertPinnedNode } from "./commonjs/oracle";

beforeAll(assertPinnedNode);
function run(source: string, inputs: Record<string,Any> = {}) {
  return evaluateCode(source, setVariablesInScope(nodeInitialExecutionContext, inputs));
}

for (const [name, source] of [
  ["metadata and fresh arrays including empty prototype", `
    const f=Array.prototype.filter;
    let caught=false;
    try { new f(); } catch(e){caught=e instanceof TypeError;}
    const a=[], b=a.filter(x=>x);
    const proof=caught && f.name==="filter" && f.length===1 && f.prototype===undefined &&
      a.filter===f && Array.isArray(b) && b!==a && b.length===0 && b!==f.call(Array.prototype,x=>1);`],
  ["callback observes the saved value, receiver, thisArg, index and initial length", `
    const obj={}, a=[obj,1,,4], self={n:0};
    const found=a.filter(function(v,i,receiver){
      if(receiver!==a || this!==self || i===4) throw 1;
      this.n+=1;
      if(i===0){ a[0]=9; a[1]=7; a[2]=3; a.push(8); return {}; }
      if(i===2){a.length=3;return 0;}
      return "yes";
    },self);
    const proof=self.n===3 && found.length===2 && found[0]===obj && found[1]===7 && a.length===3;`],
  ["hole versus own undefined and inherited position", `
    const a=[,undefined,,3]; let trace="";
    const b=a.filter((v,i)=>{trace+=i;if(i===1)Object.prototype[2]=5;return true;});
    const proof=trace==="123" && b.length===3 && b.hasOwnProperty("0") && b[0]===undefined &&
      b[1]===5 && b[2]===3;`],
  ["generic receiver and length conversion effects", `
    let calls=0;
    const a={length:{valueOf(){calls+=1; a[1]=4; return 2.9;}},0:1,2:3};
    const found=Array.prototype.filter.call(a,(v,i,r)=>r===a && i===1);
    let caught=false;
    try{Array.prototype.filter.call(a,null);}catch(e){caught=e instanceof TypeError;}
    const proof=caught && calls===2 && found.length===1 && found[0]===4;`],
  ["invalid predicate takes precedence over species even on an empty receiver", `
    const a=[]; a.constructor=7;let ok=false;
    try{a.filter(null);}catch(e){ok=e instanceof TypeError;}
    const proof=ok;`],
  ["throw and prefix survive", `
    let n=0,ok=false;
    try{[1,2,3].filter(v=>{n+=v;if(v===2)throw 9;return true;});}catch(e){ok=e===9;}
    const proof=ok && n===3;`],
  ["ordinary truthiness including object and strict this", `
    const a=[NaN,0,"",null,undefined,{valueOf(){throw 1;}}];
    const b=a.filter(function(x){"use strict";if(this!==undefined)throw 2;return x;});
    const proof=b.length===1 && b[0]===a[5];`]
]) test("filter "+name,()=>{
  expect(execFileSync(process.env.PROPHET_NODE_BINARY || process.execPath,
    ["-e",source+";process.stdout.write(String(proof));"],{encoding:"utf8",timeout:10000})).toBe("true");
  const [done,after]=run(source);
  expect(done).toBe(Undefined);
  expect(after.value.scope.proof).toMatchObject({value:true});
});

test("symbolic compaction follows independent guards without assuming a length or leaking mutations",()=>{
  const [done,after]=run(`
    const a=[1,2,3]; let count=0;
    const b=a.filter((v,i)=>{count+=1;return i===0?p:i===1?q:true;});
    const proof=count===3 && b!==a && (p ? b[0]===1 && (q ? b.length===3 && b[1]===2 && b[2]===3 :
      b.length===2 && b[1]===3) : q ? b.length===2 && b[0]===2 && b[1]===3 : b.length===1 && b[0]===3);
    const uncertain=b.length===2;
  `,{p:ESBoolean(),q:ESBoolean()});
  expect(done).toBe(Undefined);
  expect(after.value.scope.proof).toMatchObject({value:true});
  expect(after.value.scope.uncertain).toMatchObject({value:undefined});
});

test("conditional presence and saved length keep callback effects correlated",()=>{
  const [done,after]=run(`
    const a=[1,,3]; if(flag)a[1]=2;
    let n=0;const b=a.filter((x,i)=>{n+=x;return i!==0;});
    const proof=flag ? n===6 && b.length===2 && b[0]===2 && b[1]===3 :
      n===4 && b.length===1 && b[0]===3;
  `,{flag:ESBoolean()});
  expect(done).toBe(Undefined);
  expect(after.value.scope.proof).toMatchObject({value:true});
});

test("conditional unsupported result retains the prefix and the normally completed sibling",()=>{
  const flag=ESBoolean();
  const [done]=run(`
    let n=0;const out=[1,2,3].filter(x=>{n+=1; if(x===2&&flag) Array.from([]);return x>1;});
    const proof=out.length===2 && out[0]===2 && out[1]===3;
  `,{flag});
  if(!isForkedCompletion(done)) throw Error("expected conditional stop");
  for(const [result,after] of [done.consequent,done.alternate]){
    const active=resolveBoolean(flag,after.value.knowledge);
    expect(active).toBeDefined();
    expect(isExecutionBoundary(result)).toBe(active);
    expect(after.value.scope.n).toMatchObject({value:active?2:3});
    if(!active) expect(after.value.scope.proof).toMatchObject({value:true});
  }
});

test("custom species stops before invoking the predicate",()=>{
  const [done,after]=run("const a=[1];a.constructor={};let n=0;a.filter(()=>{n+=1;return true;});");
  expect(done).toMatchObject({type:"ExecutionBoundary",kind:"unsupported"});
  expect(after.value.scope.n).toMatchObject({value:0});
});

test("unknown array lengths, unclassified values and primitive boxes stop",()=>{
  for(const source of ["a.filter(x=>true);","Array.prototype.filter.call('x',x=>true);",
    "[1].filter(unclassified);","[1].filter(()=>unclassified);","Array.prototype.filter.call({length:n},()=>true);"]){
    expect(run(source,{a:ESArray(),n:ESNumber(),unclassified:{}})[0])
      .toMatchObject({type:"ExecutionBoundary",kind:"unsupported"});
  }
});

test("large sparse generic receiver preserves the exact visited prefix at the position limit",()=>{
  const [done,after]=run("let n=0; Array.prototype.filter.call(a,v=>{n+=v;return true;});",
    {a:ESObject({length:ESNumber(4097),0:ESNumber(2),4095:ESNumber(7),4096:ESNumber(8)})});
  expect(done).toMatchObject({type:"ExecutionBoundary",kind:"budget"});
  expect(after.value.scope.n).toMatchObject({value:9});
});
