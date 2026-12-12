import { execFileSync } from "child_process";
import { createHash } from "crypto";
import { evaluateCode, isForkedCompletion, nodeInitialExecutionContext } from "../src";
import { ESBoolean } from "../src/boolean/ESBoolean";
import { setVariablesInScope } from "../src/execution-context/ExecutionContext";
import { ESObject } from "../src/Object";
import { toPrimitiveSymbol } from "../src/Object/wellKnownSymbols";
import { ESString, TESString } from "../src/string/String";
import { Any, ESNumber, Undefined } from "../src/types";
import { assertPinnedNode, compareModule } from "./commonjs/oracle";

beforeAll(assertPinnedNode);
function run(source: string, inputs: Record<string, Any> = {}) {
  return evaluateCode(source, setVariablesInScope(nodeInitialExecutionContext, inputs));
}
function scope(source: string, inputs: Record<string, Any> = {}) {
  const [done, ctx] = run(source, inputs);
  expect(done).toBe(Undefined);
  return ctx.value.scope;
}
function upper(input: string) {
  return (scope("const result=input.toUpperCase();", {input:ESString(input)}).result as TESString).value as string;
}

for(const [name,source] of [
  ["default Unicode casing with expansions and supplementary characters",String.raw`
    module.exports="straße ﬃ ςσ iı İ 𐐨".toUpperCase()==="STRASSE FFI ΣΣ II İ 𐐀"&&
      "\ud800a\udfff".toUpperCase()==="\ud800A\udfff"&&"e\u0301".toUpperCase()==="E\u0301";`],
  ["generic primitive receivers and nullish errors",`
    const f=String.prototype.toUpperCase;
    let n=0;
    try{f.call(null);}catch(e){if(e instanceof TypeError)n++;}
    try{f.call(undefined);}catch(e){if(e instanceof TypeError)n++;}
    module.exports=n===2&&f.call(false)==="FALSE"&&f.call(1e21)==="1E+21"&&f.call(NaN)==="NAN"&&
      f.call(String.prototype)===""&&f.call({})==="[OBJECT OBJECT]";`],
  ["arguments before receiver, string-hint conversion and late method replacement",`
    const f=String.prototype.toUpperCase;
    let trace="";
    function ignored(){trace+="a";return {toString(){throw "wrong";}};}
    const r={toString(){trace+="s";this.valueOf=function(){trace+="v";return "ß";};return this;},valueOf(){throw "old";}};
    const x=f.call(r,ignored());
    try{f.call(r,(()=>{throw "x";})());}catch(e){trace+=e;}
    module.exports=x==="SS"&&trace==="asvx";`],
  ["guest conversion throws and nonprimitive fallback",`
    const f=String.prototype.toUpperCase;
    let trace="";
    try{f.call({toString(){throw "a";},valueOf(){trace+="wrong";}});}catch(e){trace+=e;}
    try{f.call({toString(){return this;},valueOf(){return this;}});}catch(e){if(e instanceof TypeError)trace+="t";}
    module.exports=trace==="at";`],
  ["prototype lookup, stable alias and metadata",`
    const old="foo", f=old.toUpperCase;
    let caught=false;try{new f();}catch(e){caught=e instanceof TypeError;}
    const meta=f===String.prototype.toUpperCase&&f.length===0&&f.name==="toUpperCase"&&f.prototype===undefined&&
      Object.prototype.hasOwnProperty.call(String.prototype,"toUpperCase");
    String.prototype.toUpperCase=function(){return "custom";};
    module.exports=caught&&meta&&old.toUpperCase()==="custom"&&f.call(old)==="FOO";`],
  ["inherited conversions use current prototype state",`
    function C(){}C.prototype.toString=function(){return "first";};const r=new C();
    const f=String.prototype.toUpperCase;const first=f.call(r);
    C.prototype.toString=function(){return "second";};module.exports=first==="FIRST"&&f.call(r)==="SECOND";`]
])test("uppercase "+name,()=>{expect(compareModule(source).loaded).toMatchObject({value:true});});

test("uppercase correlates finite receiver, conversion and boolean choices",()=>{
  const s=scope(`let seen=0;
    const receiver=flag?{toString(){seen++;return "straße";}}:"no";
    const f=String.prototype.toUpperCase;
    const answer=f.call(receiver),boolean=f.call(flag);
    const proof=flag?seen===1&&answer==="STRASSE"&&boolean==="TRUE":seen===0&&answer==="NO"&&boolean==="FALSE";
    const uncertain=answer==="STRASSE";`,{flag:ESBoolean()});
  expect(s.proof).toMatchObject({value:true});
  expect(s.uncertain).toMatchObject({value:undefined});
});

