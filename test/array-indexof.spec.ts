import { execFileSync } from "child_process";
import { evaluateCode, isExecutionBoundary, isForkedCompletion, nodeInitialExecutionContext } from "../src";
import { Array as ESArray } from "../src/array/Array";
import { ESBoolean } from "../src/boolean/ESBoolean";
import { setVariablesInScope } from "../src/execution-context/ExecutionContext";
import { ESObject } from "../src/Object";
import { ESString } from "../src/string/String";
import { resolveBoolean } from "../src/symbolic";
import { Any, ESNumber, Undefined } from "../src/types";
import { assertPinnedNode } from "./commonjs/oracle";

beforeAll(assertPinnedNode);
function run(source: string, inputs: Record<string, Any> = {}) {
  return evaluateCode(source, setVariablesInScope(nodeInitialExecutionContext, inputs));
}

for (const [name, source] of [
  ["identity, metadata and nullish receiver", `
    const f = Array.prototype.indexOf;
    let a=false, b=false, c=false;
    try{f.call(null,0);}catch(e){a=e instanceof TypeError;}
    try{f.call(undefined,0);}catch(e){b=e instanceof TypeError;}
    try{new f();}catch(e){c=e instanceof TypeError;}
    const proof = a && b && c && [].indexOf===f && f.name==="indexOf" && f.length===1 &&
      f.prototype===undefined && ![].hasOwnProperty('indexOf') && Array.prototype.indexOf()===-1;`],
  ["strict equality never coerces, NaN never matches and signed zero matches", `
    const obj={valueOf(){throw 1;},toString(){throw 2;}}, a=[0/0,-0,"3",obj,3,obj,null];
    const proof = a.indexOf(0/0)===-1 && a.indexOf(0)===1 && a.indexOf(3)===4 &&
      a.indexOf(obj)===3 && a.indexOf({})===-1 && a.indexOf(false)===-1 && a.indexOf(null)===6;`],
  ["positions and UTF-16 string receiver", `
    const a=["a","b","a"], f=a.indexOf;
    const proof = a.indexOf("a",-1.8)===2 && a.indexOf("a",-99)===0 &&
      a.indexOf("a","1.5")===2 && a.indexOf("b",-1/0)===1 && a.indexOf("a",1/0)===-1 &&
      a.indexOf("a",0/0)===0 && a.indexOf("a",true)===2 && a.indexOf("a",null)===0 &&
      f.call("😀a","a")===2 && f.call("😀a","😀")===-1;`],
  ["captured length and mutable elements after conversion", `
    const a=[0,1,2], b=[0,1], c=[0,1];
    const x=a.indexOf(2,{valueOf(){a.length=1;return 0;}});
    const y=b.indexOf(2,{valueOf(){b.push(2);return 0;}});
    const z=c.indexOf(2,{valueOf(){c[1]=2;return {}},toString(){return "1";}});
    const proof = x===-1 && y===-1 && z===1 && a.length===1 && b.length===3 && c[1]===2;`],
  ["ordinary array-like length, early exit, missing entries and high index", `
    let trace="";
    const f=[].indexOf, o={0:"x",length:{valueOf(){trace+="L";return "2.9";}}};
    const pos={valueOf(){trace+="P";o[1]="y";return -1;}};
    const found=f.call(o,"y",pos), empty=f.call({length:-1},"x",pos);
    const proof = found===1 && empty===-1 && trace==="LP" &&
      f.call({length:4294967297,4294967296:"x"},"x",-1)===4294967296 &&
      f.call({length:1},undefined)===-1 && [,undefined].indexOf()===1;`],
  ["argument evaluation and abrupt conversion", `
    let trace="", caught="";
    function extra(){trace+="A";}
    const pos={valueOf(){trace+="P";throw "boom";}};
    try{[1].indexOf(1,pos,extra());}catch(e){caught=e;}
    const proof = trace==="AP" && caught==="boom" && [].indexOf(1,pos)===-1;`]
]) test("pinned Array.indexOf " + name, () => {
  expect(execFileSync(process.env.PROPHET_NODE_BINARY || process.execPath,
    ["--no-global-search-paths","-e",source+"process.stdout.write(JSON.stringify(proof));"],
    {encoding:"utf8",timeout:10000,env:{...process.env,NODE_OPTIONS:"",NODE_PATH:""}})).toBe("true");
  const [done, context] = run(source);
  expect(done).toBe(Undefined);
  expect(context.value.scope.proof).toMatchObject({value:true});
});

test("first possible occurrence excludes later matches and correlates flag ordering", () => {
  const [done, context] = run(`
    const argv=[flag?"--color":"--",flag?"--":"--color","--color"];
    const i=argv.indexOf("--color"), j=argv.indexOf("--");
    const proof=(flag ? i===0 && j===1 : i===1 && j===0) && argv.indexOf("--color",flag?1:0)===(flag?2:1);
    const unknown=i<j;
  `,{flag:ESBoolean()});
  expect(done).toBe(Undefined);
  expect(context.value.scope.proof).toMatchObject({value:true});
  expect(context.value.scope.unknown).toMatchObject({value:undefined});
});

