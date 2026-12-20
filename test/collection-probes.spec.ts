import { evaluateCode, isForkedCompletion, nodeInitialExecutionContext } from "../src";
import { ESBoolean } from "../src/boolean/ESBoolean";
import { setVariablesInScope } from "../src/execution-context/ExecutionContext";
import { ESObject } from "../src/Object";
import { resolveBoolean } from "../src/symbolic";
import { TESBoolean, Undefined } from "../src/types";
import { assertPinnedNode, compareModule } from "./commonjs/oracle";

beforeAll(assertPinnedNode);

for (const name of ["Map", "Set"]) {
  test(name + " feature probes keep stable methods and fresh accessor descriptors", () => {
    expect(compareModule(`
      const C=${name}, p=typeof C==="function" && C.prototype;
      const read=Object.getOwnPropertyDescriptor;
      const first=p && read(p,"size");
      const get=first && typeof first.get==="function" ? first.get : null;
      const each=p && p.forEach;
      let calls=0;
      const second=read(p,{toString(){calls++;return "size";}});
      first.get=null;
      module.exports=C.length===0 && C.name==="${name}" && p.constructor===C &&
        get===second.get && second!==first && calls===1 && get.name==="get size" && get.length===0 &&
        "set" in second && second.set===undefined && !("value" in second) && !("writable" in second) &&
        !second.enumerable && second.configurable && Object.keys(second).join()==="get,set,enumerable,configurable" &&
        typeof each==="function" && each===C.prototype.forEach && each.name==="forEach" && each.length===1;
    `).loaded).toMatchObject({ value: true });
  });

  test(name + " call and incompatible receivers throw before callback invocation", () => {
    expect(compareModule(`
      const C=${name}, p=C.prototype, get=Object.getOwnPropertyDescriptor(p,"size").get;
      let caught=0;
      try{ C(); }catch(e){ if(e instanceof TypeError)caught++; }
      try{ p.size; }catch(e){ if(e instanceof TypeError)caught++; }
      try{ get.call({}); }catch(e){ if(e instanceof TypeError)caught++; }
      try{ get.call(null); }catch(e){ if(e instanceof TypeError)caught++; }
      try{ p.forEach(function(){caught=-100;}); }catch(e){ if(e instanceof TypeError)caught++; }
      try{ new get(); }catch(e){ if(e instanceof TypeError)caught++; }
      module.exports=caught===6;
    `).loaded).toMatchObject({ value: true });
  });
}

test("conditional probes preserve identity across aliases without conflating collections", () => {
  const source = `
    const p=flag?Map.prototype:Set.prototype;
    const read=Object.getOwnPropertyDescriptor;
    const m=read(Map.prototype,"size").get,s=read(Set.prototype,"size").get;
    const chosen=read(p,"size").get;
    const observed=chosen===m;
    const proof=m!==s && Map.prototype.forEach!==Set.prototype.forEach &&
      (flag?observed && p.constructor===Map:!observed && chosen===s && p.constructor===Set);
  `;
  for (const flag of [false, true]) {
    expect(compareModule("const flag=" + flag + ";" + source + "module.exports=proof;").loaded).toMatchObject({ value: true });
  }
  const [done, after] = evaluateCode(source, setVariablesInScope(nodeInitialExecutionContext, { flag: ESBoolean() }));
  expect(done).toBe(Undefined);
  expect(after.value.scope.proof).toMatchObject({ value: true });
  expect(resolveBoolean(after.value.scope.observed as TESBoolean)).toBeUndefined();
});

for (const operation of [
  "new Map([1])", "new Set([])", "Map.prototype.clear", "Set.prototype.add", "Map.prototype.constructor=4",
  "Map.prototype.forEach=1", "Set.prototype.size=1", "Map.prototype={}", "Set.name='bad'",
  "get.length=2", "get.call=null", "Map.prototype.forEach.apply=null",
  "Object.defineProperty(Map.prototype,'size',{value:0})", "delete Set.prototype.size",
  "Object.create(Set.prototype)", "Object.setPrototypeOf({},Map.prototype)",
  "Object.keys(Map.prototype)", "read(Map.prototype,'clear')", "read(Set,'size')",
  "get.call(partial)", "read(partial,'size')", "get.call(opaque)", "Map.prototype.forEach.call(opaque,callback)",
  "F.prototype=Map.prototype; const x=new F(); x.size=2",
  "F.prototype=Set; const x=new F(); x.prototype=2",
  "F.prototype=get; const x=new F(); x.length=2"
]) test("unmodeled path retains sibling for " + operation, () => {
  const partial = Object.assign(ESObject(), { unmodeledPropertyReads: ["size"] });
  const [done] = evaluateCode(`
    const read=Object.getOwnPropertyDescriptor,get=read(Set.prototype,"size").get;
    let calls=0;
    function F(){calls++;}
    function callback(){calls++;}
    if(flag){${operation};}
    const proof=calls===0 && read(Set.prototype,"size").get===get;
  `, setVariablesInScope(nodeInitialExecutionContext, { flag: ESBoolean(), opaque: {}, partial }));
  if (!isForkedCompletion(done)) throw Error("Expected guarded result");
  expect(done.consequent[0]).toMatchObject({ kind: "unsupported" });
  expect(done.consequent[1].value.scope.calls).toMatchObject({ value: 0 });
  expect(done.alternate[1].value.scope.proof).toMatchObject({ value: true });
});
