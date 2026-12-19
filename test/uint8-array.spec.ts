import { evaluateCode, isForkedCompletion, nodeInitialExecutionContext } from "../src";
import { ESBoolean } from "../src/boolean/ESBoolean";
import { setVariablesInScope } from "../src/execution-context/ExecutionContext";
import { ownPropertyPresence } from "../src/execution-context/Heap";
import { prototypeOf } from "../src/Object/prototype";
import { resolveBoolean } from "../src/symbolic";
import { TESBoolean, Undefined, WithProperties } from "../src/types";
import { assertPinnedNode, compareModule } from "./commonjs/oracle";

beforeAll(assertPinnedNode);

for (const [name, source] of [
  ["inherited factory identity", `
    const C = Uint8Array;
    const key = "fr" + "om";
    module.exports = typeof C === "function" && typeof C[key] === "function" &&
      C !== C.from && C[key] === Uint8Array.from && key in C;
  `],
  ["argument effects before invalid calls", `
    let count = 0, errors = 0;
    const from = Uint8Array.from;
    try { Uint8Array(++count); } catch (e) { if (e instanceof TypeError) errors++; }
    try { new from(++count); } catch (e) { if (e instanceof TypeError) errors++; }
    module.exports = errors === 2 && count === 2;
  `],
  ["shadowing leaves the intrinsic alone", `
    const saved = Uint8Array.from;
    function check(Uint8Array) { return Uint8Array.from !== saved; }
    module.exports = check({from: function(){}}) && Uint8Array.from === saved;
  `]
]) test("Uint8Array " + name, () => {
  expect(compareModule(source).loaded).toMatchObject({ value: true });
});

test("the factory belongs to the shared typed array constructor", () => {
  const [, context] = evaluateCode("const C = Uint8Array;", nodeInitialExecutionContext);
  const constructor = context.value.scope.C as WithProperties;
  const parent = prototypeOf(constructor, context) as WithProperties;
  expect(ownPropertyPresence(constructor, "from", context).value).toBe(false);
  expect(ownPropertyPresence(parent, "from", context).value).toBe(true);
});

for (const source of [
  "new C(1)", "C.from([1])", "C.from.call(C, [])", "C.of", "C.prototype",
  "C.from.prototype", "C.from = 1", "C.from.x = 1", "delete C.from",
  "C.hasOwnProperty('from')", "Object.prototype.hasOwnProperty.call(C, 'from')",
  "Object.keys(C)", "Object.getOwnPropertyDescriptor(C, 'from')",
  "Object.defineProperty(C, 'from', {value: 1})", "Object.setPrototypeOf(C, function(){})",
  "Object.create(C).from = 1", "Object.create(C.from).x = 1",
  "function F(){} F.prototype = C; const x = new F(); x.from = 1",
  "function F(){} F.prototype = C.from; const x = new F(); x.x = 1"
]) test("Uint8Array partial model stops only the affected path for " + source, () => {
  const [result] = evaluateCode(`
    const C = Uint8Array;
    let proof = false;
    if (flag) { ${source}; }
    else proof = C.from === Uint8Array.from;
  `, setVariablesInScope(nodeInitialExecutionContext, { flag: ESBoolean() }));
  if (!isForkedCompletion(result)) throw Error("Expected a guarded completion");
  expect(result.consequent[0]).toMatchObject({ type: "ExecutionBoundary", kind: "unsupported" });
  expect(result.alternate[1].value.scope.proof).toMatchObject({ value: true });
});

test("Uint8Array.from equality tracks which factory was copied", () => {
  const source = `
    const other = function(){};
    const source = flag ? Uint8Array : { from: other };
    const saved = source.from;
    const same = saved === Uint8Array.from;
    const proof = flag ? same : !same && saved === other;
  `;
  for (const flag of [true, false]) {
    expect(compareModule("const flag=" + flag + ";" + source + "module.exports=proof;").loaded)
      .toMatchObject({ value: true });
  }
  const [done, context] = evaluateCode(source,
    setVariablesInScope(nodeInitialExecutionContext, { flag: ESBoolean() }));
  expect(done).toBe(Undefined);
  expect(resolveBoolean(context.value.scope.same as TESBoolean)).toBeUndefined();
  expect(context.value.scope.proof).toMatchObject({ value: true });
});

for (const operation of ["new Uint8Array(++n)", "Uint8Array.from([++n])"]) {
  test("retain arguments before stopping " + operation, () => {
    const [result] = evaluateCode("let n=0; if(flag) {" + operation + ";} else n=2;",
      setVariablesInScope(nodeInitialExecutionContext, { flag: ESBoolean() }));
    if (!isForkedCompletion(result)) throw Error("Expected guarded argument evaluation");
    expect(result.consequent[0]).toMatchObject({ kind: "unsupported" });
    expect(result.consequent[1].value.scope.n).toMatchObject({ value: 1 });
    expect(result.alternate[1].value.scope.n).toMatchObject({ value: 2 });
  });
}

test("reflecting the typed array constructor preserves the inherited factory",()=>{
  const source=`
    const C=Uint8Array, parent=Reflect.getPrototypeOf(C);
    module.exports=typeof parent==="function" && parent!==C && parent!==Function.prototype &&
      Object.getPrototypeOf(C)===parent && parent.from===C.from &&
      Object.getPrototypeOf(parent)===Function.prototype &&
      Reflect.getPrototypeOf(parent.from)===Function.prototype;
  `;
  expect(compareModule(source).loaded).toMatchObject({value:true});
});

for(const action of ["parent()","new parent()","parent.from=[]","parent.prototype","parent.of","Object.keys(parent)"]){
  test("reflecting Uint8Array does not authorize "+action,()=>{
    const [done]=evaluateCode(`
      const parent=Object.getPrototypeOf(Uint8Array);
      let proof=false;
      if(flag){${action};}else proof=parent.from===Uint8Array.from;
    `,setVariablesInScope(nodeInitialExecutionContext,{flag:ESBoolean()}));
    if(!isForkedCompletion(done))throw Error("Expected a guarded typed array operation");
    expect(done.consequent[0]).toMatchObject({kind:"unsupported"});
    expect(done.alternate[1].value.scope.proof).toMatchObject({value:true});
  });
}
