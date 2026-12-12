import { evaluateCode, nodeInitialExecutionContext } from "../src";
import { setVariablesInScope } from "../src/execution-context/ExecutionContext";
import { ESBoolean } from "../src/boolean/ESBoolean";
import { Undefined } from "../src/types";

test("Array.isArray uses the internal array brand without coercion or receiver assumptions", () => {
  const [done,ctx] = evaluateCode(`
    const f = Array.isArray;
    const fake = {0:1,length:1,constructor:Array,valueOf(){throw 1;}};
    let rejected = false;
    try { new f([]); } catch(e) { rejected = e instanceof TypeError; }
    let count = 0;
    const proof = rejected && f===Array.isArray && f.length===1 && f.name==="isArray" &&
      f.prototype===undefined && f.call(fake,Array.prototype) && f([,,],count+=1) &&
      count===1 && !f(fake) && !f(f) && !f(null) && !f() && !f("[]");
  `,nodeInitialExecutionContext);
  expect(done).toBe(Undefined);
  expect(ctx.value.scope.proof).toMatchObject({value:true});
});

test("array brand follows conditional identity and preserves an unknown answer", () => {
  const [done,ctx] = evaluateCode(`
    const candidate = flag ? [] : {length:0};
    const answer = Array.isArray(candidate);
    const proof = flag ? answer : !answer;
  `,setVariablesInScope(nodeInitialExecutionContext,{flag:ESBoolean()}));
  expect(done).toBe(Undefined);
  expect(ctx.value.scope.answer).toMatchObject({value:undefined});
  expect(ctx.value.scope.proof).toMatchObject({value:true});
});
