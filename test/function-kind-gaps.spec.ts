import { createCommonJSLoader, evaluateCode, isForkedCompletion, nodeInitialExecutionContext } from "../src";
import { isThrownValue } from "../src/types";
import { ESObject, isESObject } from "../src/Object";
import { ESBoolean } from "../src/boolean/ESBoolean";
import { ExecutionContext } from "../src/execution-context/ExecutionContext";
import { getProperties } from "../src/execution-context/Heap";
import { assertPinnedNode, nodeModuleObservation, withModuleGraphFixture } from "./commonjs/oracle";
import { join } from "path";

const unsupportedKinds = [
  { syntax: "async function", method: "async callback", message: "Async functions are not yet supported" },
  { syntax: "function*", method: "*callback", message: "Generator functions are not yet supported" },
  { syntax: "async function*", method: "async *callback", message: "Async generator functions are not yet supported" }
];

for (const kind of unsupportedKinds) {
  // No await or yield is needed for these function kinds to have different
  // call/return behavior from an ordinary synchronous JavaScript function.
  test(`${kind.syntax} declarations never become ordinary synchronous functions`, () => {
    expect(evaluateCode(`
      ${kind.syntax} callback() { return 7; }
      const result = callback();
    `, nodeInitialExecutionContext)[0]).toMatchObject({ kind: "unsupported", message: kind.message });
  });

  test(`${kind.syntax} anonymous expressions report their unsupported function kind`, () => {
    expect(evaluateCode(`
      const callback = ${kind.syntax}() { return 7; };
      const result = callback();
    `, nodeInitialExecutionContext)[0]).toMatchObject({ kind: "unsupported", message: kind.message });
  });

  test(`${kind.syntax} named expressions report their unsupported function kind`, () => {
    expect(evaluateCode(`
      const callback = ${kind.syntax} named() { return 7; };
      const result = callback();
    `, nodeInitialExecutionContext)[0]).toMatchObject({ kind: "unsupported", message: kind.message });
  });

  test(`${kind.syntax} object methods report their unsupported function kind`, () => {
    expect(evaluateCode(`
      const object = { ${kind.method}() { return 7; } };
      const result = object.callback();
    `, nodeInitialExecutionContext)[0]).toMatchObject({ kind: "unsupported", message: kind.message });
  });
}

test("unsupported async function construction is an analysis gap, not a caught program exception", () => {
  const [done, after] = evaluateCode(`
    let caught = false;
    try {
      const callback = async function() { throw "failure"; };
      callback();
    } catch (error) { caught = true; }
  `, nodeInitialExecutionContext);
  expect(done).toMatchObject({ kind: "unsupported", message: unsupportedKinds[0].message });
  expect(after.value.scope.caught).toMatchObject({ value: false });
});

test("ordinary declarations, expressions, named functions, and methods still execute", () => {
  const [completion, context] = evaluateCode(`
    function declared(value) { return value + 1; }
    const anonymous = function(value) { return value + 1; };
    const named = function named(value) { return value + 1; };
    const object = { method(value) { return value + 1; } };
    const result = object.method(named(anonymous(declared(3))));
  `, nodeInitialExecutionContext);
  expect(isThrownValue(completion)).toBe(false);
  expect(isForkedCompletion(completion)).toBe(false);
  expect(context.value.scope.result).toMatchObject({ value: 7 });
});

test("unreachable function expressions do not require their runtime behavior", () => {
  const [completion, context] = evaluateCode(`
    if (false) {
      const asyncCallback = async function() { return 1; };
      const generatorCallback = function*() { return 2; };
    }
    const result = 3;
  `, nodeInitialExecutionContext);
  expect(isThrownValue(completion)).toBe(false);
  expect(context.value.scope.result).toMatchObject({ value: 3 });
});

for (const syntax of ["async function", "function*", "async function*"]) {
  test(`${syntax} syntax errors are still detected before runtime function-kind support`, () => {
    expect(() => evaluateCode(`
      ${syntax} invalid(value) { let value; }
    `, nodeInitialExecutionContext)).toThrow(SyntaxError);
  });
}

for (const { syntax, message } of unsupportedKinds) {
  test(`conditional require retains earlier effects and a completed sibling for ${syntax}`, () => {
    assertPinnedNode();
    const dependency = `
      const state = require("./state.cjs");
      state.n = state.n + 1;
      const callback = ${syntax}() { state.n = 99; };
      module.exports = typeof callback === "function" && state.n === 1;
    `;
    const entry = `
      const state = require("./state.cjs");
      if (flag) {
        try { module.exports = require("./dependency.cjs"); }
        catch (e) { state.n = 2; }
        finally { state.n = 3; }
      } else {
        module.exports = state.n === 0;
      }
    `;
    withModuleGraphFixture({
      "entry.cjs": entry, "dependency.cjs": dependency, "state.cjs": "module.exports = { n: 0 };"
    }, (files, directory) => {
      const path = join(directory, "dependency.cjs");
      expect(nodeModuleObservation(path)).toEqual({ kind: "return", value: { type: "boolean", value: true } });
      const initial = ExecutionContext({ ...nodeInitialExecutionContext.value,
        global: ESObject({ ...nodeInitialExecutionContext.value.global.properties, flag: ESBoolean() }) });
      const loader = createCommonJSLoader(files);
      const [state, before] = loader.load(join(directory, "state.cjs"), initial);
      if (!isESObject(state)) throw Error("Expected the shared state export");
      const [done] = loader.load(join(directory, "entry.cjs"), before);
      if (!isForkedCompletion(done)) throw Error("Expected both conditional require paths");
      expect(done.consequent[0]).toMatchObject({ type: "ExecutionBoundary", kind: "unsupported", message });
      expect(getProperties(state, done.consequent[1]).n).toMatchObject({ value: 1 });
      expect(done.alternate[0]).toMatchObject({ value: true });
      expect(getProperties(state, done.alternate[1]).n).toMatchObject({ value: 0 });
      expect(getProperties(state, before).n).toMatchObject({ value: 0 });
    });
  });
}
