import { evaluateCode, isForkedCompletion, nodeInitialExecutionContext } from "../src";
import { ESBoolean } from "../src/boolean/ESBoolean";
import { setVariablesInScope } from "../src/execution-context/ExecutionContext";
import { assertPinnedNode, compareModule } from "./commonjs/oracle";

beforeAll(assertPinnedNode);

const names = ["Uint8Array", "Int8Array", "Uint8ClampedArray", "Int16Array", "Uint16Array",
  "Int32Array", "Uint32Array", "Float16Array", "Float32Array", "Float64Array",
  "BigInt64Array", "BigUint64Array"];

for (const [index, name] of names.entries()) {
  test(name + " shares the internal constructor and rejects ordinary calls after arguments", () => {
    const distinct = names.slice(0,index).map(other => "C!=="+other+" && ").join("");
    const source = `
      const C=${name};
      const parent=Object.getPrototypeOf(Uint8Array);
      let observed=0;
      try { C(++observed); } catch (e) { if (e instanceof TypeError) observed++; }
      module.exports=${distinct} typeof C==="function" && C.name==="${name}" && C.length===3 &&
        Object.getPrototypeOf(C)===parent && C.from===Uint8Array.from && observed===2;
    `;
    expect(compareModule(source).loaded).toMatchObject({value:true});
  });

  test(name + " allocation remains unresolved on just the selected path", () => {
    const [done] = evaluateCode(`
      let ok=false;
      if(flag) new ${name}(1); else ok=${name}.from===Uint8Array.from;
    `, setVariablesInScope(nodeInitialExecutionContext,{flag:ESBoolean()}));
    if (!isForkedCompletion(done)) throw Error("Expected a guarded completion");
    expect(done.consequent[0]).toMatchObject({kind:"unsupported"});
    expect(done.alternate[1].value.scope.ok).toMatchObject({value:true});
  });
}

for (const action of ["C.name='x'", "C.length=2", "C.from=1", "C.prototype", "C.from([])"]) {
  test("metadata and storage remain guarded for " + action, () => {
    const [done] = evaluateCode("const C=Float16Array;"+action+";", nodeInitialExecutionContext);
    expect(done).toMatchObject({kind:"unsupported"});
  });
}
