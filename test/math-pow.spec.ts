import { execFileSync } from "child_process";
import { createHash } from "crypto";
import { readFileSync } from "fs";
import { resolve } from "path";
import { evaluateCode, isForkedCompletion, nodeInitialExecutionContext } from "../src";
import { ESBoolean } from "../src/boolean/ESBoolean";
import { setVariablesInScope } from "../src/execution-context/ExecutionContext";
import { ESObject } from "../src/Object";
import { toPrimitiveSymbol } from "../src/Object/wellKnownSymbols";
import { ESString } from "../src/string/String";
import { executionBoundaries } from "../src/execution-context/Completion";
import { isFiniteNumber, notNaN, selectValue } from "../src/symbolic";
import { Any, ESNumber, TESNumber, Undefined } from "../src/types";
import { assertPinnedNode, compareModule, compareModuleGraph } from "./commonjs/oracle";

beforeAll(assertPinnedNode);
function run(source:string, inputs:Record<string,Any>={}) {
  return evaluateCode(source,setVariablesInScope(nodeInitialExecutionContext,inputs));
}

test("Math.pow agrees with pinned Node across signed zero, infinity, fractional powers and coercions",()=>{
  const bases=["-Infinity","-2","-1","-0.5","-5e-324","-0","0","5e-324","0.5","1","2",
    "1.7976931348623157e308","Infinity","NaN","null","undefined","true","false","'0xff'","'bad'"];
  const powers=["-Infinity","-2147483648","-1075","-3","-2","-1","-0.5","-0","0","0.5","1","2","3",
    "1024","Infinity","NaN","null","undefined","true","false","' 3 '"];
  const calls=["Math.pow()","Math.pow(2)","Math.pow(1024,4)","Math.pow(1024,5)"];
  for(const base of bases)for(const exponent of powers)calls.push("Math.pow("+base+","+exponent+")");
  const expected=JSON.parse(execFileSync(process.env.PROPHET_NODE_BINARY || process.execPath,
    ["--no-global-search-paths","-e","process.stdout.write(JSON.stringify(["+calls.join(",")+"].map(n=>Object.is(n,-0)?'-0':String(n))));"],
    {encoding:"utf8",timeout:10000}));
  const observed=calls.map(call=>{
    const [done,ctx]=run("const result="+call+";");
    expect(done).toBe(Undefined);
    const n=(ctx.value.scope.result as TESNumber).value;
    return Object.is(n,-0)?"-0":String(n);
  });
  expect(observed).toEqual(expected);
});

for(const [title,source] of [
  ["method identity, metadata, invalid construction and overrides",`
    const f=Math.pow;
    let caught=false;
    try{new f(2,3);}catch(e){caught=e instanceof TypeError;}
    const original=f===Math.pow;
    Math.pow=()=>7;
    module.exports=caught && original && f.name==="pow" && f.length===2 && f.prototype===undefined &&
      f.call({valueOf(){throw 1;}},2,3)===8 && f.apply(null,[2,4])===16 && Math.pow(2,4)===7;
  `],
  ["argument evaluation before ordered conversion, ignored extras and mutation",`
    let trace="";
    const right={n:1,valueOf(){trace+="r";return this.n;}};
    const left={valueOf(){trace+="l";right.n=3;return this;},toString(){trace+="s";return "2";}};
    const value=Math.pow((trace+="a",left),(trace+="b",right),(trace+="c",{valueOf(){throw 5;}}));
    module.exports=value===8 && trace==="abclsr";
  `],
  ["abrupt base conversion skips the exponent, NaN still converts it",`
    let trace="";
    const exponent={valueOf(){trace+="e";throw 7;}};
    try{Math.pow({valueOf(){throw 4;}},exponent);}catch(e){trace+=e;}
    try{Math.pow(NaN,exponent);}catch(e){trace+=e;}
    try{Math.pow({valueOf(){return this;},toString(){return this;}},0);}catch(e){if(e instanceof TypeError)trace+="t";}
    module.exports=trace==="4e7t";
  `]
]) test("Math.pow "+title,()=>expect(compareModule(source).loaded).toMatchObject({value:true}));

test("finite choices preserve correlated values, signed zeros and guest throws",()=>{
  const source=`
    const signed=Math.pow(flag?-0:0,flag?3:2);
    const power=Math.pow(flag?-2:4,flag?3:0.5);
    let caught=false,trace="";
    try{Math.pow({valueOf(){if(flag)throw 3;return 5;}},{valueOf(){trace+="e";return 2;}});}
    catch(e){caught=e===3;}
    const proof=flag ? 1/signed===-Infinity && power===-8 && caught && trace===""
      : 1/signed===Infinity && power===2 && !caught && trace==="e";
    const uncertain=power===2;
  `;
  for(const flag of [true,false])expect(compareModule("const flag="+flag+";"+source+"module.exports=proof;").loaded)
    .toMatchObject({value:true});
  const [done,after]=run(source,{flag:ESBoolean()});
  expect(done).toBe(Undefined);
  expect(after.value.scope.proof).toMatchObject({value:true});
  expect(after.value.scope.uncertain).toMatchObject({value:undefined});
});

