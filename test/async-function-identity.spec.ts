import { createHash } from "crypto";
import { readFileSync } from "fs";
import { evaluateCode, isForkedCompletion, nodeInitialExecutionContext } from "../src";
import { ESBoolean } from "../src/boolean/ESBoolean";
import { setVariablesInScope } from "../src/execution-context/ExecutionContext";
import { resolveBoolean } from "../src/symbolic";
import { TESBoolean, Undefined } from "../src/types";
import { assertPinnedNode, compareModule, compareModuleGraph } from "./commonjs/oracle";

beforeAll(assertPinnedNode);

const setup = "const f = async function(){}, C = f.constructor, p = C.prototype;";

test("empty async expressions are fresh with inferred or explicit names and shared intrinsic links", () => {
  expect(compareModule(`
    ${setup}
    const g = async function named(){};
    const obj = {task: async function(){}};
    module.exports = f !== g && typeof f === "function" && typeof p === "object" &&
      f.name === "f" && g.name === "named" && f.length === 0 && obj.task.name === "task" &&
      (async function(){}).name === "" && f.prototype === undefined && g.constructor === C &&
      typeof C === "function" && C.name === "AsyncFunction" && C.length === 1 &&
      Object.getPrototypeOf(f) === p && p.constructor === C && Reflect.getPrototypeOf(C) === Function &&
      Object.getPrototypeOf(p) === Function.prototype && C.constructor === Function;
  `).loaded).toMatchObject({value:true});
});

test("instanceof uses the inherited hasInstance method, even for the noncallable prototype's chain", () => {
  expect(compareModule(`
    ${setup}
    module.exports = f instanceof C && f instanceof Function && p instanceof Function &&
      C instanceof Function && !(p instanceof C) && !(C instanceof C) && !({} instanceof C);
  `).loaded).toMatchObject({value:true});
});

test("new evaluates arguments first and cannot instantiate the async expression", () => {
  expect(compareModule(`
    ${setup}
    let count = 0, n = 0;
    function fail() { throw "argument"; }
    try { new f(++n); } catch (e) { if (e instanceof TypeError) count++; }
    try { new f(++n, fail()); } catch (e) { if (e === "argument") count++; }
    try { p(++n); } catch (e) { if (e instanceof TypeError) count++; }
    try { new p(++n); } catch (e) { if (e instanceof TypeError) count++; }
    module.exports = n === 4 && count === 4;
  `).loaded).toMatchObject({value:true});
});

test("a symbolic choice preserves a common constructor without conflating function identities", () => {
  const [done, ctx] = evaluateCode(`
    ${setup}
    const g = selected ? f : async function(){};
    const same = g === f;
    const proof = g.constructor === C && (selected ? same : !same);
  `, setVariablesInScope(nodeInitialExecutionContext, {selected: ESBoolean()}));
  expect(done).toBe(Undefined);
  expect(ctx.value.scope.proof).toMatchObject({value:true});
  expect(resolveBoolean(ctx.value.scope.same as TESBoolean)).toBeUndefined();
});

for (const operation of [
  "f(++n)", "f.call(null, ++n)", "f.apply(null, [++n])", "Reflect.apply(f, null, [++n])",
  "C(++n)", "new C(++n)", "f.name = 1", "f.constructor = 1", "p.constructor = 1",
  "C.prototype = 1", "f.prototype = 1", "f.extra", "p.extra = 1", "f.bind(null)",
  "Function.prototype.toString.call(f)", "Function.prototype.toString.call(C)",
  "Function.prototype.bind.call(f)", "Object.keys(f)", "Object.getOwnPropertyDescriptor(p, 'constructor')", "Object.create(p)",
  "Object.prototype.toString.call(f)", "p[Symbol.toStringTag]", "Object.setPrototypeOf(C, null)"
]) test("a guarded branch preserves earlier effects at " + operation, () => {
  const [done] = evaluateCode(`
    ${setup}
    let n = 0;
    if (selected) { try { ${operation}; n = 2; } catch (e) { n = 3; } }
    else if (p.constructor === C) n = 4;
  `, setVariablesInScope(nodeInitialExecutionContext, {selected: ESBoolean()}));
  if (!isForkedCompletion(done)) throw Error("Expected a guarded boundary");
  expect(done.consequent[0]).toMatchObject({type:"ExecutionBoundary", kind:"unsupported"});
  expect(done.consequent[1].value.scope.n).toMatchObject({value:operation.includes("++n") ? 1 : 0});
  expect(done.alternate[0]).toBe(Undefined);
  expect(done.alternate[1].value.scope.n).toMatchObject({value:4});
});

for (const source of ["async function f(){}", "(async function(x){})", "(async function(){return 1;})",
  "({async m(){}})", "(async function*(){})", "(async () => {})"]) {
  test("unmodeled creation stays unsupported for " + source, () => {
    expect(evaluateCode(source, nodeInitialExecutionContext)[0]).toMatchObject({kind:"unsupported"});
  });
}

test("unchanged async-function 1.0.0 forwards the intrinsic through the synchronous module bridge", () => {
  const files: Record<string,string> = {
    "entry.cjs":`
      const get = require("async-function");
      const C = get();
      module.exports = get === require("async-function") && C === get() &&
        C === (async function(){}).constructor && C.name === "AsyncFunction";
    `
  };
  for (const [name, digest] of Object.entries({
    "index.js":"8167d703cbd274159fa63ea8609000abc3bf9c2cfeafddde0a880047bc5403db",
    "package.json":"b4ba11bf2c4ab7d34d64b74a6b549e813d793693eb1364d9c48c63660b06c75f",
    "require.mjs":"fa1d9e12af2f3e4c1a0cff3362b2c28dc18680d3298c3e1931cd881e3d24c202"
  })) {
    const path = "node_modules/async-function/" + name;
    const bytes = readFileSync(path);
    expect(createHash("sha256").update(bytes).digest("hex")).toBe(digest);
    files[path] = bytes.toString("utf8");
  }
  expect(compareModuleGraph(files).loaded).toMatchObject({value:true});
});