test("uppercase preserves a conditional exception and a normal sibling",()=>{
  const s=scope(`let calls=0,answer;
    try{answer=String.prototype.toUpperCase.call({toString(){calls++;if(flag)throw "x";return "ok";}});}
    catch(e){answer=e;}const proof=calls===1&&(flag?answer==="x":answer==="OK");`,{flag:ESBoolean()});
  expect(s.proof).toMatchObject({value:true});
});

test("uppercase stops after conversion on open, unclassified or excessive text",()=>{
  for(const input of [ESString(),ESNumber(),ESString([ESString("a")]),{type:"other"},ESString("a".repeat(65537))]){
    const [done]=run(`let seen=0;
      const value=String.prototype.toUpperCase.call({toString(){seen++;return flag?input:"ß";}});
      seen++;`,{flag:ESBoolean(),input});
    if(!isForkedCompletion(done))throw Error("missing partial fork");
    expect(done.consequent[0]).toMatchObject({type:"ExecutionBoundary",kind:
      typeof (input as TESString).value==="string"?"budget":"unsupported"});
    expect(done.consequent[1].value.scope.seen).toMatchObject({value:1});
    expect(done.alternate[1].value.scope.seen).toMatchObject({value:2});
    expect(done.alternate[1].value.scope.value).toMatchObject({value:"SS"});
  }
});

test("uppercase rejects custom conversion protocols and unclassified layouts before a fallback",()=>{
  const hook=Object.assign(ESObject(),{wellKnownSymbols:new Map([[toPrimitiveSymbol,ESNumber(1)]])});
  const partial=Object.assign(ESObject(),{unknownProperties:"partial"});
  for(const input of [hook,partial,{type:"other"}]){
    expect(run("String.prototype.toUpperCase.call(input);",{input})[0]).toMatchObject({type:"ExecutionBoundary",kind:"unsupported"});
  }
  for(const expr of ["[]","function(){}"]){
    const [done,ctx]=run(`let seen=0;const x=${expr};x.toString=function(){seen++;return "x";};String.prototype.toUpperCase.call(x);`);
    expect(done).toMatchObject({type:"ExecutionBoundary",kind:"unsupported"});
    expect(ctx.value.scope.seen).toMatchObject({value:0});
  }
});

test("uppercase admits the maximum input and three-unit expansion",()=>{
  expect(upper("ﬃ".repeat(65536))).toBe("FFI".repeat(65536));
  expect(run("text.toUpperCase();",{text:ESString("a".repeat(1000000))})[0])
    .toMatchObject({type:"ExecutionBoundary",kind:"budget"});
});

test("uppercase matches pinned Node over all Unicode code points and isolated surrogate units",()=>{
  const oracle=execFileSync(process.env.PROPHET_NODE_BINARY || process.execPath,
    ["--no-global-search-paths","-e",`
      const digest=require("crypto").createHash("sha256");
      for(let cp=0;cp<=0x10ffff;cp++)digest.update(String.fromCodePoint(cp).toUpperCase()+"\\0","utf16le");
      process.stdout.write(process.versions.unicode+" "+digest.digest("hex"));
    `],{encoding:"utf8",timeout:20000});
  const digest=createHash("sha256");
  for(let base=0;base<0x110000;base+=0x4000){
    const units:string[]=[];
    for(let cp=base;cp<base+0x4000;cp++)units.push(String.fromCodePoint(cp),"\0");
    digest.update(Buffer.from(upper(units.join("")),"utf16le"));
  }
  expect("17.0 "+digest.digest("hex")).toBe(oracle);
},30000);

test("uppercase uses the captured method while finite prototype writes affect later calls",()=>{
  const [before, start]=run('const original="abc", f=original.toUpperCase;', {flag:ESBoolean()});
  expect(before).toBe(Undefined);
  const [done, after]=evaluateCode(`
    const receiver={toString(){if(flag)String.prototype.toUpperCase=function(){return "new";};return "ß";}};
    const value=f.call(receiver);
    const proof=value==="SS"&&original.toUpperCase()===(flag?"new":"ABC")&&f.call(original)==="ABC";`,start);
  expect(done).toBe(Undefined);
  expect(after.value.scope.proof).toMatchObject({value:true});
  const [, snapshot]=evaluateCode("const old=original.toUpperCase();",start);
  expect(snapshot.value.scope.old).toMatchObject({value:"ABC"});
});

test("uppercase does not coerce a throwing argument or nullish result prematurely",()=>{
  const s=scope(`let trace="";
    function arg(){trace+="a";throw "e";}
    const f=String.prototype.toUpperCase;
    try{f.call(null,arg());}catch(e){trace+=e;}
    const x=f.call({toString(){return flag?undefined:null;}});
    const proof=trace==="ae"&&(flag?x==="UNDEFINED":x==="NULL");`,{flag:ESBoolean()});
  expect(s.proof).toMatchObject({value:true});
});
