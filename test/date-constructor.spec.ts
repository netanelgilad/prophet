import { evaluateCode, isForkedCompletion, nodeInitialExecutionContext } from "../src";
import { ESBoolean } from "../src/boolean/ESBoolean";
import { setVariablesInScope } from "../src/execution-context/ExecutionContext";
import { boundedDate } from "../src/date/Date";
import { assertPinnedNode, compareModule } from "./commonjs/oracle";

beforeAll(assertPinnedNode);

test("numeric Date uses TimeClip, shared methods and fresh instances", () => {
  const source=`
    const d=new Date(-1.9), e=new Date(-1.9);
    module.exports=d!==e && Date.name==="Date" && Date.length===7 &&
      Object.getPrototypeOf(Date)===Function.prototype &&
      Object.getPrototypeOf(d)===Date.prototype && d.constructor===Date && d instanceof Date &&
      d.getTime===Date.prototype.getTime && d.getTime()===-1 &&
      d.toUTCString()==="Wed, 31 Dec 1969 23:59:59 GMT" &&
      Date.prototype.getTime.call(e)===-1 &&
      new Date(8640000000000000).getTime()===8640000000000000 &&
      new Date(-8640000000000000).getTime()===-8640000000000000;
  `;
  expect(compareModule(source).loaded).toMatchObject({value:true});
});

test("declared file times share Date.prototype with newly constructed dates", () => {
  const [,ctx]=evaluateCode(`
    const date=new Date(flag?2.9:-2.9);
    const proof=observed instanceof Date && observed.constructor===Date &&
      observed.getTime===date.getTime && observed.getTime()===42 &&
      (flag ? date.getTime()===2 : date.getTime()===-2);
  `,setVariablesInScope(nodeInitialExecutionContext,{flag:ESBoolean(),observed:boundedDate(42)}));
  expect(ctx.value.scope.proof).toMatchObject({value:true});
});

for(const expr of ["Date()", "new Date()", "Date.now()", "new Date('2020')", "new Date(0,1)",
  "Date.prototype.getTime.name=1", "Date.prototype.toUTCString.length=2", "Date.prototype.getTime.caller",
  "Date.prototype.getTime.x", "Date.prototype.toUTCString.bind", "Date.prototype.getTime.x=1",
  "Object.keys(Date.prototype.getTime)", "new Date.prototype.getTime()",
  "new Date(8640000000000001)", "new Date(NaN)", "new Date({})", "Date.prototype.getTime()",
  "Date.prototype.getTime=1", "Date.prototype.constructor=1", "Date.prototype={}", "new Date(0).setTime(2)"]) {
  test("Date preserves the modeled sibling when reaching "+expr,()=>{
    const [done]=evaluateCode(`
      let proof=false;
      if(flag){${expr};}else proof=new Date(0).getTime()===0;
    `, setVariablesInScope(nodeInitialExecutionContext,{flag:ESBoolean()}));
    if(!isForkedCompletion(done))throw Error("Expected a guarded completion");
    expect(done.consequent[0]).toMatchObject({kind:"unsupported"});
    expect(done.alternate[1].value.scope.proof).toMatchObject({value:true});
  });
}
