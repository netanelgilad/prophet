import { createHash } from "crypto";
import { readFileSync } from "fs";
import { join } from "path";
import { runFile } from "../src/cli/runtime";
import { evaluateCode, isForkedCompletion, nodeInitialExecutionContext } from "../src";
import { ESBoolean } from "../src/boolean/ESBoolean";
import { setVariablesInScope } from "../src/execution-context/ExecutionContext";
import { opaqueReference, registerOpaqueStrings } from "../src/execution-context/opaque-reference";
import { ESObject } from "../src/Object";
import { ESString } from "../src/string/String";
import { resolveBoolean } from "../src/symbolic";
import { Any, ESNumber, TESBoolean, Undefined } from "../src/types";
import { assertPinnedNode, compareModule, nodeModuleObservation, withModuleGraphFixture } from "./commonjs/oracle";

beforeAll(assertPinnedNode);

for(const [title,source] of [
  ["fresh identity", `
    const a=Symbol("foo"),b=Symbol("foo"),ref=a;
    module.exports=typeof a==="symbol" && !!a && a===ref && a!==b &&
      a!==Symbol.iterator && Symbol("Symbol.iterator")!==Symbol.iterator &&
      Object.getPrototypeOf(a)===Symbol.prototype && a.toString()==="Symbol(foo)";
  `],
  ["missing, empty and primitive descriptions", `
    const a=Symbol(),b=Symbol(undefined),c=Symbol("");
    module.exports=a!==b && b!==c && String(a)==="Symbol()" && String(b)==="Symbol()" &&
      String(c)==="Symbol()" && String(Symbol(null))==="Symbol(null)" &&
      String(Symbol(-0))==="Symbol(0)" && String(Symbol(false))==="Symbol(false)";
  `],
  ["conversion order, extra arguments and abrupt completion", `
    let n=0;
    const key={toString(){n=n*10+1;return {};},valueOf(){n=n*10+2;return "x";}};
    const a=Symbol(key,++n);
    try{Symbol({toString(){n++;throw 3;}});}catch(e){n=n+e;}
    module.exports=n===116 && String(a)==="Symbol(x)";
  `],
  ["guest errors and no description conversion for new", `
    let n=0;
    const key={toString(){n=99;return "x";}};
    try{new Symbol(key,++n);}catch(e){if(e instanceof TypeError)n++;}
    try{Symbol(Symbol("x"));}catch(e){if(e instanceof TypeError)n++;}
    try{Symbol({toString(){return Symbol();}});}catch(e){if(e instanceof TypeError)n++;}
    module.exports=n===4;
  `],
  ["object yielding undefined is converted rather than omitted", `
    const value={toString(){return undefined;}};
    module.exports=String(Symbol(value))==="Symbol(undefined)" && String(Symbol())==="Symbol()";
  `],
  ["constructor alias", `
    const make=Symbol.prototype.constructor;
    module.exports=make===Symbol && String(make.call(null,"a"))==="Symbol(a)" &&
      String(make.apply(null,["b"]))==="Symbol(b)";
  `]
]) test("Symbol creation "+title,()=>{
  expect(compareModule(source).loaded).toMatchObject({value:true});
});

function run(source: string, values: Record<string,Any>) {
  return evaluateCode(source,setVariablesInScope(nodeInitialExecutionContext,values));
}

test("conditional descriptions and same-text identities retain separate facts",()=>{
  const source=`
    const a=Symbol(flag ? "yes" : "no");
    const b=Symbol("yes");
    const observed=String(a)==="Symbol(yes)";
    const proof=a!==b && (flag ? observed : !observed);
  `;
  for(const flag of [true,false]){
    expect(compareModule("const flag="+flag+";"+source+"module.exports=proof;").loaded).toMatchObject({value:true});
  }
  const [done,ctx]=run(source,{flag:ESBoolean()});
  expect(done===Undefined).toBe(true);
  expect(resolveBoolean(ctx.value.scope.observed as TESBoolean)).toBeUndefined();
  expect(ctx.value.scope.proof).toMatchObject({value:true});
});