test("an open string has unknown membership but cannot skip the first matching alias", () => {
  const [done, context] = run(`
    const i=[text,text,"known"].indexOf("known");
    const proof=[text].indexOf(text)===0 && i!==1 && (text==="known" ? i===0 : i===2);
    const unknown=i===0;
  `,{text:ESString()});
  expect(done).toBe(Undefined);
  expect(context.value.scope.proof).toMatchObject({value:true});
  expect(context.value.scope.unknown).toMatchObject({value:undefined});
});

test("inherited indexed values fill holes only, including a conditional own undefined", () => {
  const input = ESArray<Any>(new Array(2), "elements", ESObject({"0":ESString("found")}));
  const [done, context] = run(`
    if(flag) input[0]=undefined;
    const i=Array.prototype.indexOf.call(input,"found");
    const j=Array.prototype.indexOf.call(input);
    const proof=flag?i===-1&&j===0:i===0&&j===-1;
  `,{flag:ESBoolean(),input});
  expect(done).toBe(Undefined);
  expect(context.value.scope.proof).toMatchObject({value:true});
});

test("an early match avoids an unknown prototype while a live hole stops", () => {
  const flag = ESBoolean();
  const input = ESArray<Any>([ESNumber(1)], "elements", Object.assign(ESObject({}),{unknownProperties:"partial"}));
  const [done] = run(`
    input.length=2;
    const i=Array.prototype.indexOf.call(input,flag?1:2);
  `,{flag,input});
  if (!isForkedCompletion(done)) throw Error("missing partial fork");
  for (const [result, context] of [done.consequent, done.alternate]) {
    const match = resolveBoolean(flag,context.value.knowledge);
    expect(match).toBeDefined();
    if (match) {
      expect(result).toBe(Undefined);
      expect(context.value.scope.i).toMatchObject({value:0});
    } else expect(result).toMatchObject({type:"ExecutionBoundary",kind:"unsupported"});
  }
});

test("a symbolic conversion boundary keeps earlier effects and an ordinary sibling", () => {
  const [done] = run(`
    let trace="";
    const p={valueOf(){trace+="p";return flag?open:0;}};
    try{[2].indexOf(2,p);trace+="ok";}catch(e){trace+="caught";}
  `,{flag:ESBoolean(), open:ESNumber()});
  if (!isForkedCompletion(done)) throw Error("missing partial fork");
  for (const [result, context] of [done.consequent, done.alternate]) {
    if (!isExecutionBoundary(result)) expect(result).toBe(Undefined);
    expect(context.value.scope.trace).toMatchObject({value:isExecutionBoundary(result)?"p":"pok"});
  }
  expect(done.state).toBe("partial");
});

test("bounded scan admits early hits and a short suffix of huge lengths", () => {
  const [done,context] = run(`
    const o={length:1/0,0:"x"}, f=[].indexOf;
    const proof=f.call(o,"x")===0 && f.call(o,"x",-1)===-1;
    f.call(o,"y");
  `);
  expect(context.value.scope.proof).toMatchObject({value:true});
  expect(done).toMatchObject({type:"ExecutionBoundary",kind:"budget"});
});

test("the position budget charges visits through the exact last admitted miss", () => {
  const [done,context] = run(`
    const a={length:4097,4096:"hit"}, f=Array.prototype.indexOf;
    const proof=f.call(a,"hit",1)===4096 && f.call(a,"other",1)===-1;
    f.call(a,"hit");
  `);
  expect(context.value.scope.proof).toMatchObject({value:true});
  expect(done).toMatchObject({type:"ExecutionBoundary",kind:"budget"});
});

test("ordered unknown comparisons retain the admitted prefix when the branch limit is reached", () => {
  const input=ESArray(Array.from({length:17},()=>ESString()));
  const [done] = run('const position=input.indexOf("x");',{input});
  let result=done, hits=0;
  while (isForkedCompletion(result)) {
    expect(result.consequent[0]).toBe(Undefined);
    expect(result.consequent[1].value.scope.position).toMatchObject({value:hits++});
    result=result.alternate[0];
  }
  expect(hits).toBe(16);
  expect(result).toMatchObject({type:"ExecutionBoundary",kind:"budget"});
});

test("a conditional shrink in fromIndex preserves length capture and indexed presence", () => {
  const [done,context] = run(`
    const a=[0,1,2];
    const result=a.indexOf(2,{valueOf(){if(flag) a.length=1;else a.push(2); return 0;}});
    const proof=flag?result===-1&&a.length===1:result===2&&a.length===4;
  `,{flag:ESBoolean()});
  expect(done).toBe(Undefined);
  expect(context.value.scope.proof).toMatchObject({value:true});
});

test("cyclic inherited lookup stops only after a reached own miss", () => {
  const input = ESObject({length:ESNumber(2),"0":ESString("hit")});
  input.prototype=input;
  const [done,context]=run(`
    const f=[].indexOf;
    const proof=f.call(input,"hit")===0;
    f.call(input,"miss");
  `,{input});
  expect(context.value.scope.proof).toMatchObject({value:true});
  expect(done).toMatchObject({type:"ExecutionBoundary",kind:"unsupported"});
});
