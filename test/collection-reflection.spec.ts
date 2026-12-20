import { ESString } from "../src/string/String";
import { evaluateCode, isForkedCompletion, nodeInitialExecutionContext } from "../src";
import { ESBoolean } from "../src/boolean/ESBoolean";
import { setVariablesInScope } from "../src/execution-context/ExecutionContext";
import { Undefined } from "../src/types";
import { assertPinnedNode, compareModule } from "./commonjs/oracle";

beforeAll(assertPinnedNode);

for (const [name,method] of [["Map","entries"],["Set","values"],["WeakMap","has"],["WeakSet","has"],["WeakRef","deref"]]) {
  test(name+" prototype ownership and method descriptors retain identities",()=>{
    expect(compareModule(`
      const C=${name}, p=C.prototype, key="${method}";
      const own=Object.prototype.hasOwnProperty, read=Object.getOwnPropertyDescriptor;
      const a=read(C,"prototype"), b=read(p,key);
      const before=b.value;
      b.value=0;
      module.exports=own.call(C,"prototype") && a.value===p && !a.writable &&
        !a.enumerable && !a.configurable && own.call(p,key) && key in p &&
        b.writable && !b.enumerable && b.configurable &&
        before===p[key] && read(p,key).value===before &&
        read(p,"constructor").value===C && read(p,"constructor").writable;
    `).loaded).toMatchObject({value:true});
  });
}

test("size accessor reflection checks inherited properties without invoking the getter",()=>{
  expect(compareModule(`
    const p=Map.prototype, getter=Object.getOwnPropertyDescriptor(p,"size").get;
    const own=Object.prototype.hasOwnProperty;
    const initial="size" in p && own.call(p,"size") &&
      !("originalValue" in getter) && !("differentName" in getter);
    Function.prototype.originalValue=0;
    module.exports=initial && "originalValue" in getter && !own.call(getter,"originalValue");
  `).loaded).toMatchObject({value:true});
});

test("conditional method lookup retains constructor relationships",()=>{
  const [result,ctx]=evaluateCode(`
    const C=flag?Map:Set;
    const p=Object.getOwnPropertyDescriptor(C,"prototype").value;
    const method=Object.getOwnPropertyDescriptor(p,"values").value;
    const proof=method===C.prototype.values && p.constructor===C;
    const uncertain=method===Map.prototype.values;
  `,setVariablesInScope(nodeInitialExecutionContext,{flag:ESBoolean()}));
  expect((result as any).kind).toBeUndefined();
  expect(result).toBe(Undefined);
  expect(ctx.value.scope.proof).toMatchObject({value:true});
  expect(ctx.value.scope.uncertain).toMatchObject({value:undefined});
});

for(const code of [
  'Object.keys(Map.prototype)', 'Object.getOwnPropertyDescriptor(Map.prototype,"unknown")',
  '"other" in Set.prototype', 'Object.prototype.hasOwnProperty.call(Map,"unknown")',
  'Object.defineProperty(Map.prototype,"entries",{value:3})', 'Map.prototype.entries=1'
]) test("unsupported collection reflection remains explicit for "+code,()=>{
  const [result]=evaluateCode(code,nodeInitialExecutionContext);
  expect((result as any).kind).toBe("unsupported");
});

test("read methods through descriptors and call them on a branded collection",()=>{
  expect(compareModule(`
    const p=Map.prototype, map=new Map(), read=Object.getOwnPropertyDescriptor;
    const get=read(p,"get"), set=read(p,"set"), size=read(p,"size").get;
    const key={};
    set.value.call(map,key,31);
    module.exports=get.value===p.get && get.writable && get.configurable && !get.enumerable &&
      size.call(map)===1 && get.value.call(map,key)===31 &&
      read(p,"has").value.call(map,key) && read(p,"delete").value.call(map,key) && size.call(map)===0;
  `).loaded).toMatchObject({value:true});
});

test("an unknown ownership key preserves conversion effects and a completed sibling",()=>{
  const [done]=evaluateCode(`
    const getter=Object.getOwnPropertyDescriptor(Map.prototype,"size").get;
    let n=0;
    if (flag) {
      Object.prototype.hasOwnProperty.call(getter,{toString(){n++;return open;}});
    } else {
      n=Object.getOwnPropertyDescriptor(getter,"length").value+2;
    }
  `,setVariablesInScope(nodeInitialExecutionContext,{flag:ESBoolean(),open:ESString()}));
  if(!isForkedCompletion(done))throw Error("Expected two ownership outcomes");
  expect(done.consequent[0]).toMatchObject({kind:"unsupported"});
  expect(done.consequent[1].value.scope.n).toMatchObject({value:1});
  expect(done.alternate[1].value.scope.n).toMatchObject({value:2});
});
