import { evaluateCode, isForkedCompletion, nodeInitialExecutionContext } from "../src";
import { ESBoolean } from "../src/boolean/ESBoolean";
import { setVariablesInScope } from "../src/execution-context/ExecutionContext";
import { ESString } from "../src/string/String";
import { resolveBoolean } from "../src/symbolic";
import { ESNumber, Undefined } from "../src/types";

// Both operands vary. Comparing objects against primitives on an impossible
// cross-product branch would spuriously require coercion.
test("correlated operands never reach the unsupported cross-product", () => {
  const flag = ESBoolean();
  const [done, context] = evaluateCode(`
    let called = false;
    const obj = { valueOf() { called = true; throw 1; } };
    const left = flag ? obj : undefined;
    const right = flag ? null : text;
    const proof = left != right && right != left && !(left == right) &&
      !(right == left) && !called;
    const uncertain = text == "";
  `, setVariablesInScope(nodeInitialExecutionContext, { flag, text: ESString() }));
  expect(done).toBe(Undefined);
  expect(context.value.scope.proof).toMatchObject({ value: true });
  expect(context.value.scope.uncertain).toMatchObject({ value: undefined });
});

for (const op of ["==", "!="]) test("mixed comparison preserves preceding writes and a guest catch cannot mask a stop " + op, () => {
  const flag = ESBoolean();
  const [done] = evaluateCode(`
    let trace = "", answer = "unset";
    function left() { trace += "L"; return num; }
    function right() { trace += "R"; return flag ? null : text; }
    try {
      answer = left() ${op} right();
      trace += "!";
    } catch (err) { trace += "caught"; }
  `, setVariablesInScope(nodeInitialExecutionContext, { flag, num: ESNumber(), text: ESString() }));
  if (!isForkedCompletion(done)) throw new Error("Expected two comparison outcomes");
  expect(done.state).toBe("partial");
  const outcomes = [done.consequent, done.alternate];
  expect(outcomes.map(([, branch]) => resolveBoolean(flag, branch.value.knowledge)).sort()).toEqual([false, true]);
  for (const [result, context] of outcomes) {
    const known = resolveBoolean(flag, context.value.knowledge);
    expect(known).toBeDefined();
    if (known) {
      expect(result).toBe(Undefined);
      expect(context.value.scope.trace).toMatchObject({ value: "LR!" });
      expect(context.value.scope.answer).toMatchObject({ value: op === "!=" });
    } else {
      expect(result).toMatchObject({ type: "ExecutionBoundary", kind: "unsupported" });
      expect(context.value.scope.trace).toMatchObject({ value: "LR" });
      expect(context.value.scope.answer).toMatchObject({ value: "unset" });
    }
  }
});
