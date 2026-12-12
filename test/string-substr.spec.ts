import { execFileSync } from "child_process";
import { evaluateCode, isForkedCompletion, nodeInitialExecutionContext } from "../src";
import { ESBoolean } from "../src/boolean/ESBoolean";
import { setVariablesInScope } from "../src/execution-context/ExecutionContext";
import { ESObject } from "../src/Object";
import { toPrimitiveSymbol } from "../src/Object/wellKnownSymbols";
import { ESString } from "../src/string/String";
import { Any, ESNumber, Undefined } from "../src/types";
import { assertPinnedNode } from "./commonjs/oracle";

beforeAll(assertPinnedNode);
function run(source: string, inputs: Record<string, Any> = {}) {
  return evaluateCode(source, setVariablesInScope(nodeInitialExecutionContext, inputs));
}
function scope(source: string, inputs: Record<string, Any> = {}) {
  const [done, state] = run(source, inputs);
  expect(done).toBe(Undefined);
  return state.value.scope;
}

for (const [name, source] of [
  ["default length and negative starts", `
    const proof="-app:private".substr(1)==="app:private"&&"xyz".substr()==="xyz"&&
      "abc".substr(-2,undefined)==="bc"&&"abc".substr(-10,2)==="ab"&&
      "abc".substr(-2.9,1.8)==="b"&&"abc".substr(2,1)==="c";`],
  ["length is a count with no endpoint swapping", `
    const proof="abcdef".substr(3,2)==="de"&&"abc".substr(1,-2)===""&&
      "abc".substr(-1,-Infinity)===""&&"abc".substr(Infinity,Infinity)===""&&
      "abc".substr(-Infinity,Infinity)==="abc"&&"abc".substr(1,NaN)==="";`],
  ["primitive coercion and UTF-16 units", String.raw`
    const proof="abc".substr(true,"2.8")==="bc"&&"abc".substr(null,false)===""&&
      "abc".substr("bad",true)==="a"&&"abc".substr(-0.3,99)==="abc"&&
      "a\ud83d\ude00b".substr(1,1)==="\ud83d"&&"a\ud83d\ude00b".substr(-2,1)==="\ude00";`],
  ["length conversion sees start writes and undefined result is zero", `
    let trace="";
    const n={valueOf(){throw 5;}};
    const i={valueOf(){trace+="i";n.valueOf=function(){trace+="l";return undefined;};return this;},
      toString(){trace+="s";return "1";}};
    const result="abc".substr(i,n,{valueOf(){throw 6;}});
    const proof=result===""&&trace==="isl";`],
  ["throws propagate in order even when no characters remain", `
    let trace="";
    const n={valueOf(){trace+="n";throw "x";}};
    try{"".substr({valueOf(){throw "a";}},n);}catch(e){trace+=e;}
    try{"abc".substr(99,n);}catch(e){trace+=e;}
    try{"abc".substr(1,{valueOf(){return this;},toString(){return this;}});}catch(e){if(e instanceof TypeError)trace+="t";}
    const proof=trace==="anxt";`]
]) test("substr "+name, () => {
  const native=execFileSync(process.env.PROPHET_NODE_BINARY || process.execPath,
    ["--no-global-search-paths","-e",source+";process.stdout.write(String(proof));"],{encoding:"utf8",timeout:10000});
  expect(native).toBe("true");
  expect(scope(source).proof).toMatchObject({value:true});
});

test("substr correlates receiver, start and optional length",()=>{
  const result=scope(`
    const text=flag?"abcd":"wxyz";
    const answer=text.substr({valueOf(){return flag?-2:1;}},flag?undefined:1);
    const proof=flag?answer==="cd":answer==="x";
    const uncertain=answer==="x";`,{flag:ESBoolean()});
  expect(result.proof).toMatchObject({value:true});
  expect(result.uncertain).toMatchObject({value:undefined});
});