test("open powers keep operand identity and uncertainty about NaN, overflow and sign",()=>{
  const x=ESNumber(),y=ESNumber();
  const [done,after]=run(`
    const a=Math.pow(x,y), b=Math.pow(1,y), c=Math.pow(-1,y), d=Math.pow(NaN,y);
    const same=a===a, ordered=a>=0, finite=a<Infinity, one=b===1, negative=c===-1, unknown=d!==d;
    const identity=Math.pow(x,1), unit=Math.pow(x,-0), invalid=Math.pow(x,NaN);
    const text=Math.pow(s,2);
  `,{x,y,s:ESString()});
  expect(done).toBe(Undefined);
  const scope=after.value.scope;
  const a=scope.a as TESNumber;
  expect(a.expression).toMatchObject({kind:"binary",operator:"Math.pow",left:x,right:y});
  expect(isFiniteNumber(a)).toBe(false);
  expect(notNaN(a)).toBe(false);
  for(const name of ["same","ordered","finite","one","negative","unknown"])expect(scope[name]).toMatchObject({value:undefined});
  expect(scope.identity).toBe(x);
  expect(scope.unit).toMatchObject({value:1});
  expect((scope.invalid as TESNumber).value).toBeNaN();
  expect((scope.text as TESNumber).expression).toMatchObject({operator:"Math.pow",left:{expression:{operator:"ToNumber"}}});
});

for(const opaque of [{},Object.assign(ESObject(),{wellKnownSymbols:new Map([[toPrimitiveSymbol,ESNumber(1)]])})]) {
  test("unsupported exponent conversion retains prior effects and the supported sibling",()=>{
    const [done]=run(`
      let trace="",answer;
      try{answer=Math.pow({valueOf(){trace+="b";return 2;}},flag?opaque:3);}
      catch(e){trace+="caught";}
    `,{flag:ESBoolean(),opaque});
    if(!isForkedCompletion(done))throw Error("Expected a conversion boundary");
    expect(done.consequent[0]).toMatchObject({type:"ExecutionBoundary",kind:"unsupported"});
    expect(done.consequent[1].value.scope.trace).toMatchObject({value:"b"});
    expect(done.alternate[1].value.scope.answer).toMatchObject({value:8});
  });
}

test("recursive conversions stop within a budget without poisoning subsequent calls",()=>{
  const [stop]=run("const x={valueOf(){return Math.pow(x,1);}};Math.pow(x,0);");
  expect(stop).toMatchObject({type:"ExecutionBoundary",kind:"budget"});
  expect(run("const x=Math.pow({valueOf(){return Math.pow(2,3);}},2);")[1].value.scope.x).toMatchObject({value:64});
});

test("unchanged bytes 3.1.2 initializes its TB and PB constants and exports its API",()=>{
  const files:Record<string,string>={"entry.cjs":`
    const bytes=require("bytes");
    module.exports=bytes===require("bytes") && typeof bytes==="function" &&
      typeof bytes.parse==="function" && typeof bytes.format==="function";
  `};
  for(const [file,sha] of [
    ["node_modules/bytes/package.json","99b21c09ce812dc76a06cd87c4753247cb9615c6a8501c5a5a9d9caa22ea2d12"],
    ["node_modules/bytes/index.js","893fcbbbe962dc00e40dc2e4b20e76e92d874dd257345003c6575d940e91a37f"]
  ]) {
    const content=readFileSync(resolve(file));
    expect(createHash("sha256").update(content).digest("hex")).toBe(sha);
    files[file]=content.toString("utf8");
  }
  expect(compareModuleGraph(files).loaded).toMatchObject({value:true});
});

test("Math constants used by power computations match Node and cannot silently change",()=>{
  expect(compareModule(`
    module.exports=Math.PI===3.141592653589793 && Math.E===2.718281828459045 &&
      Math.pow(-Infinity,Math.PI)===Infinity && Math.pow(-0,-Math.E)===Infinity;
  `).loaded).toMatchObject({value:true});
  for(const name of ["PI","E"]) {
    const [done]=run("if(flag)Math."+name+"=0;const proof=Math."+name+">2;",{flag:ESBoolean()});
    if(!isForkedCompletion(done))throw Error("Expected guarded write to an immutable constant");
    expect(done.consequent[0]).toMatchObject({type:"ExecutionBoundary",kind:"unsupported"});
    expect(done.alternate[1].value.scope.proof).toMatchObject({value:true});
  }
});

test("independent choices retain a completed sibling at the pair budget",()=>{
  function choice(low:number, count:number):Any {
    return count===1 ? ESNumber(low) :
      selectValue(ESBoolean(),choice(low,count/2),choice(low+count/2,count/2));
  }
  const [exact]=run("Math.pow(x,y);",{x:choice(2,4),y:choice(1,4)});
  expect(exact).toBe(Undefined);
  const [done]=run("const n=Math.pow(x,y);",{x:choice(2,8),y:choice(1,4)});
  if(!isForkedCompletion(done))throw Error("Expected partial result");
  expect(done.consequent[0]).toBe(Undefined);
  const stops=executionBoundaries(done.alternate[0]);
  expect(stops.length).toBeGreaterThan(0);
  expect(stops.every(s=>s.kind==="budget" && s.message.includes("16 operand pairs"))).toBe(true);
});

test("unsupported exotic conversion precedes even a zero exponent and cannot be caught",()=>{
  const [done,ctx]=run(`
    let trace="";
    try{Math.pow([],(trace+="evaluated",0));}catch(e){trace+="caught";}
  `);
  expect(done).toMatchObject({type:"ExecutionBoundary",kind:"unsupported"});
  expect(ctx.value.scope.trace).toMatchObject({value:"evaluated"});
});
