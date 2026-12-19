import { evaluateCode, nodeInitialExecutionContext } from "../src";
import { setVariablesInScope } from "../src/execution-context/ExecutionContext";
import { ESBoolean } from "../src/boolean/ESBoolean";
import { Any, ESNumber, Undefined } from "../src/types";
import { isForkedCompletion } from "../src/execution-context/Completion";
import { compareModule } from "./commonjs/oracle";

function run(source: string, inputs: Record<string, Any> = {}) {
  return evaluateCode(source, setVariablesInScope(nodeInitialExecutionContext, inputs));
}

test.each([
  `function copy(a,b) {
     "use strict";
     const result = new Array(arguments.length - 2);
     for (let i = 2; i < arguments.length; i++) result[i - 2] = arguments[i];
     return result;
   }
   const item = {}, a = copy(null, null, item, undefined);
   module.exports = a.length === 2 && a[0] === item && a.hasOwnProperty("1") && a[1] === undefined;`,
  `Object.prototype[0] = 7;
   const a = Array(2), b = new Array(undefined);
   module.exports = a.length === 2 && !a.hasOwnProperty("0") && a[0] === 7 && !(1 in a) &&
     b.length === 1 && b.hasOwnProperty("0") && b[0] === undefined;`,
  `const item = {valueOf() {throw 42;}}, a = Array.call(item, item);
   module.exports = a[0] === item && a !== item && a instanceof Array && Array.isArray(a) &&
     Array("2")[0] === "2" && Array(false)[0] === false && Array(null)[0] === null;`,
  `let i = 0;
   const a = new Array(-1, ++i, ++i, undefined);
   module.exports = a.length === 4 && a[0] === -1 && a[1] === 1 && a[2] === 2 &&
     3 in a && Array(-0).length === 0 && new Array(4096).length === 4096;`
])("Array overload agrees with Node: %s", source => {
  expect(compareModule(source).loaded).toMatchObject({value:true});
});

test.each(["-1", "1.25", "NaN", "Infinity", "-Infinity", "4294967296"])("invalid length %s", length => {
  const source = `let calls = 0;
    function size() { calls++; return ${length}; }
    try { new Array(size()); }
    catch (e) { module.exports = calls === 1 && e instanceof RangeError && e.message === "Invalid array length"; }`;
  expect(compareModule(source).loaded).toMatchObject({value:true});
});

test("a finite argument choice correlates length, own slots and values", () => {
  const [value, context] = run(`
    const a = Array(flag ? 2 : "2");
    const proof = flag ? a.length === 2 && !(0 in a) : a.length === 1 && a[0] === "2";
    const open = 0 in a;
  `, {flag:ESBoolean()});
  expect(value).toBe(Undefined);
  expect(context.value.scope.proof).toMatchObject({value:true});
  expect(context.value.scope.open).toMatchObject({value:undefined});
});

test("a finite invalid length throws only on its own path", () => {
  const [value, context] = run(`
    let result;
    try { result = new Array(flag ? -1 : 3).length; }
    catch (e) { result = e instanceof RangeError; }
    const proof = flag ? result === true : result === 3;
    const open = result === true;
  `, {flag:ESBoolean()});
  expect(value).toBe(Undefined);
  expect(context.value.scope.proof).toMatchObject({value:true});
  expect(context.value.scope.open).toMatchObject({value:undefined});
});

for (const [input, kind] of [
  [ESNumber(), "unsupported"], [{}, "unsupported"], [ESNumber(4097), "budget"], [ESNumber(0xffffffff), "budget"]
] as [Any, string][]) test("unresolved or oversized length preserves its completed sibling: " + JSON.stringify(input), () => {
  const [done] = run(`
    let calls = 0;
    function size() { calls++; return flag ? input : 2; }
    const a = new Array(size());
    const proof = a.length === 2 && calls === 1;
  `, {flag:ESBoolean(), input});
  if (!isForkedCompletion(done)) throw Error("expected split");
  expect(done.consequent[0]).toMatchObject({type:"ExecutionBoundary", kind});
  expect(done.consequent[1].value.scope.calls).toMatchObject({value:1});
  expect(done.alternate[1].value.scope.proof).toMatchObject({value:true});
});
