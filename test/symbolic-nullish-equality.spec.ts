import { evaluateCode, nodeInitialExecutionContext } from "../src";
import { ESBoolean } from "../src/boolean/ESBoolean";
import { setVariablesInScope } from "../src/execution-context/ExecutionContext";
import { isForkedCompletion } from "../src/execution-context/Completion";
import { ESString } from "../src/string/String";
import { resolveBoolean } from "../src/symbolic";
import { ESNumber, Undefined } from "../src/types";

for (const input of [ESString(), ESNumber(), ESBoolean()]) {
  test("open " + input.type + " is neither null nor undefined in both operand orders", () => {
    const [done,context] = evaluateCode(`
      const proof = !(input == null) && !(null == input) && input != null && null != input &&
        !(input == undefined) && !(undefined == input) && input != undefined && undefined != input;
    `, setVariablesInScope(nodeInitialExecutionContext,{input}));
    expect(done).toBe(Undefined);
    expect(context.value.scope.proof).toMatchObject({value:true});
  });
}

test("conditional nullish checks preserve correlation and strict distinctions", () => {
  const [done,context] = evaluateCode(`
    const x = flag ? null : text;
    const absent = x == undefined;
    const proof = (flag ? absent : !absent) && x !== undefined &&
      (flag ? null == x : null != x) && null == undefined && null !== undefined;
  `, setVariablesInScope(nodeInitialExecutionContext,{flag:ESBoolean(),text:ESString()}));
  expect(done).toBe(Undefined);
  expect(context.value.scope.proof).toMatchObject({value:true});
  expect(context.value.scope.absent).toMatchObject({value:undefined});
});

test("nullish comparison evaluates both operands in order without object conversion", () => {
  const [done,context] = evaluateCode(`
    let order = "";
    function left() { order += "L"; return {valueOf(){throw 1;}, toString(){throw 2;}}; }
    function right() { order += "R"; return null; }
    const proof = left() != right() && !(right() == left()) && order === "LRRL" &&
      [] != undefined && undefined != [] && !(null == right) && !(right == null);
  `, nodeInitialExecutionContext);
  expect(done).toBe(Undefined);
  expect(context.value.scope.proof).toMatchObject({value:true});
});

for (const op of ["==","!="]) test("unknown kinds stay unfinished beside known siblings for " + op, () => {
  const flag = ESBoolean();
  const [done] = evaluateCode(`const x = (flag ? text : other) ${op} null;`,
    setVariablesInScope(nodeInitialExecutionContext,{flag,text:ESString(),other:{}}));
  if (!isForkedCompletion(done)) throw new Error("expected a partial result");
  expect(done.state).toBe("partial");
  expect(resolveBoolean(flag,done.consequent[1].value.knowledge)).toBe(true);
  expect(done.consequent[0]).toBe(Undefined);
  expect(done.consequent[1].value.scope.x).toMatchObject({value:op==="!="});
  expect(done.alternate[0]).toMatchObject({type:"ExecutionBoundary",kind:"unsupported"});
});
