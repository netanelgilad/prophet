import { evaluateCode, isForkedCompletion, nodeInitialExecutionContext } from "../src";
import { ESBoolean } from "../src/boolean/ESBoolean";
import { setVariablesInScope } from "../src/execution-context/ExecutionContext";
import { resolveBoolean } from "../src/symbolic";
import { TESBoolean, Undefined } from "../src/types";
import { assertPinnedNode, compareModule } from "./commonjs/oracle";

beforeAll(assertPinnedNode);

const cases: [string, string[]][] = [
  ["Promise", ["new C(function executor(){ n++; })", "C.resolve", "C.reject", "p.then", "p.catch"]],
  ["DataView", ["new C(buffer, ++n)", "p.buffer", "p.byteOffset", "p.getInt8", "p.setUint8"]],
  ["SharedArrayBuffer", ["new C(0, {maxByteLength: ++n})", "p.byteLength", "p.slice", "p.growable", "p.grow"]],
  ["FinalizationRegistry", ["new C(function cleanup(){ n++; })", "p.register", "p.unregister"]]
];

for (const [name, operations] of cases) {
  test(name + " exposes a distinct constructor, prototype and metadata", () => {
    expect(compareModule(`
      const C = typeof ${name} === "undefined" ? undefined : ${name};
      const p = C.prototype;
      module.exports = typeof C === "function" && C.name === "${name}" && C.length === 1 &&
        C !== ArrayBuffer && p !== ArrayBuffer.prototype && p.constructor === C &&
        Object.getPrototypeOf(C) === Function.prototype && Reflect.getPrototypeOf(p) === Object.prototype &&
        C instanceof Function && !(p instanceof C) && !({} instanceof C);
    `).loaded).toMatchObject({value: true});
  });

  test(name + " requires new after evaluating arguments and before any conversions", () => {
    expect(compareModule(`
      const C = ${name};
      let n = 0, count = 0;
      function read() { n++; return { valueOf() { n += 10; return 0; } }; }
      function fail() { throw "argument"; }
      try { C(read()); } catch (e) { if (e instanceof TypeError) count++; }
      try { C.call(null, read()); } catch (e) { if (e instanceof TypeError) count++; }
      try { Reflect.apply(C, null, [read()]); } catch (e) { if (e instanceof TypeError) count++; }
      try { new C(read(), fail()); } catch (e) { if (e === "argument") count++; }
      module.exports = n === 4 && count === 4;
    `).loaded).toMatchObject({value: true});
  });

  test(name + " retains prototype identity across a symbolic constructor choice", () => {
    const [done, ctx] = evaluateCode(`
      const C = selected ? ${name} : ArrayBuffer;
      const same = C.prototype.constructor === ${name};
      const proof = selected ? same : !same && C === ArrayBuffer;
    `, setVariablesInScope(nodeInitialExecutionContext, {selected: ESBoolean()}));
    expect(done).toBe(Undefined);
    expect(ctx.value.scope.proof).toMatchObject({value: true});
    expect(resolveBoolean(ctx.value.scope.same as TESBoolean)).toBeUndefined();
  });

  for (const operation of [
    ...operations, "new C(++n)", "new C()", "new C(buffer)", "C.extra", "C.extra = 1",
    "C.name = 1", "C.length = 1", "C.prototype = {}", "p.constructor = 1", "C.call = 1",
    "Object.keys(C)", "Object.getOwnPropertyDescriptor(p, 'constructor')", "Object.create(p)",
    "Object.prototype.toString.call(p)", "p[Symbol.toStringTag]", "Object.setPrototypeOf(C, null)"
  ]) test(name + " leaves only the selected branch unsupported for " + operation, () => {
    const [done] = evaluateCode(`
      const C = ${name}, p = C.prototype;
      let n = 0;
      const buffer = { valueOf() { n += 10; return 1; } };
      if (selected) { try { ${operation}; n = 2; } catch (e) { n = 3; } }
      else if (p.constructor === C) n = 4;
    `, setVariablesInScope(nodeInitialExecutionContext, {selected: ESBoolean()}));
    if (!isForkedCompletion(done)) throw Error("Expected a guarded boundary");
    expect(done.consequent[0]).toMatchObject({type: "ExecutionBoundary", kind: "unsupported"});
    expect(done.consequent[1].value.scope.n).toMatchObject({value: operation.includes("++n") ? 1 : 0});
    expect(done.alternate[0]).toBe(Undefined);
    expect(done.alternate[1].value.scope.n).toMatchObject({value: 4});
  });
}

test("Proxy has no prototype property and requires new", () => {
  const source = `
    let count=0, n=0;
    const P=Proxy;
    try { P(++n, {}); } catch(e) { if(e instanceof TypeError) count++; }
    try { P.call(null, {}, ++n); } catch(e) { if(e instanceof TypeError) count++; }
    module.exports=typeof P==="function" && P!==Promise && P.name==="Proxy" && P.length===2 &&
      P.prototype===undefined && Object.getPrototypeOf(P)===Function.prototype &&
      P instanceof Function && count===2 && n===2;
  `;
  expect(compareModule(source).loaded).toMatchObject({value:true});
});

for(const expression of ["new Proxy({}, {})", "new Proxy(null, {})", "Proxy.revocable",
  "Proxy.prototype={}", "Proxy.extra", "Proxy.name=1", "Proxy.length=1", "Object.keys(Proxy)"]) {
  test("Proxy keeps the sibling when encountering "+expression,()=>{
    const [done] = evaluateCode(`
      let ok=false;
      if(flag){ ${expression}; }else ok=Proxy.prototype===undefined;
    `,setVariablesInScope(nodeInitialExecutionContext,{flag:ESBoolean()}));
    if(!isForkedCompletion(done)) throw Error("Expected a guarded branch");
    expect(done.consequent[0]).toMatchObject({kind:"unsupported"});
    expect(done.alternate[1].value.scope.ok).toMatchObject({value:true});
  });
}
