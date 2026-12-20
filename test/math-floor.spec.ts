import { execFileSync } from "child_process";
import { mkdtempSync, writeFileSync } from "fs";
import { tmpdir } from "os";
import { join } from "path";
import { removeSync } from "fs-extra";
import { runFile } from "../src/cli/runtime";
import { assertPinnedNode } from "./commonjs/oracle";
import { evaluateCode, nodeInitialExecutionContext, hasExecutionBoundary } from "../src";
import { setVariablesInScope } from "../src/execution-context/ExecutionContext";
import { isFiniteNumber, numberBounds } from "../src/symbolic";
import { isForkedCompletion } from "../src";
import { ESNumber, TESBoolean, TESNumber, Undefined, isThrownValue } from "../src/types";

beforeAll(assertPinnedNode);

test("Math.floor handles concrete numeric and primitive coercion cases", () => {
  for (const source of ["1.9", "-1.1", "-0", "0", "NaN", "Infinity", "-Infinity", "undefined", "null", "true", "false", '"3.9"', '"bad"']) {
    const [completion, context] = evaluateCode(`const answer=Math.floor(${source});`, nodeInitialExecutionContext);
    expect(completion).toBe(Undefined);
    const expected = JSON.parse(execFileSync(process.env.PROPHET_NODE_BINARY || process.execPath, ["-e", `const value=Math.floor(${source});process.stdout.write(JSON.stringify([String(value),Object.is(value,-0)]));`], {encoding:"utf8", timeout:10000, env:{...process.env,NODE_OPTIONS:"",NODE_PATH:""}}));
    const actual=(context.value.scope.answer as ReturnType<typeof ESNumber>).value;
    expect([String(actual),Object.is(actual,-0)]).toEqual(expected);
  }
});
test("Math.floor executes coercion exactly once and preserves thrown completions", () => {
  const [completion, context] = evaluateCode(`let calls=0; const answer=Math.floor({valueOf:function(){calls++; return 3.9;}}); let caught=false; try { Math.floor({valueOf:function(){throw 7;}}); } catch (e) {caught=e===7;}`, nodeInitialExecutionContext);
  expect(completion).toBe(Undefined);
  expect(context.value.scope.answer).toMatchObject({value:3});
  expect(context.value.scope.calls).toMatchObject({value:1});
  expect(context.value.scope.caught).toMatchObject({value:true});
});
test("Math.floor does not fabricate a concrete answer for open numbers", () => {
  const [completion] = evaluateCode("const answer=Math.floor(x);", setVariablesInScope(nodeInitialExecutionContext,{x:ESNumber()}));
  expect(hasExecutionBoundary(completion)).toBe(true);
});

test("Math.floor splits finite choices and preserves result correlation", () => {
  const input = ESNumber();
  const [completion, context] = evaluateCode("const n=x<0 ? -1.2 : 2.8; const result=Math.floor(n); const answer=x<0 ? result===-2 : result===2;", setVariablesInScope(nodeInitialExecutionContext,{x:input}));
  expect(completion).toBe(Undefined);
  expect(context.value.scope.answer).toMatchObject({value:true});
});
test("Math.floor rejects construction as a guest TypeError", () => {
  const [completion, context] = evaluateCode("let answer=false; try {new Math.floor(1);} catch(e) {answer=e.name==='TypeError';}",nodeInitialExecutionContext);
  expect(completion).toBe(Undefined);
  expect(context.value.scope.answer).toMatchObject({value:true});
});


test("automatic CLI runtime exposes the same Math.floor intrinsic", () => {
  const directory=mkdtempSync(join(tmpdir(),"prophet-floor-"));
  try {
    writeFileSync(join(directory,"entry.cjs"), "if (Math.floor(-1.2) !== -2) throw 1;");
    const result=runFile({script:"entry.cjs",args:[],runtime:"node@24.21.0",maxSteps:10000,maxEvents:0}, directory);
    expect(result.completion).toBeDefined();
    expect(hasExecutionBoundary(result.completion!)).toBe(false);
    expect(isThrownValue(result.completion!)).toBe(false);
  } finally { removeSync(directory); }
});

