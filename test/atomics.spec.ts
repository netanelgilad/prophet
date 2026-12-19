import { dirname } from "path";
import { evaluateCode, isForkedCompletion, nodeInitialExecutionContext } from "../src";
import { ESBoolean } from "../src/boolean/ESBoolean";
import { runFile } from "../src/cli/runtime";
import { setVariablesInScope } from "../src/execution-context/ExecutionContext";
import { resolveBoolean } from "../src/symbolic";
import { TESBoolean, Undefined } from "../src/types";
import { assertPinnedNode, compareModule, nodeModuleObservation, withModuleFixture } from "./commonjs/oracle";

beforeAll(assertPinnedNode);

test("Atomics is an object with a stable identity and an ordinary prototype", () => {
  expect(compareModule(`
    const A = typeof Atomics === "undefined" ? undefined : Atomics;
    module.exports = typeof A === "object" && A === Atomics && A !== Reflect && A !== Math &&
      Object.getPrototypeOf(A) === Object.prototype && Reflect.getPrototypeOf(A) === Object.prototype;
  `).loaded).toMatchObject({value: true});
});

test("Atomics is neither callable nor constructable, after argument evaluation", () => {
  expect(compareModule(`
    let n = 0, errors = 0;
    try { Atomics(++n); } catch (e) { if (e instanceof TypeError) errors++; }
    try { new Atomics(++n); } catch (e) { if (e instanceof TypeError) errors++; }
    module.exports = n === 2 && errors === 2;
  `).loaded).toMatchObject({value: true});
});

test("replacing the global Atomics binding leaves existing aliases intact", () => {
  withModuleFixture(`
    const A = Atomics;
    const same = globalThis.Atomics === A && global.Atomics === A && "Atomics" in global;
    global.Atomics = {};
    module.exports = same && Atomics !== A && Object.getPrototypeOf(A) === Object.prototype;
  `, file => {
    expect(nodeModuleObservation(file)).toMatchObject({kind: "return", value: {value: true}});
    expect(runFile({script:file,args:[],runtime:"node@24.21.0",maxSteps:100000}, dirname(file)).completion)
      .toMatchObject({value:true});
  });
});

test("conditional aliases retain Atomics identity only under the correct guard", () => {
  const [done, ctx] = evaluateCode(`
    const A = flag ? Atomics : {};
    const same = A === Atomics;
    const proof = flag ? same : !same;
  `, setVariablesInScope(nodeInitialExecutionContext, {flag: ESBoolean()}));
  expect(done).toBe(Undefined);
  expect(ctx.value.scope.proof).toMatchObject({value: true});
  expect(resolveBoolean(ctx.value.scope.same as TESBoolean)).toBeUndefined();
});

for (const operation of [
  "A.load(++n)", "A.store(++n)", "A.wait(++n)", "A.notify(++n)", "A.isLockFree", "A.unknown",
  "A[Symbol.iterator]", "A[Symbol.toStringTag]", "A[Symbol('missing')]", "A[Symbol.iterator] = 1",
  "'load' in A", "A.load = 1", "A.extra = 1", "Object.keys(A)", "Object.getOwnPropertySymbols(A)",
  "Object.getOwnPropertyDescriptor(A, 'load')", "Object.prototype.toString.call(A)",
  "Object.create(A)", "Object.setPrototypeOf(A, null)"
]) test("Atomics preserves a normal sibling beside unsupported " + operation, () => {
  const [done] = evaluateCode(`
    const A = Atomics;
    let n = 0;
    if (flag) { try { n = 1; ${operation}; n = 2; } catch (e) { n = 3; } }
    else if (A === Atomics) n = 4;
  `, setVariablesInScope(nodeInitialExecutionContext, {flag: ESBoolean()}));
  if (!isForkedCompletion(done)) throw Error("Expected a guarded boundary");
  expect(done.consequent[0]).toMatchObject({type: "ExecutionBoundary", kind: "unsupported"});
  expect(done.consequent[1].value.scope.n).toMatchObject({value: 1});
  expect(done.alternate[0]).toBe(Undefined);
  expect(done.alternate[1].value.scope.n).toMatchObject({value: 4});
});
