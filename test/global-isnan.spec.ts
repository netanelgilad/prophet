import { dirname } from "path";
import { evaluateCode, isForkedCompletion, nodeInitialExecutionContext } from "../src";
import { ESBoolean } from "../src/boolean/ESBoolean";
import { setVariablesInScope } from "../src/execution-context/ExecutionContext";
import { opaqueReference } from "../src/execution-context/opaque-reference";
import { ESObject } from "../src/Object";
import { toPrimitiveSymbol } from "../src/Object/wellKnownSymbols";
import { ESString } from "../src/string/String";
import { resolveBoolean } from "../src/symbolic";
import { Any, ESNumber, TESBoolean, Undefined } from "../src/types";
import { runFile } from "../src/cli/runtime";
import { assertPinnedNode, compareModule, nodeModuleObservation, withModuleFixture } from "./commonjs/oracle";

beforeAll(assertPinnedNode);
function run(source:string, values:Record<string,Any>={}) {
  return evaluateCode(source,setVariablesInScope(nodeInitialExecutionContext,values));
}

for(const [title,body] of [
  ["missing, null and strings", `
    const headers={};
    module.exports=test(headers["content-length"]) && test() && test(undefined) && !test(null) &&
      !test("  ") && !test("0x11") && !test("-Infinity") && !test("0") &&
      test("1px") && test("NaN") && !Number.isNaN("NaN") && !test(false) && !test(true);`],
  ["distinct identities and metadata", `
    module.exports=test!==Number.isNaN && test.name==="isNaN" &&
      test.length===1 && test.prototype===undefined && test.call(null,"oops") && !test.apply({},["1"]);`],
  ["left-to-right arguments before ordered coercion", `
    let log="";
    const obj={
      valueOf(){log+="v";return this;},
      toString(){log+="s";return "oops";}
    };
    const noCoercion=!Number.isNaN(obj) && log==="";
    module.exports=noCoercion && test(obj,log+="a") && log==="avs";`],
  ["abrupt completion and conversion failure", `
    let n=0;
    try{test({valueOf(){throw ++n;},toString(){n=99;}});}catch(e){n+=e;}
    try{test({__proto__:null});}catch(e){if(e instanceof TypeError)n++;}
    try{new test(++n);}catch(e){if(e instanceof TypeError)n++;}
    module.exports=n===5;`],
  ["well-known symbolic primitives throw TypeError", `
    let n=0;
    try{test(Symbol.iterator);}catch(e){if(e instanceof TypeError)n++;}
    try{test({valueOf(){return Symbol.iterator;}});}catch(e){if(e instanceof TypeError)n++;}
    module.exports=n===2;`],
  ["global replacement does not mutate saved alias", `
    isNaN=function(){return false;};
    module.exports=!isNaN("x") && test("x") && Number.isNaN(NaN);`]
])test("global isNaN "+title,()=>{
  expect(compareModule("const test=isNaN;"+body).loaded).toMatchObject({value:true});
});

test("open numbers retain self-equality facts while unknown strings stay open",()=>{
  const [done,ctx]=run(`
    const number=isNaN(x),text=isNaN(s);
    const proof=(number ? x!==x : x===x) && (x<0 ? !isNaN(x) : true) && !isNaN(b);`,
    {x:ESNumber(),s:ESString(),b:ESBoolean()});
  expect(done===Undefined).toBe(true);
  expect(ctx.value.scope.proof).toMatchObject({value:true});
  for(const k of ["number","text"])expect(resolveBoolean(ctx.value.scope[k] as TESBoolean)).toBeUndefined();
});

test("a symbolic header and effectful conversion remain correlated",()=>{
  const [done,ctx]=run(`
    let n=0;
    const length=flag?undefined:"4";
    const header=isNaN(length);
    const object={valueOf(){n++;return flag?"bad":"4";}};
    const converted=isNaN(object);
    const proof=n===1 && (flag?header&&converted:!header&&!converted);`,{flag:ESBoolean()});
  expect(done===Undefined).toBe(true);
  expect(ctx.value.scope.proof).toMatchObject({value:true});
  expect(resolveBoolean(ctx.value.scope.header as TESBoolean)).toBeUndefined();
});

for(const [source,obj] of [
  ["isNaN(input)",{}],
  ["isNaN(input)",opaqueReference(ESObject())],
  ["isNaN(input)",{...ESObject(),wellKnownSymbols:new Map([[toPrimitiveSymbol,ESNumber(1)]])}],
  ["isNaN({valueOf:input})",{}],
  ["isNaN([])",{}],
  ["isNaN.name='other'",{}],
  ["isNaN.call=3",{}],
  ["Object.getOwnPropertyDescriptor(isNaN,'length')",{}]
] as [string,Any][])test("global isNaN retains supported sibling for "+source,()=>{
  const [done]=run("let proof=false;if(flag){"+source+";}else proof=isNaN(undefined);",{input:obj,flag:ESBoolean()});
  if(!isForkedCompletion(done))throw Error("Expected both outcomes");
  expect(done.consequent[0]).toMatchObject({kind:"unsupported"});
  expect(done.alternate[1].value.scope.proof).toMatchObject({value:true});
});

test("recursive coercion has a typed stop and does not poison a later call",()=>{
  const [done]=run("const x={valueOf(){return isNaN(x);}};isNaN(x);");
  expect(done).toMatchObject({kind:"budget"});
  expect(run("const proof=isNaN('x');")[1].value.scope.proof).toMatchObject({value:true});
});

test("the Node runtime exposes the same function through both global aliases",()=>{
  const source=`
    const test=isNaN;
    const original=test===global.isNaN && test===globalThis.isNaN;
    global.isNaN=function(){return false;};
    module.exports=original && !isNaN("x") && test("x") && Number.isNaN(NaN);`;
  withModuleFixture(source,filename=>{
    expect(nodeModuleObservation(filename)).toEqual({kind:"return",value:{type:"boolean",value:true}});
    const result=runFile({script:filename,args:[],runtime:"node@24.21.0",maxSteps:100000},dirname(filename));
    expect(result.completion).toMatchObject({value:true});
  });
});

test("isNaN retains conversion effects on unsupported and completed branches",()=>{
  const [done]=run(`
    let n=0;
    const input={valueOf(){n++;return flag?other:"";}};
    const proof=!isNaN(input) && n===1;`,{flag:ESBoolean(),other:{}});
  if(!isForkedCompletion(done))throw Error("Expected a guarded conversion");
  expect(done.consequent[0]).toMatchObject({kind:"unsupported"});
  expect(done.consequent[1].value.scope.n).toMatchObject({value:1});
  expect(done.alternate[1].value.scope.proof).toMatchObject({value:true});
});

test("deep selections stop only the over-budget path",()=>{
  let x:Any=ESNumber(NaN);
  for(let n=0;n<20;n++)x={...ESNumber(),expression:{kind:"select",condition:ESBoolean(),consequent:x,alternate:ESNumber(1)}};
  const [done]=run("const proof=!isNaN(x);",{x});
  if(!isForkedCompletion(done))throw Error("Expected a partial result");
  expect(done.alternate[1].value.scope.proof).toMatchObject({value:true});
  let branch=done.consequent[0];
  while(isForkedCompletion(branch))branch=branch.consequent[0];
  expect(branch).toMatchObject({kind:"budget"});
});
