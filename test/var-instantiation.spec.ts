import { ESTree } from "cherow";
import { evaluateCode, isForkedCompletion, nodeInitialExecutionContext } from "../src";
import { ESBoolean } from "../src/boolean/ESBoolean";
import { enterEnvironment, setVariablesInScope } from "../src/execution-context/ExecutionContext";
import { instantiateDeclarations } from "../src/Function/instantiate";
import { parseECMACompliant } from "../src/parseECMACompliant";
import { ESNumber, Undefined } from "../src/types";
import { assertPinnedNode, compareModule } from "./commonjs/oracle";

beforeAll(assertPinnedNode);
const statements = (source: string) => parseECMACompliant(source).body as ESTree.Statement[];

test("hoisting many names copies the environment store once and preserves older records", () => {
  const parent = enterEnvironment(nodeInitialExecutionContext, "function");
  const target = parent.value.environment;
  const initial = setVariablesInScope(parent, { existing: ESNumber(7) });
  const old = initial.value.environments;
  const body = statements("var existing, z, y; if (false) { var x, y; } var a, b, c;");
  // Count iterations of stores containing this one private environment.
  // Restore the native method before performing any assertions.
  const iterate = Map.prototype[Symbol.iterator];
  let copies = 0;
  function instantiate() {
    Map.prototype[Symbol.iterator] = function(this: Map<any, any>) {
      if (this.has(target)) copies++;
      return iterate.call(this);
    };
    try { return instantiateDeclarations(body, initial, true); }
    finally { Map.prototype[Symbol.iterator] = iterate; }
  }
  const after = instantiate();
  expect(copies).toBe(1);
  const updated = after.value.environments;
  expect(updated).not.toBe(old);
  expect(updated.get(target.parent!)).toBe(old.get(target.parent!));
  const record = updated.get(target)!;
  expect(record).not.toBe(old.get(target));
  expect(record.get("existing")).toBe(old.get(target)!.get("existing"));
  expect(Array.from(old.get(target)!.keys())).toEqual(["existing"]);
  expect(Array.from(record.keys())).toEqual(["existing","z","y","x","a","b","c"]);
  expect(record.get("x")).toEqual({kind:"var", mutable:true, initialized:true, value:Undefined});
  expect(record.get("x")).not.toBe(record.get("y"));
  expect(instantiateDeclarations(body, after, true).value.environments).toBe(updated);
});

test("the declaration target can differ from the current lexical environment", () => {
  const target = enterEnvironment(nodeInitialExecutionContext, "function");
  const block = enterEnvironment(target, "block");
  const local = setVariablesInScope(block, { first: ESNumber(5) });
  const result = instantiateDeclarations(statements("var first, second;"), local, true, target.value.environment);
  expect(result.value.environment).toBe(block.value.environment);
  expect(result.value.environments.get(block.value.environment)).toBe(local.value.environments.get(block.value.environment));
  expect(result.value.environments.get(target.value.environment)!.get("first")!.value).toBe(Undefined);
  expect(result.value.scope.first).toMatchObject({value:5});
  expect(result.value.scope.second).toBe(Undefined);
  expect(local.value.scope.second).toBeUndefined();
});

for (const source of [
  'function f(a) { var a, x, y; return a===7 && x===undefined && y===undefined; } module.exports=f(7);',
  'function f() { var arguments, other; return arguments[0]===42 && other===undefined; } module.exports=f(42);',
  'function f(x=4) { var x, later; return x===4 && later===undefined; } module.exports=f();',
  'function f() { var g, h; return g; function g(){return h;} } const get=f();module.exports=get()===undefined;',
  'function f(){var a=1; eval("var a,b,c=2;");return a===1&&b===undefined&&c===2;}module.exports=f();',
  'function f(){try{var a=1,b=fail(),c=3;}catch(e){return a===1&&b===undefined&&c===undefined&&e===42;}function fail(){throw 42;}}module.exports=f();',
  'function f(){var x=2,y;function nested(){var z=3;}return typeof z==="undefined"&&x===2&&y===undefined;}module.exports=f();'
]) test("variable instantiation matches Node: " + source, () => {
  expect(compareModule(source).loaded).toMatchObject({value:true});
});

test("an unsupported initializer sees every hoisted binding and retains the completed sibling", () => {
  const initial = setVariablesInScope(nodeInitialExecutionContext, { flag: ESBoolean() });
  const [done] = evaluateCode('var a=1,b=flag?"x".repeat(2):4,c=7;', initial);
  if (!isForkedCompletion(done)) throw Error("expected a partial result");
  expect(done.consequent[0]).toMatchObject({kind:"unsupported"});
  expect(done.consequent[1].value.scope.a).toMatchObject({value:1});
  expect(done.consequent[1].value.scope.b).toBe(Undefined);
  expect(done.consequent[1].value.scope.c).toBe(Undefined);
  expect(done.alternate[1].value.scope.b).toMatchObject({value:4});
  expect(done.alternate[1].value.scope.c).toMatchObject({value:7});
  expect(initial.value.scope.a).toBeUndefined();
});
