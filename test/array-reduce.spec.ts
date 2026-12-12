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

for(const [name,source] of [
  ["validates the callback before empty or singleton returns", `
    const f=[].reduce;
    let a=false,b=false,c=false,d=false;
    try{[].reduce(null,0);}catch(e){a=e instanceof TypeError;}
    try{[1].reduce();}catch(e){b=e instanceof TypeError;}
    try{new f();}catch(e){c=e instanceof TypeError;}
    try{f.call(null,()=>1,0);}catch(e){d=e instanceof TypeError;}
    const proof=a&&b&&c&&d&&f===Array.prototype.reduce&&f.name==="reduce"&&f.length===1&&f.prototype===undefined;`],
  ["distinguishes missing initial value, holes, and explicit undefined", `
    function fail(){ throw 42; }
    let empty=false,sparse=false,calls=0;
    try{[].reduce(fail);}catch(e){empty=e instanceof TypeError;}
    try{[,,].reduce(fail);}catch(e){sparse=e instanceof TypeError;}
    const one=[,undefined,,].reduce(fail);
    const supplied=[,2].reduce((acc,v,i)=>{calls+=1;return acc===undefined&&i===1&&v===2;},undefined);
    const proof=empty&&sparse&&one===undefined&&supplied&&calls===1&&[].reduce(fail,undefined)===undefined;`],
  ["uses inherited first accumulator and fresh values under saved length", `
    const a=[,,3,,5];Object.prototype[1]=7;let trace="";
    const result=a.reduce(function(acc,v,i,r) {
      "use strict";
      if(this!==undefined||r!==a)throw 42;
      trace+=i;if(i===2){a[3]=8;a[4]=9;a.push(99);}
      return acc+v;
    });
    const proof=trace==="234"&&result===27;`],
  ["preserves accumulator identity through holes and callback mutations", `
    const initial={}, keys=["foo",,"bar"];
    const result=keys.reduce((acc,key,i)=>{acc[key]=i;return acc;},initial);
    const proof=result===initial&&initial.foo===0&&initial.bar===2;`],
  ["allows undefined callback values to feed the next callback", `
    let calls=0;
    const answer=[1,2].reduce((acc,v)=>{calls+=1;if(v===2)return acc===undefined;},0);
    const proof=answer&&calls===2;`],
  ["shrinking an array removes later visits", `
    const a=[1,2,3];
    const proof=a.reduce((acc,v)=>{a.length=1;return acc+v;},10)===11;`],
  ["observes length conversion before callability and on generic objects", `
    let n=0,invalid=false;
    const o={length:{valueOf(){n+=1;o[1]=n;return 2.9;}},2:90};
    try{Array.prototype.reduce.call(o,0,42);}catch(e){invalid=e instanceof TypeError;}
    const result=Array.prototype.reduce.call(o,(acc,v,i,r)=>r===o&&i===1?acc+v:0,5);
    const proof=invalid&&result===7&&n===2;`],
  ["abrupt callbacks preserve effects and skip the remaining suffix", `
    let trace="";
    try{[1,2,3].reduce((acc,v)=>{trace+=v;if(v===2)throw "x";return acc;},0);}catch(e){trace+=e;}
    const proof=trace==="12x";`]
])test("reduce "+name,()=>{
  expect(execFileSync(process.env.PROPHET_NODE_BINARY||process.execPath,
    ["-e",source+";process.stdout.write(String(proof));"],{encoding:"utf8",timeout:10000})).toBe("true");
  const [done,ctx]=run(source);
  expect(done).toBe(Undefined);
  expect(ctx.value.scope.proof).toMatchObject({value:true});
});

test("a conditional first element determines both seed and callback count",()=>{
  const [done,ctx]=run(`
    const a=[,3,7];if(flag)a[0]=2;
    let trace="";
    const result=a.reduce((acc,v,i)=>{trace+=i;return acc+v;});
    const proof=flag ? result===12&&trace==="12" : result===10&&trace==="2";
    const uncertain=result===12;
  `,{flag:ESBoolean()});
  expect(done).toBe(Undefined);
  expect(ctx.value.scope.proof).toMatchObject({value:true});
  expect(ctx.value.scope.uncertain).toMatchObject({value:undefined});
});