test("substr preserves length effects on open branches and completed siblings",()=>{
  const [done]=run(`let trace="";
    const result="xyz".substr(flag?start:1,{valueOf(){trace+="n";return 1;}});`,
    {flag:ESBoolean(),start:ESNumber()});
  if(!isForkedCompletion(done))throw Error("expected a partial result");
  expect(done.consequent[0]).toMatchObject({type:"ExecutionBoundary",kind:"unsupported"});
  expect(done.alternate[1].value.scope.result).toMatchObject({value:"y"});
  for(const [,ctx] of [done.consequent,done.alternate])expect(ctx.value.scope.trace).toMatchObject({value:"n"});
});

test("substr propagates length throws even on a symbolic input and open start",()=>{
  const result=scope(`let caught=0;
    try{input.substr(start,{valueOf(){throw 7;}});}catch(e){caught=e;}`,
    {input:ESString(),start:ESNumber()});
  expect(result.caught).toMatchObject({value:7});
});

test("segmented substr preserves known edges and crosses concrete segment boundaries",()=>{
  const joined=ESString([ESString("ab"),ESString("cd"),ESString("ef")]);
  const open=ESString([ESString("ab"),ESString(),ESString("ef")]);
  const result=scope(`const proof=joined.substr(1,4)==="bcde"&&joined.substr(-2)==="ef"&&
    open.substr(0,2)==="ab"&&open.substr(-2)==="ef"&&open.substr(-1,2)==="f";`,{joined,open});
  expect(result.proof).toMatchObject({value:true});
  for(const code of ["open.substr(1,2);","open.substr(-3);","open.substr(0);"]){
    expect(run(code,{open})[0]).toMatchObject({type:"ExecutionBoundary",kind:"unsupported"});
  }
});

test("unclassified numeric conversion, custom hooks and unknown text stay explicit",()=>{
  const hook=Object.assign(ESObject(),{wellKnownSymbols:new Map([[toPrimitiveSymbol,ESNumber(0)]])});
  for(const arg of [hook,ESString(),ESNumber(),{type:"other"}]){
    for(const expr of ['"abc".substr(arg);','"abc".substr(0,arg);']){
      expect(run(expr,{arg})[0]).toMatchObject({type:"ExecutionBoundary",kind:"unsupported"});
    }
  }
  expect(run('text.substr(1);',{text:ESString()})[0]).toMatchObject({type:"ExecutionBoundary",kind:"unsupported"});
});

test("substr checks aggregate receiver budgets after both conversions",()=>{
  const source='let n=0;const result=text.substr({valueOf(){n+=1;return 2;}},{valueOf(){n+=1;return 1;}});';
  expect(scope(source,{text:ESString("a".repeat(65536))}).result).toMatchObject({value:"a"});
  for(const text of [ESString("a".repeat(65537)),ESString([ESString("a".repeat(65536)),ESString("x")])]){
    const [done,ctx]=run(source,{text});
    expect(done).toMatchObject({type:"ExecutionBoundary",kind:"budget"});
    expect(ctx.value.scope.n).toMatchObject({value:2});
  }
});

test("substr endpoint matrix agrees with Node on empty, ASCII and surrogate-containing strings",()=>{
  const positions=["-Infinity","-7","-2.8","-0.5","0","1","2.9","7","Infinity","NaN","undefined"];
  const expressions:string[]=[];
  for(const text of ["","abc","x😀y","\ud800a\udfff"])for(const start of positions)for(const length of positions){
    expressions.push(JSON.stringify(text)+".substr("+start+","+length+")");
  }
  const expected=JSON.parse(execFileSync(process.env.PROPHET_NODE_BINARY || process.execPath,
    ["--no-global-search-paths","-e","process.stdout.write(JSON.stringify(["+expressions.join(",")+"]));"],
    {encoding:"utf8",timeout:10000}));
  const actual=expressions.map(expression=>(scope("const output="+expression+";").output as {value:string}).value);
  expect(actual).toEqual(expected);
});

test("nested or oversized segment lists do not imply a concrete prefix",()=>{
  const nested=ESString([ESString([ESString("nested")])]);
  expect(run('input.substr(0,1);',{input:nested})[0]).toMatchObject({type:"ExecutionBoundary",kind:"unsupported"});
  const many=ESString(Array(4097).fill(ESString("")));
  expect(run('input.substr(0,1);',{input:many})[0]).toMatchObject({type:"ExecutionBoundary",kind:"budget"});
});