test("Math.floor ignores extra arguments after their evaluation and uses NaN without an argument", () => {
  const [completion, context] = evaluateCode("let calls=0; const result=Math.floor(2.9, calls++); const empty=Math.floor();",nodeInitialExecutionContext);
  expect(completion).toBe(Undefined);
  expect(context.value.scope.result).toMatchObject({value:2});
  expect(context.value.scope.calls).toMatchObject({value:1});
  expect((context.value.scope.empty as ReturnType<typeof ESNumber>).value).toBeNaN();
});
test("Math.floor falls back to toString only after object-valued valueOf", () => {
  const [completion, context] = evaluateCode("let order=''; const answer=Math.floor({valueOf:function(){order=order+'v'; return {};},toString:function(){order=order+'s'; return '-2.1';}});",nodeInitialExecutionContext);
  expect(completion).toBe(Undefined);
  expect(context.value.scope.answer).toMatchObject({value:-3});
  expect(context.value.scope.order).toMatchObject({value:'vs'});
});

test("bounded floor keeps each evaluated draw as an operand and proves the decimal enclosure", () => {
  const draws = Array.from({ length: 24 }, (_, i) =>
    `const r${i}=Math.random(), scaled${i}=r${i}*10, d${i}=Math.floor(scaled${i});`).join("\n");
  const [done, context] = evaluateCode(draws + `
    const proof = d0 >= 0 && d0 < 10 && d0 <= scaled0 && d23 >= 0 && d23 <= 9;
    const impossible = d0 === 10;
    const unknown = d0 === d1;
    const maybeZero = d0 === 0;
  `, nodeInitialExecutionContext);
  expect(done).toBe(Undefined);
  const scope = context.value.scope;
  expect(scope.proof).toMatchObject({ value: true });
  expect(scope.impossible).toMatchObject({ value: false });
  expect((scope.unknown as TESBoolean).value).toBeUndefined();
  expect((scope.maybeZero as TESBoolean).value).toBeUndefined();
  const operands = new Set();
  for (let i=0; i<24; ++i) {
    const digit = scope["d" + i] as TESNumber;
    expect(isFiniteNumber(digit)).toBe(true);
    expect(digit.knowledge!.some(f => f.kind === "integer" && f.subject === digit)).toBe(true);
    expect(numberBounds(digit)).toEqual({ lower:{value:0,inclusive:true}, upper:{value:9,inclusive:true} });
    const floor = digit.expression;
    if (!floor || floor.kind !== "unary" || floor.operator !== "Math.floor") throw Error("missing floor provenance");
    expect(floor.operand === scope["scaled" + i]).toBe(true);
    const scale = (floor.operand as TESNumber).expression;
    if (!scale || scale.kind !== "binary" || scale.operator !== "*") throw Error("missing multiplication");
    expect(scale.left === scope["r" + i]).toBe(true);
    operands.add(scale.left);
  }
  expect(operands.size).toBe(24);
});

function bounded(low: number, high: number, openLow = false, openHigh = false) {
  const x = ESNumber();
  x.knowledge = [
    { kind:"order", left:ESNumber(low), right:x, strict:openLow },
    { kind:"order", left:x, right:ESNumber(high), strict:openHigh }
  ];
  return x;
}

test("floor uses both strict endpoints and preserves coercion once", () => {
  const [done, ctx] = evaluateCode(`
    let calls=0;
    const n=Math.floor({valueOf:function(){calls++;return x;}});
    const proof=n>=-4 && n<=-1 && n<=x;
    const opposite=Math.floor(x*-2);
  `, setVariablesInScope(nodeInitialExecutionContext,{x:bounded(-4,0,true,true)}));
  expect(done).toBe(Undefined);
  expect(ctx.value.scope.calls).toMatchObject({value:1});
  expect(ctx.value.scope.proof).toMatchObject({value:true});
  expect(numberBounds(ctx.value.scope.opposite as TESNumber).upper).toEqual({value:7,inclusive:true});
});

