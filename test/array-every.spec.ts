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
  ["empty or fully sparse inputs succeed without calling a valid predicate", `
    const f=Array.prototype.every;
    const fail=()=>{throw 42;};
    let invalid=false,ctor=false;
    try{[].every();}catch(e){invalid=e instanceof TypeError;}
    try{new f();}catch(e){ctor=e instanceof TypeError;}
    const proof=invalid && ctor && f.name==="every" && f.length===1 && f===[].every &&
      f!==[].some && Array.prototype.every(fail)===true && [,,,].every(fail)===true;`],
  ["stops at the first falsy result after a truthy object without conversion", `
    const a=[1,2,3],receiver={count:0};
    const result=a.every(function(v,i,r){
      if(r!==a || v!==i+1 || this!==receiver || i===2)throw 42;
      this.count+=1;
      return i===0?{valueOf(){throw 42;}}:"";
    },receiver);
    const proof=result===false && receiver.count===2;`],
  ["rechecks presence and values while preserving the original length", `
    let trace="";
    const a=[1,,,undefined,3];
    const result=a.every((v,i)=>{
      trace+=i;
      if(i===0){Object.prototype[2]=9;a.push(42);a[4]=4;}
      if(i===2)return v===9;
      if(i===3)return v===undefined;
      return v===1 || v===4;
    });
    const proof=result===true && trace==="0234";`],
  ["length conversion precedes callability and checks current generic data", `
    let n=0,invalid=false;
    const obj={length:{valueOf(){n+=1;obj[1]=n;return 2.8;}},2:42};
    try{Array.prototype.every.call(obj,null);}catch(e){invalid=e instanceof TypeError;}
    const proof=invalid && Array.prototype.every.call(obj,(v,i,a)=>v===2 && i===1 && a===obj) && n===2;`],
  ["stops on the first position of a large array-like", `
    const proof=Array.prototype.every.call({0:0,length:Infinity},v=>v)===false;`],
  ["abrupt callback completion retains its own writes and skips the suffix", `
    let trace="";
    try{[1,2,3].every(v=>{trace+=v;if(v===2)throw "x";return 1;});}catch(e){trace+=e;}
    const proof=trace==="12x";`]
]) test("every " + name, () => {
  expect(execFileSync(process.env.PROPHET_NODE_BINARY || process.execPath,
    ["-e",source+";process.stdout.write(String(proof));"],{encoding:"utf8",timeout:10000})).toBe("true");
  const [done,ctx]=run(source);
  expect(done).toBe(Undefined);
  expect(ctx.value.scope.proof).toMatchObject({value:true});
});

test("a symbolic result selects exactly the prefix of callback effects", () => {
  const [done,ctx]=run(`
    let trace="";
    const all=[0,1,2].every(i=>{trace+=i;return i===0?a:i===1?b:true;});
    const proof=!a ? !all && trace==="0" : b ? all && trace==="012" : !all && trace==="01";
  `, {a:ESBoolean(),b:ESBoolean()});
  expect(done).toBe(Undefined);
  expect(ctx.value.scope.all).toMatchObject({value:undefined});
  expect(ctx.value.scope.proof).toMatchObject({value:true});
});

test("a hole is neutral but an own undefined can falsify every", () => {
  const [done,ctx]=run(`
    const a=[,];if(present)a[0]=undefined;
    const result=a.every(v=>v!==undefined);
    const proof=present ? !result : result;
  `,{present:ESBoolean()});
  expect(done).toBe(Undefined);
  expect(ctx.value.scope.proof).toMatchObject({value:true});
});

test("conditional errors distinguish callback validation from a later guest throw", () => {
  const [done,ctx]=run(`
    let trace="";
    try{
      [1,2].every(valid ? v=>{trace+=v;if(v===2)throw 42;return proceed;} : null);
    } catch(e){trace+=e===42?"guest":"invalid";}
    const proof=valid ? (proceed ? trace==="12guest" : trace==="1") : trace==="invalid";
  `,{valid:ESBoolean(),proceed:ESBoolean()});
  expect(done).toBe(Undefined);
  expect(ctx.value.scope.proof).toMatchObject({value:true});
});

test("a reached unknown index stops only the continuing path", () => {
  const flag=ESBoolean();
  const input=Object.assign(ESObject({"0":ESNumber(1),length:ESNumber(2)}),{unknownProperties:"partial"});
  const [done]=run("const all=Array.prototype.every.call(input,()=>flag);",{flag,input});
  if(!isForkedCompletion(done))throw Error("missing fork");
  for(const [value,ctx] of [done.consequent,done.alternate]){
    const proceed=resolveBoolean(flag,ctx.value.knowledge);
    expect(proceed).toBeDefined();
    if(proceed)expect(isExecutionBoundary(value)).toBe(true);
    else {
      expect(value).toBe(Undefined);
      expect(ctx.value.scope.all).toMatchObject({value:false});
    }
  }
});

test("the position budget preserves earlier writes and never assumes universal success", () => {
  const [done,ctx]=run("let n=0;Array.prototype.every.call({0:1,length:4097},v=>{n+=1;return true;});");
  expect(done).toMatchObject({type:"ExecutionBoundary",kind:"budget"});
  expect(ctx.value.scope.n).toMatchObject({value:1});
});

test("boxing, unknown lengths and unclassified callback returns stay unsupported", () => {
  const inputs={n:ESNumber(),other:{type:"unclassified"}};
  for(const source of ["Array.prototype.every.call('x',()=>true);","Array.prototype.every.call({length:n},null);",
    "[1].every(()=>other);"]) {
    expect(run(source,inputs)[0]).toMatchObject({type:"ExecutionBoundary",kind:"unsupported"});
  }
});
