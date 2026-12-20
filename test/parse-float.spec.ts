import { dirname } from "path";
import { evaluateCode, isForkedCompletion, nodeInitialExecutionContext } from "../src";
import { ESBoolean } from "../src/boolean/ESBoolean";
import { runFile } from "../src/cli/runtime";
import { setVariablesInScope } from "../src/execution-context/ExecutionContext";
import { opaqueReference } from "../src/execution-context/opaque-reference";
import { ESObject } from "../src/Object";
import { toPrimitiveSymbol } from "../src/Object/wellKnownSymbols";
import { ESString } from "../src/string/String";
import { resolveBoolean } from "../src/symbolic";
import { Any, ESNumber, TESBoolean, Undefined } from "../src/types";
import { assertPinnedNode, compareModule, nodeModuleObservation, withModuleFixture } from "./commonjs/oracle";

beforeAll(assertPinnedNode);

function run(source: string, values: Record<string, Any> = {}) {
  return evaluateCode(source, setVariablesInScope(nodeInitialExecutionContext, values));
}

for (const [title, source] of [
  ["identity, metadata and independent property replacement", `
    const same = f === Number.parseFloat && f === Number.prototype.constructor.parseFloat &&
      Number.hasOwnProperty("parseFloat") && f.length === 1 && f.name === "parseFloat" &&
      f.prototype === undefined;
    Number.parseFloat = function(){return 8;};
    module.exports = same && parseFloat === f && Number.parseFloat("6") === 8 &&
      f.call(null, "6px") === 6 && f.apply(null, ["7e0x"]) === 7;
  `],
  ["longest decimal prefix and leading whitespace", `
    module.exports = f("\\uFEFF\\u00A0-.25E+2x") === -25 && f("1.e2.") === 100 &&
      f("12e+") === 12 && f("13E-x") === 13 && f("0xFF") === 0 && f("1_2") === 1 &&
      f("+Infinity!") === Infinity && f("-Infinity!") === -Infinity &&
      Number.isNaN(f("\\u180E1")) && Number.isNaN(f("inf")) && Number.isNaN(f("+.e3"));
  `],
  ["numeric stringification, signed zero and overflow", `
    module.exports = 1 / f("-0px") === -Infinity && 1 / f(-0) === Infinity &&
      1 / f("-1e-999") === -Infinity && f("1e999") === Infinity &&
      f("9007199254740993") === 9007199254740992 && Number.isNaN(f()) &&
      Number.isNaN(f(null)) && Number.isNaN(f(true)) && Number.isNaN(f(NaN));
  `],
  ["argument evaluation before conversion and current valueOf fallback", `
    let log = "";
    const x = {toString(){log += "s"; this.valueOf = function(){log += "v"; return "42px";}; return {};},
      valueOf(){throw "stale";}};
    function extra(){log += "a"; return {toString(){throw "unused";}};}
    const answer = Number.parseFloat(x, extra());
    module.exports = answer === 42 && log === "asv";
  `],
  ["abrupt conversion, symbols and constructor rejection", `
    let n = 0;
    try { f({toString(){throw "stop";}}); } catch (e) { if (e === "stop") n++; }
    try { f(Symbol.iterator); } catch (e) { if (e instanceof TypeError) n++; }
    try { f({toString(){return Symbol();}}); } catch (e) { if (e instanceof TypeError) n++; }
    try { f({toString(){return {};},valueOf(){return {};}}); } catch (e) { if (e instanceof TypeError) n++; }
    try { new Number.parseFloat(++n); } catch (e) { if (e instanceof TypeError) n++; }
    module.exports = n === 6;
  `]
]) test("parseFloat " + title, () => {
  expect(compareModule("const f = parseFloat;" + source).loaded).toMatchObject({value: true});
});

test("the global property can be replaced while Number.parseFloat keeps its original alias", () => {
  withModuleFixture(`
    const f = parseFloat;
    const same = f === global.parseFloat && f === globalThis.parseFloat;
    global.parseFloat = function(){return 9;};
    module.exports = same && parseFloat("4") === 9 && Number.parseFloat === f && f("4") === 4;
  `, file => {
    expect(nodeModuleObservation(file)).toMatchObject({kind:"return",value:{value:true}});
    expect(runFile({script:file,args:[],runtime:"node@24.21.0",maxSteps:100000}, dirname(file)).completion)
      .toMatchObject({value:true});
  });
});

test("a finite numeric or malformed prefix choice retains its guard after conversion", () => {
  const [done, ctx] = run(`
    let n = 0;
    const x = {toString(){ n++; return flag ? "1e+3x" : "e3"; }};
    const answer = parseFloat(x);
    const bad = Number.isNaN(answer);
    const proof = flag ? !bad && answer === 1000 : bad;
  `, {flag: ESBoolean()});
  expect(done).toBe(Undefined);
  expect(ctx.value.scope.n).toMatchObject({value: 1});
  expect(resolveBoolean(ctx.value.scope.bad as TESBoolean)).toBeUndefined();
  expect(resolveBoolean(ctx.value.scope.proof as TESBoolean)).toBe(true);
});

