import { evaluateCode, nodeInitialExecutionContext } from "../src";
import { setVariablesInScope } from "../src/execution-context/ExecutionContext";
import { assumeInContext } from "../src/execution-context/branches";
import { ESBoolean } from "../src/boolean/ESBoolean";
import { resolveBoolean } from "../src/symbolic";
import { TESBoolean, Undefined } from "../src/types";

test("known literal branches do not accumulate redundant facts during property lookup",()=>{
  const flag=ESBoolean();
  const base=assumeInContext(setVariablesInScope(nodeInitialExecutionContext,{flag}),flag,true);
  const [done,after]=evaluateCode(`
    const obj={x:2};
    let sum=0;
    for(let i=0;i<100;i++)sum+=obj.x;
    const proof=flag && sum===200;
  `,base);
  expect(done).toBe(Undefined);
  expect(resolveBoolean(after.value.scope.proof as TESBoolean,after.value.knowledge)).toBe(true);
  expect(after.value.knowledge!.length).toBeLessThan(10);
  expect(resolveBoolean(flag,[])).toBeUndefined();
});

test("concrete branch pruning preserves existing symbolic assumptions",()=>{
  const flag=ESBoolean();
  const base=assumeInContext(nodeInitialExecutionContext,flag,false);
  for(const truth of [false,true]){
    const next=assumeInContext(base,ESBoolean(truth),truth);
    expect(next.value.knowledge).toBe(base.value.knowledge);
    expect(resolveBoolean(flag,next.value.knowledge)).toBe(false);
  }
});
