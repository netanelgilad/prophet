import { evaluateCode, isForkedCompletion, nodeInitialExecutionContext } from "../src";
import { ESBoolean } from "../src/boolean/ESBoolean";
import { setVariablesInScope } from "../src/execution-context/ExecutionContext";
import { ESObject } from "../src/Object";
import { resolveBoolean } from "../src/symbolic";
import { TESBoolean, Undefined } from "../src/types";
import { assertPinnedNode, compareModule } from "./commonjs/oracle";

beforeAll(assertPinnedNode);

for (const name of ["WeakMap", "WeakSet", "WeakRef"]) {
  const key = name === "WeakRef" ? "deref" : "has";
  test(name + " probe keeps constructor and method identities and checks the receiver first", () => {
    expect(compareModule(`
      const C=${name}, p=typeof C==="function" && C.prototype;
      const method=p ? p.${key} : null;
      let calls=0, caught=0;
      const arg={toString(){calls++;return "key";}};
      try{ C(arg); }catch(e){ if(e instanceof TypeError)caught++; }
      try{ p.${key}(arg); }catch(e){ if(e instanceof TypeError)caught++; }
      try{ method.call({},method); }catch(e){ if(e instanceof TypeError)caught++; }
      try{ method.apply(null,[arg]); }catch(e){ if(e instanceof TypeError)caught++; }
      try{ method.call(1,arg); }catch(e){ if(e instanceof TypeError)caught++; }
      try{ new method(arg); }catch(e){ if(e instanceof TypeError)caught++; }
      module.exports=calls===0 && caught===6 && p.constructor===C && C.name==="${name}" &&
        C.length===${name === "WeakRef" ? 1 : 0} && typeof method==="function" &&
        C.prototype.${key}===method && method.name==="${key}" && method.length===${key === "has" ? 1 : 0};
    `).loaded).toMatchObject({ value: true });
  });

  for (const operation of [
    "new C(argument())", "p.size", "Object.getOwnPropertyDescriptor(p,'size')", "p.forEach",
    "p." + key + "=null", "delete p." + key, "method.name='changed'", "method.apply=null",
    "C.prototype={}", "Object.keys(p)", "Object.defineProperty(p,'x',{value:1})",
    "F.prototype=p; new F()", "method.call(partial)", "method.call(opaque)"
  ]) test(name + " retains the supported sibling beside " + operation, () => {
    const partial = Object.assign(ESObject(), { hostSlots: { unknown: {} } });
    const [done] = evaluateCode(`
      const C=${name}, p=C.prototype, method=p.${key};
      let calls=0, caught=false;
      function F(){calls+=10;}
      function argument(){calls++;return {};}
      if(flag){try{${operation};}catch(e){caught=true;}}
      const proof=!caught && calls===0 && p.${key}===method;
    `, setVariablesInScope(nodeInitialExecutionContext, { flag: ESBoolean(), opaque: {}, partial }));
    if (!isForkedCompletion(done)) throw Error("Expected an unsupported branch");
    expect(done.consequent[0]).toMatchObject({ kind: "unsupported" });
    expect(done.consequent[1].value.scope.calls).toMatchObject({ value: operation.startsWith("new C") ? 1 : 0 });
    expect(done.consequent[1].value.scope.caught).toMatchObject({ value: false });
    expect(done.alternate[1].value.scope.proof).toMatchObject({ value: true });
  });
}

test("shared method names retain distinct symbolic identities", () => {
  const source = `
    const p=flag?WeakMap.prototype:WeakSet.prototype;
    const method=p.has;
    const observed=method===WeakMap.prototype.has;
    let caught=false;
    try{method.call(WeakRef.prototype,method);}catch(e){caught=e instanceof TypeError;}
    const proof=caught && method!==WeakRef.prototype.deref &&
      (flag?observed && p.constructor===WeakMap:
        !observed && method===WeakSet.prototype.has && p.constructor===WeakSet);
  `;
  for (const flag of [false, true]) {
    expect(compareModule("const flag=" + flag + ";" + source + "module.exports=proof;").loaded).toMatchObject({ value: true });
  }
  const [done, after] = evaluateCode(source, setVariablesInScope(nodeInitialExecutionContext, { flag: ESBoolean() }));
  expect(done).toBe(Undefined);
  expect(after.value.scope.proof).toMatchObject({ value: true });
  expect(resolveBoolean(after.value.scope.observed as TESBoolean)).toBeUndefined();
});

test("only a proven incompatible receiver gives guest code a catchable exception", () => {
  const [done] = evaluateCode(`
    const has=WeakMap.prototype.has;
    let caught=false;
    try{has.call(flag?opaque:{},has);}catch(e){caught=e instanceof TypeError;}
  `, setVariablesInScope(nodeInitialExecutionContext, { flag: ESBoolean(), opaque: {} }));
  if (!isForkedCompletion(done)) throw Error("Expected conditional receiver boundary");
  expect(done.consequent[0]).toMatchObject({ kind: "unsupported" });
  expect(done.consequent[1].value.scope.caught).toMatchObject({ value: false });
  expect(done.alternate[0]).toBe(Undefined);
  expect(done.alternate[1].value.scope.caught).toMatchObject({ value: true });
});