for(const expression of [
  "Symbol(text)", "Symbol(num)", "Symbol(unknown)", "Symbol(fake)",
  "Symbol({toString:unknown,valueOf(){return 1;}})", "Symbol({toString(){return text;}})",
  "Symbol().description", "Symbol().toString=3", "Symbol.call=3", "Symbol.apply=3",
  "Object.getOwnPropertyDescriptor(Symbol(),'x')", "Object.getOwnPropertyDescriptor({},Symbol())",
  "Object(Symbol())","Symbol.for('x')"
]) test("Symbol boundary preserves sibling for "+expression,()=>{
  const [done]=run(`
    let proof=false;
    if(flag){${expression};}else proof=Symbol("x")!==Symbol("x");
  `,{flag:ESBoolean(),text:ESString(),num:ESNumber(),unknown:{},fake:{type:"symbol"}});
  if(!isForkedCompletion(done))throw Error("Expected a guarded boundary");
  expect(done.consequent[0]).toMatchObject({kind:"unsupported"});
  expect(done.alternate[1].value.scope.proof).toMatchObject({value:true});
});

for (const inherited of [false,true]) test("opaque symbol conversion chain, inherited="+inherited,()=>{
  const opaque=opaqueReference(ESObject());
  registerOpaqueStrings(opaque,opaque.properties);
  const input=inherited ? Object.assign(ESObject(),{prototype:opaque}) : opaque;
  const [done]=run(`
    let proof=false;
    if(flag){Symbol(input);}else proof=String(Symbol("x"))==="Symbol(x)";
  `,{flag:ESBoolean(),input});
  if(!isForkedCompletion(done))throw Error("Expected an opaque prototype boundary");
  expect(done.consequent[0]).toMatchObject({kind:"unsupported"});
  expect(done.alternate[1].value.scope.proof).toMatchObject({value:true});
});

test("an open description retains a complete concrete alternative",()=>{
  const [done]=run('const a=Symbol(flag?text:"a");const proof=String(a)==="Symbol(a)";',
    {flag:ESBoolean(),text:ESString()});
  if(!isForkedCompletion(done))throw Error("Expected an open description boundary");
  expect(done.consequent[0]).toMatchObject({kind:"unsupported"});
  expect(done.alternate[1].value.scope.proof).toMatchObject({value:true});
});

test("nested symbolic descriptions stop at the choice limit with the shallow sibling intact",()=>{
  let x:Any=ESString("x");
  for(let i=0;i<20;i++) x={...ESString(),expression:{
    kind:"select",condition:ESBoolean(),consequent:x,alternate:ESString("a")
  }};
  const [done]=run('const a=Symbol(x);const proof=String(a)==="Symbol(a)";',{x});
  if(!isForkedCompletion(done))throw Error("Expected a bounded description");
  expect(done.alternate[1].value.scope.proof).toMatchObject({value:true});
  let current=done.consequent[0];
  while(isForkedCompletion(current))current=current.consequent[0];
  expect(current).toMatchObject({kind:"budget"});
});

test("recursive Symbol conversion is bounded before host overflow",()=>{
  const [done]=run('const key={toString(){return Symbol(key);}};Symbol(key);',{});
  expect(done).toMatchObject({kind:"budget"});
});

test("unchanged has-symbols 1.1.0 exercises both fresh symbol calls and the iterator shortcut",()=>{
  const sources:Record<string,string>={
    "entry.cjs":'module.exports=require("has-symbols")();'
  };
  for(const [file,digest] of [
    ["package.json","5190268c0e3308d7446d1f7c036238f329f786938453e6017cb90980b3612e7a"],
    ["shams.js","41277ab2db4a31094dc6f4ca2c3cbbe5576da5e5bddac4bda6c1f0d9c0e0c417"],
    ["index.js","fd9bef8dd0d913bc8beac3156a0019d1a83a6e091498d1af1cbdbd536776e189"]
  ]) {
    const path="node_modules/has-symbols/"+file;
    const bytes=readFileSync(path);
    expect(createHash("sha256").update(bytes).digest("hex")).toBe(digest);
    sources[path]=bytes.toString("utf8");
  }
  withModuleGraphFixture(sources,(_,directory)=>{
    expect(nodeModuleObservation(join(directory,"entry.cjs"))).toEqual({kind:"return",value:{type:"boolean",value:true}});
    const result=runFile({script:"entry.cjs",args:[],runtime:"node@24.21.0",maxSteps:100000},directory);
    expect(result.completion).toMatchObject({value:true});
    for(const file of ["index.js","shams.js"]) expect(result.input.sources.has(join(directory,"node_modules/has-symbols/"+file))).toBe(true);
  });
});
