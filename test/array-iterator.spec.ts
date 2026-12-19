import { evaluateCode, isForkedCompletion, nodeInitialExecutionContext } from "../src";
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
