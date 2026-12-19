import { evaluateCode, isForkedCompletion, nodeInitialExecutionContext } from "../src";
import { writeFunctionPrototype } from "../src/execution-context/Heap";
import { ESObject } from "../src/Object";
import { Array as ESArray, getArrayPrototype } from "../src/array/Array";
import { getObjectPrototype } from "../src/Object/prototype";
import { opaqueReference } from "../src/execution-context/opaque-reference";
import { ESBoolean } from "../src/boolean/ESBoolean";
import { setVariablesInScope } from "../src/execution-context/ExecutionContext";
import { assertPinnedNode, compareModule } from "./commonjs/oracle";

beforeAll(assertPinnedNode);

test("array values and the iterator symbol share a method and allocate distinct iterators", () => {
  const source = `
    const a=[1,2], k=Symbol.iterator, f=a[k], p=Object.getPrototypeOf;
    const first=a[k](), second=a.values(), third=f.call([]);
    module.exports=f===Array.prototype.values && Array.prototype[k]===f &&
      f.name==="values" && f.length===0 && first!==second && second!==third &&
      p(first)===p(second) && p(second)===p(third) && p(first)!==Object.prototype &&
      p(p(first))!==Object.prototype && p(p(p(first)))===Object.prototype;
  `;
  expect(compareModule(source).loaded).toMatchObject({value:true});
});

test("computed reads and calls evaluate the receiver and key once in order", () => {
  const source = `
    let n=0;
    function receiver(){n=n*10+1;return [];}
    function key(){n=n*10+2;return Symbol.iterator;}
    const saved=receiver()[key()];
    const iterator=receiver()[key()](n=n*10+3);
    module.exports=n===12123 && typeof iterator==="object" && saved===Array.prototype.values;
  `;
  expect(compareModule(source).loaded).toMatchObject({value:true});
});

for (const operation of [
  "a[Symbol('Symbol.iterator')]", "a[Symbol.toStringTag]", "a[Symbol.iterator]=1",
  "a.values.call=1", "a.values.apply=1", "a.values.prototype=1", "a.values.constructor=1",
  "a[Symbol.iterator]().next()", "({})[Symbol.iterator]", "a.values.call({})"
]) test("an unsupported iterator operation keeps its successful sibling " + operation, () => {
  const [result] = evaluateCode(`
    const a=[];
    let proof=false;
    if(flag){${operation};}else proof=a[Symbol.iterator]===a.values;
  `, setVariablesInScope(nodeInitialExecutionContext, {flag:ESBoolean()}));
  if (!isForkedCompletion(result)) throw Error("Expected a guarded completion");
  expect(result.consequent[0]).toMatchObject({type:"ExecutionBoundary",kind:"unsupported"});
  expect(result.alternate[1].value.scope.proof).toMatchObject({value:true});
});

for (const [title, input] of [
  ["opaque reference", opaqueReference(ESArray([]))],
  ["host storage", Object.assign(ESArray([]), {ownPropertyModel:"host-data"})],
  ["host slots", Object.assign(ESArray([]), {hostSlots:{}})],
  ["unknown prototype", Object.assign(ESArray([]), {modeledPrototype:false})]
] as [string, object][]) test("iterator lookup cannot assume an ordinary array for " + title, () => {
  const [done] = evaluateCode("const a=flag?input:[];const proof=a[Symbol.iterator]===Array.prototype.values;",
    setVariablesInScope(nodeInitialExecutionContext, {input, flag:ESBoolean()}));
  if (!isForkedCompletion(done)) throw Error("Expected a guarded completion");
  expect(done.consequent[0]).toMatchObject({kind:"unsupported"});
  expect(done.alternate[1].value.scope.proof).toMatchObject({value:true});
});

for (const target of [getArrayPrototype(), getObjectPrototype()]) {
  test("iterator lookup checks symbol overrides on " + target.type + " prototype", () => {
    const saved = target.wellKnownSymbols;
    try {
      target.wellKnownSymbols = new Map([[{}, {}]]);
      const [done] = evaluateCode("const f=Array.prototype[Symbol.iterator];", nodeInitialExecutionContext);
      expect(done).toMatchObject({kind:"unsupported"});
    } finally {
      if (saved) target.wellKnownSymbols = saved;
      else delete target.wellKnownSymbols;
    }
  });
}

test("iterator reads respect path-local array prototype changes", () => {
  const input = ESArray([]);
  const initial = writeFunctionPrototype(input, ESObject(), nodeInitialExecutionContext);
  const [done] = evaluateCode("const a=flag?input:[];const proof=a[Symbol.iterator]===Array.prototype.values;",
    setVariablesInScope(initial, {input, flag:ESBoolean()}));
  if (!isForkedCompletion(done)) throw Error("Expected a guarded completion");
  expect(done.consequent[0]).toMatchObject({kind:"unsupported"});
  expect(done.alternate[1].value.scope.proof).toMatchObject({value:true});
});