const opaque = opaqueReference(ESObject());
const unknowns: Record<string, Any> = {
  open: ESString(), number: ESNumber(), segmented: ESString([ESString("1"), ESString()]),
  opaque, inherited: Object.assign(ESObject(), {prototype: opaque}),
  hook: Object.assign(ESObject(), {wellKnownSymbols: new Map([[toPrimitiveSymbol, ESNumber(1)]])}),
  missingKind: {}, method: ESObject({toString: {}, valueOf: ESNumber(1)})
};
for (const key of Object.keys(unknowns)) test("parseFloat keeps normal siblings beside " + key, () => {
  const [done] = run(`
    let n = 0;
    if (flag) { try { n = parseFloat(input); } catch (e) { n = 9; } }
    else n = Number.parseFloat("3px");
  `, {flag: ESBoolean(), input: unknowns[key]});
  if (!isForkedCompletion(done)) throw Error("expected guarded conversion");
  expect(done.consequent[0]).toMatchObject({type: "ExecutionBoundary", kind: "unsupported"});
  expect(done.consequent[1].value.scope.n).toMatchObject({value: 0});
  expect(done.alternate[1].value.scope.n).toMatchObject({value: 3});
});

for (const operation of ["f.name = 'new'", "f.length = 2", "f.apply = null", "f.call = null",
  "f.prototype = {}", "f.caller", "Object.keys(f)", "parseFloat([])", "parseFloat(function(){})"]) {
  test("parseFloat guards " + operation, () => {
    const [done] = run(`
      const f = Number.parseFloat;
      let n = 0;
      if (flag) { ${operation}; } else n = f("4px");
    `, {flag: ESBoolean()});
    if (!isForkedCompletion(done)) throw Error("expected guarded operation");
    expect(done.consequent[0]).toMatchObject({kind: "unsupported"});
    expect(done.alternate[1].value.scope.n).toMatchObject({value: 4});
  });
}

test("parseFloat enforces the length budget after conversion and preserves the limit", () => {
  const [done] = run(`
    let touched = false;
    const result = parseFloat({toString(){ touched = true; return flag ? long : exact; }});
  `, {flag: ESBoolean(), long: ESString(" ".repeat(65536) + "1"), exact: ESString(" ".repeat(65535) + "2")});
  if (!isForkedCompletion(done)) throw Error("expected budget sibling");
  expect(done.consequent[0]).toMatchObject({kind:"budget"});
  expect(done.consequent[1].value.scope.touched).toMatchObject({value:true});
  expect(done.alternate[1].value.scope.result).toMatchObject({value:2});
});

test("parseFloat bounds recursive coercion and recovers", () => {
  const [done] = run("const x = {toString(){return Number.parseFloat(x);}}; parseFloat(x);");
  expect(done).toMatchObject({kind: "budget"});
  const [after, ctx] = run('const result = parseFloat({toString(){return Number.parseFloat("3.5!");}});');
  expect(after).toBe(Undefined);
  expect(ctx.value.scope.result).toMatchObject({value: 3.5});
});

test("parseFloat resolves only the feasible prefixes of a direct input choice", () => {
  const [done, ctx] = run(`
    const result = Number.parseFloat(flag ? "-0" : "+.5");
    const zero = result === 0;
    const proof = flag ? 1 / result === -Infinity : result === 0.5;
  `, {flag: ESBoolean()});
  expect(done).toBe(Undefined);
  expect(resolveBoolean(ctx.value.scope.zero as TESBoolean)).toBeUndefined();
  expect(resolveBoolean(ctx.value.scope.proof as TESBoolean)).toBe(true);
});

test("parseFloat bounds deep select inputs", () => {
  let text: Any = ESString("3");
  for (let i = 0; i < 20; i++) {
    text = {...ESString(), expression: {kind: "select", condition: ESBoolean(), consequent: text, alternate: ESString("1")}};
  }
  let [done] = run("parseFloat(text);", {text});
  while (isForkedCompletion(done)) done = done.consequent[0];
  expect(done).toMatchObject({kind: "budget"});
});

test("parseFloat retains a stopped conversion after a hook has executed", () => {
  const [done] = run(`
    let touched = false;
    const x = { toString(){ touched = true; return flag ? open : "2.5e0!"; } };
    const result = Number.parseFloat(x);
  `, {open: ESString(), flag: ESBoolean()});
  if (!isForkedCompletion(done)) throw Error("expected open operand");
  expect(done.consequent[0]).toMatchObject({kind: "unsupported"});
  expect(done.consequent[1].value.scope.touched).toMatchObject({value: true});
  expect(done.alternate[1].value.scope.result).toMatchObject({value: 2.5});
});
