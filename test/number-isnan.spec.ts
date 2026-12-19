import { createHash } from "crypto";
import { readFileSync } from "fs";
import { join } from "path";
import { runFile } from "../src/cli/runtime";
import { evaluateCode, isForkedCompletion, nodeInitialExecutionContext } from "../src";
import { ESBoolean } from "../src/boolean/ESBoolean";
import { setVariablesInScope } from "../src/execution-context/ExecutionContext";
import { ESString } from "../src/string/String";
import { resolveBoolean } from "../src/symbolic";
import { Any, ESNumber, TESBoolean, Undefined } from "../src/types";
import { assertPinnedNode, compareModule, nodeModuleObservation, withModuleGraphFixture } from "./commonjs/oracle";

beforeAll(assertPinnedNode);

for (const [title, body] of [
  ["no string or object coercion", `
    let calls=0;
    const value={valueOf(){calls++;throw 1;},toString(){calls++;throw 2;}};
    function box(){return this;}
    module.exports=!test(value) && !test([NaN]) && !test(box.call(NaN)) && !test(test) &&
      !test("NaN") && !test(Symbol.iterator) && !test(false) && !test(null) &&
      !test(undefined) && !test() && calls===0;
  `],
  ["aliases, metadata and replacement", `
    const same=Number.prototype.constructor.isNaN===test && Number.hasOwnProperty("isNaN") &&
      test.length===1 && test.name==="isNaN" && test.prototype===undefined;
    Number.isNaN=function(){return false;};
    module.exports=same && test.call(null,NaN) && !test.apply({},[Infinity]) &&
      !Number.isNaN(NaN) && test(0/0);
  `],
  ["evaluate all arguments before a result or constructor error", `
    let count=0;
    const answer=test(NaN,++count);
    try{new test(++count);}catch(e){if(e instanceof TypeError)count++;}
    module.exports=answer && count===3;
  `]
]) test("Number.isNaN " + title, () => {
  expect(compareModule("const test=Number.isNaN;" + body).loaded).toMatchObject({value:true});
});

function run(source: string, values: Record<string,Any>) {
  return evaluateCode(source,setVariablesInScope(nodeInitialExecutionContext,values));
}

test("Number.isNaN retains the open self-equality test and its two refinements", () => {
  const [done,ctx]=run(`
    const observed=Number.isNaN(x);
    const proof=observed ? x!==x : x===x;
    const again=x!==x ? Number.isNaN(x) : !Number.isNaN(x);
  `,{x:ESNumber()});
  expect(done===Undefined).toBe(true);
  expect(resolveBoolean(ctx.value.scope.observed as TESBoolean)).toBeUndefined();
  for(const key of ["proof","again"]) expect(ctx.value.scope[key]).toMatchObject({value:true});
});

test("ordered, finite and non-number domains rule out NaN without concrete payloads", () => {
  const [done,ctx]=run(`
    const proof=!Number.isNaN(Math.random()) && !Number.isNaN(s) && !Number.isNaN(b) &&
      (x<10 ? !Number.isNaN(x) : true);
  `,{x:ESNumber(),s:ESString(),b:ESBoolean()});
  expect(done===Undefined).toBe(true);
  expect(ctx.value.scope.proof).toMatchObject({value:true});
});

for (const other of ["-0", "Infinity", "{}", "'NaN'", "Symbol.iterator"]) {
  test("Number.isNaN preserves the guard for NaN or " + other, () => {
    const source=`
      const selected=flag ? NaN : ${other};
      const observed=Number.isNaN(selected);
      const proof=flag ? observed : !observed;
    `;
    for (const flag of [false,true]) {
      expect(compareModule("const flag="+flag+";"+source+"module.exports=proof;").loaded)
        .toMatchObject({value:true});
    }
    const [done,ctx]=run(source,{flag:ESBoolean()});
    expect(done===Undefined).toBe(true);
    expect(resolveBoolean(ctx.value.scope.observed as TESBoolean)).toBeUndefined();
    expect(ctx.value.scope.proof).toMatchObject({value:true});
  });
}

for (const operation of [
  "test(unknown)", "test(fake)", "test.name='other'", "test.length=0", "test.call=1",
  "test.apply=1", "test.prototype={}", "Object.getOwnPropertyDescriptor(test,'length')",
  "function F(){} F.prototype=test;const x=new F();x.length=3"
]) test("Number.isNaN preserves the completed sibling for "+operation,()=>{
  const [done]=run(`
    const test=Number.isNaN;
    let proof=false;
    if(flag){${operation};}else proof=test(NaN);
  `,{flag:ESBoolean(),unknown:{},fake:{type:"symbol"}});
  if(!isForkedCompletion(done))throw Error("Expected a typed boundary");
  expect(done.consequent[0]).toMatchObject({kind:"unsupported"});
  expect(done.alternate[1].value.scope.proof).toMatchObject({value:true});
});

test("Number.isNaN bounds deep choices before exhausting the host stack",()=>{
  let x:Any=ESNumber(NaN);
  for(let n=0;n<20;n++)x={...ESNumber(),expression:{kind:"select",condition:ESBoolean(),consequent:x,alternate:ESNumber(1)}};
  const [done]=run("const answer=Number.isNaN(x);",{x});
  let current=done;
  while(isForkedCompletion(current))current=current.consequent[0];
  expect(current).toMatchObject({kind:"budget"});
});

test("Number.isNaN is the direct export of unchanged math-intrinsics 1.1.0",()=>{
  const sources:Record<string,string>={
    "entry.cjs":`
      const read=require("math-intrinsics/isNaN");
      module.exports=read===Number.isNaN && read(NaN) && !read("NaN");
    `
  };
  for(const [file,digest] of [
    ["package.json","39d74aa5a354153130706286dd60a2d8409ce0c8f66546eff2edcac0afff17e1"],
    ["isNaN.js","1aa84179527aef8df84457dd8d4e828d76d58fd9170e7a9893ee7e0e774534e8"]
  ]) {
    const path="node_modules/math-intrinsics/"+file;
    const bytes=readFileSync(path);
    expect(createHash("sha256").update(bytes).digest("hex")).toBe(digest);
    sources[path]=bytes.toString("utf8");
  }
  withModuleGraphFixture(sources,(_,directory)=>{
    expect(nodeModuleObservation(join(directory,"entry.cjs"))).toEqual({kind:"return",value:{type:"boolean",value:true}});
    const result=runFile({script:"entry.cjs",args:[],runtime:"node@24.21.0",maxSteps:100000},directory);
    expect(result.completion).toMatchObject({value:true});
    expect(result.input.sources.has(join(directory,"node_modules/math-intrinsics/isNaN.js"))).toBe(true);
  });
});

test("a known finite selection needs no expansion of its nested alternatives", () => {
  let x = ESNumber(0);
  for (let i = 0; i < 20; i++) {
    x = { ...ESNumber(), expression: {
      kind: "select", condition: ESBoolean(), consequent: x, alternate: ESNumber(1)
    } };
  }
  x.knowledge = [{ kind: "finite", subject: x }];
  const [done,ctx] = run("const proof=!Number.isNaN(x);",{x});
  expect(done===Undefined).toBe(true);
  expect(ctx.value.scope.proof).toMatchObject({value:true});
});
