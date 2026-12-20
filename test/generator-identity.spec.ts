import { createHash } from "crypto";
import { readFileSync } from "fs";
import { evaluateCode, isForkedCompletion, nodeInitialExecutionContext } from "../src";
import { ESBoolean } from "../src/boolean/ESBoolean";
import { setVariablesInScope } from "../src/execution-context/ExecutionContext";
import { resolveBoolean } from "../src/symbolic";
import { TESBoolean, Undefined } from "../src/types";
import { assertPinnedNode, compareModule, compareModuleGraph } from "./commonjs/oracle";

beforeAll(assertPinnedNode);

for (const async of [false, true]) {
  const syntax = async ? "async function*" : "function*";
  const ctor = async ? "AsyncGeneratorFunction" : "GeneratorFunction";
  const setup = `
    const f = ${syntax}(){}, C = f.constructor, p = C.prototype;
    const q = f.prototype, g = p.prototype, parent = Object.getPrototypeOf;
  `;

  test(ctor + " preserves distinct function and instance prototypes across evaluations", () => {
    expect(compareModule(`
      ${setup}
      const other = ${syntax} named(){};
      const item = {task: ${syntax}(){}};
      module.exports = f !== other && f.name === "f" && f.length === 0 &&
        item.task.name === "task" && other.name === "named" && (${syntax}(){}).name === "" &&
        typeof f === "function" && typeof C === "function" && typeof p === "object" &&
        typeof q === "object" && typeof g === "object" && C.name === "${ctor}" && C.length === 1 &&
        C === other.constructor && parent(C) === Function && p.constructor === C &&
        parent(f) === p && parent(p) === Function.prototype && q !== other.prototype &&
        g === parent(q) && g === parent(other.prototype) && q.constructor === p &&
        g.constructor === p && f instanceof C && p instanceof Function && !(q instanceof f);
    `).loaded).toMatchObject({value:true});
  });

  test(ctor + " expressions have a prototype property but reject construction after arguments", () => {
    expect(compareModule(`
      ${setup}
      let n = 0;
      try { new f(++n); } catch (e) { if (e instanceof TypeError) n++; }
      try { p(++n); } catch (e) { if (e instanceof TypeError) n++; }
      module.exports = n === 4;
    `).loaded).toMatchObject({value:true});
  });

  for (const operation of [
    "f(++n)", "f.call(null, ++n)", "f.apply(null, [++n])", "Reflect.apply(f, null, [++n])",
    "C(++n)", "new C(++n)", "f.constructor = 1", "f.prototype = null", "q.constructor = f",
    "g.constructor = f", "p.prototype = q", "C.prototype = q", "f.bind(null)", "q.next()",
    "g.return()", "q.throw()", "Object.create(q)", "Object.setPrototypeOf(q, null)",
    "Object.keys(q)", "Object.getOwnPropertyDescriptor(f, 'prototype')",
    "Object.prototype.toString.call(q)", "q[Symbol.iterator]", "F.prototype = q; new F()",
    "F.prototype = g; new F()", "F.prototype = f; new F()", "F.prototype = p; new F()",
    `const method = { ${async ? "async " : ""}*m(){} }`,
    `const param = ${syntax}(a){}`, `const body = ${syntax}(){n++;}`
  ]) test(ctor + " retains the alternate branch beside " + operation, () => {
    const [done] = evaluateCode(`
      ${setup}
      let n = 0;
      function F(){ n++; }
      if (flag) { try { ${operation}; n = 2; } catch (e) { n = 3; } }
      else if (q.constructor === p && f.prototype === q) n = 4;
    `, setVariablesInScope(nodeInitialExecutionContext, {flag: ESBoolean()}));
    if (!isForkedCompletion(done)) throw Error("Expected conditional unsupported operation");
    expect(done.consequent[0]).toMatchObject({kind:"unsupported"});
    expect(done.consequent[1].value.scope.n).toMatchObject({value:operation.includes("++n") ? 1 : 0});
    expect(done.alternate[0]).toBe(Undefined);
    expect(done.alternate[1].value.scope.n).toMatchObject({value:4});
  });
}

test("generator and async generator prototype chains remain correlated across choices", () => {
  const source = `
    const parent = Object.getPrototypeOf;
    const sync = function*(){}, asyncGen = async function*(){};
    const selected = flag ? sync : asyncGen;
    const shared = parent(parent([][Symbol.iterator]()));
    const iterator = parent(parent(selected.prototype));
    const same = iterator === shared;
    const proof = sync.constructor !== asyncGen.constructor &&
      asyncGen.constructor !== (async function(){}).constructor &&
      parent(iterator) === Object.prototype && selected.prototype.constructor === parent(selected) &&
      (flag ? same && selected.constructor === sync.constructor :
        !same && selected.constructor === asyncGen.constructor);
  `;
  for (const flag of [false, true]) {
    expect(compareModule("const flag=" + flag + ";" + source + "module.exports=proof;").loaded).toMatchObject({value:true});
  }
  const [done, ctx] = evaluateCode(source, setVariablesInScope(nodeInitialExecutionContext, {flag: ESBoolean()}));
  expect(done).toBe(Undefined);
  expect(ctx.value.scope.proof).toMatchObject({value:true});
  expect(resolveBoolean(ctx.value.scope.same as TESBoolean)).toBeUndefined();
});

test("unchanged generator-function 2.0.1 and async-generator-function 1.0.0 return shared constructors", () => {
  const files: Record<string,string> = {
    "entry.cjs": `
      const sync = require("generator-function"), asyncGen = require("async-generator-function");
      module.exports = sync === require("generator-function") && asyncGen === require("async-generator-function") &&
        sync() === (function*(){}).constructor && asyncGen() === (async function*(){}).constructor &&
        sync() !== asyncGen() && sync() === sync() && asyncGen() === asyncGen();
    `
  };
  for (const [path, digest] of Object.entries({
    "node_modules/generator-function/package.json": "b7627a785e689ec434dc28b7e1dc2e75db98695b1361a696c519ae6875553761",
    "node_modules/generator-function/index.js": "7902fa3a4c4b078308905cd66362f28ae7b34a2915d7193908d2a02880163147",
    "node_modules/generator-function/require.mjs": "c30fc4947b0737a66cf18a72f2358c18a0e1802fd57999b4a6dcaee418406f64",
    "node_modules/async-generator-function/package.json": "08168b2b775f42237231aa3bc720c86aee69bfc4e39a0244fee2b409cd85ab72",
    "node_modules/async-generator-function/index.js": "4d9606f7ca628dc32f18c47dcbcad74f58bb3f6969ebc8eaaa7f000bdd1be42e",
    "node_modules/async-generator-function/require.mjs": "aae15dc28e9ad747f53d58ea215c637476ca5bf698c3745e9a07aa82c42eb838",
  })) {
    const bytes = readFileSync(path);
    expect(createHash("sha256").update(bytes).digest("hex")).toBe(digest);
    files[path] = bytes.toString("utf8");
  }
  expect(compareModuleGraph(files).loaded).toMatchObject({value:true});
});