test("zero-only intervals keep both signs possible and preserve explicit concrete signs", () => {
  const [done, ctx] = evaluateCode(`
    const f=Math.floor(x), r=1/f, positive=r===Infinity;
    const plus=Math.floor(0), minus=Math.floor(-0);
  `,setVariablesInScope(nodeInitialExecutionContext,{x:bounded(-0,0)}));
  expect(done).toBe(Undefined);
  expect((ctx.value.scope.f as TESNumber).value).toBeUndefined();
  expect((ctx.value.scope.positive as TESBoolean).value).toBeUndefined();
  expect(Object.is((ctx.value.scope.plus as TESNumber).value,0)).toBe(true);
  expect(Object.is((ctx.value.scope.minus as TESNumber).value,-0)).toBe(true);
});

test("a reached overflow stops without losing a bounded floor or earlier coercion effects", () => {
  const [done]=evaluateCode(`
    let calls=0;
    Math.floor({valueOf:function(){calls++;return Math.random()<0.5 ? x*2 : Math.random()*10;}});
  `,setVariablesInScope(nodeInitialExecutionContext,{x:bounded(0,Number.MAX_VALUE)}));
  if(!isForkedCompletion(done))throw Error("expected overflow sibling");
  expect(done.consequent[0]).toMatchObject({kind:"unsupported"});
  expect(hasExecutionBoundary(done.alternate[0])).toBe(false);
  for(const [,ctx] of [done.consequent,done.alternate])expect(ctx.value.scope.calls).toMatchObject({value:1});
});

test("contradictory or unbounded inputs cannot establish a floor", () => {
  for(const x of [bounded(0,Number.MIN_VALUE,true,true),bounded(-Infinity,3),bounded(-2,Infinity)]) {
    const [done]=evaluateCode("Math.floor(x);",setVariablesInScope(nodeInitialExecutionContext,{x}));
    expect(hasExecutionBoundary(done)).toBe(true);
  }
});

test("finite floor facts use the selected branch without narrowing a later unguarded operand", () => {
  const x=ESNumber();
  const [done, ctx]=evaluateCode(`
    let valid=true;
    if(x>=0 && x<1) {
      const y=Math.floor(x*10);
      valid=y>=0 && y<=9;
    }
    const outside=x<1;
  `,setVariablesInScope(nodeInitialExecutionContext,{x}));
  expect(done).toBe(Undefined);
  expect(ctx.value.scope.valid).toMatchObject({value:true});
  expect((ctx.value.scope.outside as TESBoolean).value).toBeUndefined();
  expect(x.knowledge).toBeUndefined();
});

test("a rounded product may reach the upper endpoint even for an open operand", () => {
  const hi = 1 - Number.EPSILON / 2;
  const native = execFileSync(process.env.PROPHET_NODE_BINARY || process.execPath,
    ["-e", `const x=${hi};process.stdout.write(JSON.stringify([Math.floor(x*10),Math.floor(1+x*1e-20),Math.floor(-Number.MIN_VALUE)]));`],
    {encoding:"utf8",timeout:10000,env:{...process.env,NODE_OPTIONS:"",NODE_PATH:""}});
  expect(JSON.parse(native)).toEqual([9,1,-1]);
  const [done,ctx]=evaluateCode(`
    const x=Math.random();
    const exact=Math.floor(1+x*1e-20);
    const n=Math.floor(-5e-324*x);
    const claim=n<0;
  `,nodeInitialExecutionContext);
  expect(done).toBe(Undefined);
  expect(numberBounds(ctx.value.scope.exact as TESNumber)).toEqual({
    lower:{value:1,inclusive:true},upper:{value:1,inclusive:true}
  });
  expect((ctx.value.scope.claim as TESBoolean).value).toBeUndefined();
});
