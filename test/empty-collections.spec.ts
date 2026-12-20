import { evaluateCode, isForkedCompletion, nodeInitialExecutionContext } from "../src";
import { ESBoolean } from "../src/boolean/ESBoolean";
import { setVariablesInScope } from "../src/execution-context/ExecutionContext";
import { opaqueReference } from "../src/execution-context/opaque-reference";
import { ESObject } from "../src/Object";
import { assertPinnedNode, compareModule } from "./commonjs/oracle";

beforeAll(assertPinnedNode);

for (const name of ["Map", "Set"]) {
  const other = name === "Map" ? "Set" : "Map";
  const alias = name === "Map" ? "entries" : "values";
  test(name + " fresh empty instances and branded size getter", () => {
    expect(compareModule(`
      const C=${name},p=C.prototype,read=Object.getOwnPropertyDescriptor(p,"size").get;
      let n=0;
      const a=new C(), b=new C(null, ++n), c=new C(undefined);
      module.exports=n===1 && a!==b && b!==c && a instanceof C && !(a instanceof ${other}) &&
        a.constructor===C && Object.getPrototypeOf(a)===p && Object.getPrototypeOf(p)===Object.prototype &&
        a.size===0 && b.size===0 && read.call(c)===0 && a.forEach===p.forEach;
    `).loaded).toMatchObject({value:true});
  });

  test(name + " iterator aliases, fresh identity and prototype chain", () => {
    expect(compareModule(`
      const C=${name},p=C.prototype,a=new C(), k=Symbol.iterator, proto=Object.getPrototypeOf;
      const first=a[k](), second=p.${alias}.call(a), common=proto(proto(first));
      module.exports=a[k]===p.${alias} && p[k]===a.${alias} && a.keys===p.keys &&
        (a.keys===a.values)===${name === "Set"} && a.entries!==a.values &&
        a.keys.name==="${name === "Set" ? "values" : "keys"}" && a.entries.length===0 &&
        first!==second && proto(first)===proto(second) && proto(first)===proto(a.keys()) &&
        proto(first)===proto(a.values()) && proto(first)!==proto(new ${other}()[k]()) &&
        common===proto(proto([][k]())) && proto(common)===Object.prototype;
    `).loaded).toMatchObject({value:true});
  });

  test(name + " rejects mismatched brands before running callbacks", () => {
    expect(compareModule(`
      const p=${name}.prototype, wrong=new ${other}(), get=Object.getOwnPropertyDescriptor(p,"size").get;
      let n=0;
      try { get.call(wrong); } catch(e){if(e instanceof TypeError)n++;}
      try { p.forEach.call(wrong,function(){n=-20;}); } catch(e){if(e instanceof TypeError)n++;}
      try { p[Symbol.iterator](); } catch(e){if(e instanceof TypeError)n++;}
      try { p.entries.call(wrong); } catch(e){if(e instanceof TypeError)n++;}
      try { p.keys.call({}); } catch(e){if(e instanceof TypeError)n++;}
      try { new p.values(); } catch(e){if(e instanceof TypeError)n++;}
      module.exports=n===6;
    `).loaded).toMatchObject({value:true});
  });
}

test("conditional empty collections preserve method, receiver and iterator correlations", () => {
  const [,ctx]=evaluateCode(`
    const x=flag?new Map():new Set(null);
    const k=Symbol.iterator,p=Object.getPrototypeOf;
    const method=x[k], it=x[k]();
    const proof=x.size===0 && (flag ?
      method===Map.prototype.entries && p(it)===p(new Map().values()) :
      method===Set.prototype.values && p(it)===p(new Set().keys()));
  `,setVariablesInScope(nodeInitialExecutionContext,{flag:ESBoolean()}));
  expect(ctx.value.scope.proof).toMatchObject({value:true});
});

for (const op of [
  "new Map([])", "new Set(input)", "m.set('k',1)", "s.add(1)", "m.get(0)", "s.has(0)",
  "m.size=1", "m.keys=1", "s[Symbol.iterator]=1", "m[Symbol('Symbol.iterator')]",
  "m.forEach(function(){})", "m.values().next()", "s.entries().next=1", "Map.prototype.keys=1",
  "Set.prototype.values.call=1", "Object.defineProperty(m,'size',{value:1})",
  "Object.setPrototypeOf(m,{})", "Object.keys(s)", "Object.prototype.toString.call(m)",
  "Map.prototype.entries.call(input)", "Object.getOwnPropertyDescriptor(Set.prototype,'size').get.call(input)",
  "function F(){} F.prototype=m;const x=new F();x.size=2", "Array.prototype.values.call(s)"
]) test("unmodeled operations retain the completed sibling for "+op,()=>{
  const [done]=evaluateCode(`
    const m=new Map(),s=new Set();let ok=false;
    if(flag){${op};}else ok=m.size===0 && s[Symbol.iterator]===Set.prototype.values;
  `,setVariablesInScope(nodeInitialExecutionContext,{flag:ESBoolean(),input:opaqueReference(ESObject())}));
  if(!isForkedCompletion(done)) throw Error("Expected a guarded completion");
  expect(done.consequent[0]).toMatchObject({kind:"unsupported"});
  expect(done.alternate[1].value.scope.ok).toMatchObject({value:true});
});

test("only the selected initializer requires iteration",()=>{
  const [done]=evaluateCode(`
    let n=0;
    const m=new Map(flag?[]:null,++n);
    const proof=n===1 && m.size===0;
  `,setVariablesInScope(nodeInitialExecutionContext,{flag:ESBoolean()}));
  if(!isForkedCompletion(done)) throw Error("Expected a guarded completion");
  expect(done.consequent[0]).toMatchObject({kind:"unsupported"});
  expect(done.consequent[1].value.scope.n).toMatchObject({value:1});
  expect(done.alternate[1].value.scope.proof).toMatchObject({value:true});
});

test("copying a collection model does not copy its internal slots",()=>{
  const [,created]=evaluateCode("const real=new Map();",nodeInitialExecutionContext);
  const copy=Object.assign({},created.value.scope.real,{id:{}});
  const [done]=evaluateCode("const x=flag?copy:real;const proof=x.size===0;",
    setVariablesInScope(created,{flag:ESBoolean(),copy}));
  if(!isForkedCompletion(done)) throw Error("Expected a guarded completion");
  expect(done.consequent[0]).toMatchObject({kind:"unsupported"});
  expect(done.alternate[1].value.scope.proof).toMatchObject({value:true});
});