test("a conditionally empty receiver keeps the no-seed error and the sole undefined value",()=>{
  const [done,ctx]=run(`
    const a=[,];if(flag)a[0]=undefined;let caught=false,answer=0;
    try{answer=a.reduce(()=>{throw 42;});}catch(e){caught=e instanceof TypeError;}
    const proof=flag ? !caught&&answer===undefined : caught&&answer===0;
  `,{flag:ESBoolean()});
  expect(done).toBe(Undefined);
  expect(ctx.value.scope.proof).toMatchObject({value:true});
});

test("a partial callback preserves the earlier writes and the completing branch",()=>{
  const flag=ESBoolean();
  const [done]=run(`
    let trace="";
    const answer=[1,2,3].reduce((acc,v)=>{trace+=v;if(v===2&&flag)Array.from([]);return acc+v;},0);
  `,{flag});
  if(!isForkedCompletion(done))throw Error("missing fork");
  for(const [value,ctx] of [done.consequent,done.alternate]){
    const stopped=resolveBoolean(flag,ctx.value.knowledge);
    expect(stopped).toBeDefined();
    expect(isExecutionBoundary(value)).toBe(stopped);
    expect(ctx.value.scope.trace).toMatchObject({value:stopped?"12":"123"});
    if(!stopped)expect(ctx.value.scope.answer).toMatchObject({value:6});
  }
});

test("repeated symbolic guards stay correlated across callback invocations",()=>{
  const [done,ctx]=run(`
    const result=[1,2,3].reduce((acc,v)=>flag?acc+v:acc-v,0);
    const proof=flag?result===6:result===-6;
    const uncertain=result===6;
  `,{flag:ESBoolean()});
  expect(done).toBe(Undefined);
  expect(ctx.value.scope.proof).toMatchObject({value:true});
  expect(ctx.value.scope.uncertain).toMatchObject({value:undefined});
});

test("unknown length, partial indexed lookup, boxing and unclassified callback stay explicit",()=>{
  const input=Object.assign(ESObject({"0":ESNumber(1),length:ESNumber(2)}),{unknownProperties:"partial"});
  for(const source of ['Array.prototype.reduce.call({length:n},null);','Array.prototype.reduce.call(input,()=>1);',
    'Array.prototype.reduce.call("abc",()=>1);','[].reduce(other,1);']){
    expect(run(source,{n:ESNumber(),input,other:{type:"unclassified"}})[0])
      .toMatchObject({type:"ExecutionBoundary",kind:"unsupported"});
  }
});

test("visited-position budget preserves completed callbacks on oversized inputs",()=>{
  const [done,ctx]=run("let n=0;Array.prototype.reduce.call({0:1,length:4097},()=>{n+=1;return n;},0);");
  expect(done).toMatchObject({type:"ExecutionBoundary",kind:"budget"});
  expect(ctx.value.scope.n).toMatchObject({value:1});
});

test("conditional writes can add a later callback returning false",()=>{
  const [done,ctx]=run(`
    const items=[1,,];let trace="";
    const value=items.reduce((acc,v,i)=>{
      trace+=i;
      if(i===0&&flag)items[1]=2;
      return i===0;
    },false);
    const proof=flag ? value===false&&trace==="01" : value===true&&trace==="0";
    const uncertain=value===false;
  `,{flag:ESBoolean()});
  expect(done).toBe(Undefined);
  expect(ctx.value.scope.proof).toMatchObject({value:true});
  expect(ctx.value.scope.uncertain).toMatchObject({value:undefined});
});

test("a very large declared length allows an early exception",()=>{
  const [done,ctx]=run(`
    let value=0;
    try{[].reduce.call({length:1e20,0:1},()=>{throw 9;},0);}catch(e){value=e;}
  `);
  expect(done).toBe(Undefined);
  expect(ctx.value.scope.value).toMatchObject({value:9});
});

test("independent throws preserve completed prefixes up to the unresolved position budget",()=>{
  const inputs:Record<string,Any>={};
  const names=Array.from({length:17},(_,i)=>"flag"+i);
  for(const name of names)inputs[name]=ESBoolean();
  let [result]=run(`
    let calls=0;
    [${names.join(",")}].reduce((acc,v)=>{calls+=1;if(v)throw calls;return acc;},0);
  `,inputs);
  for(let i=1;i<=17;i++){
    if(!isForkedCompletion(result))throw Error("missing fork "+i);
    expect(result.consequent[1].value.scope.calls).toMatchObject({value:i});
    result=result.alternate[0];
  }
  expect(result).toMatchObject({type:"ExecutionBoundary",kind:"budget"});
});
