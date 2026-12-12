import { execFileSync } from "child_process";
import { evaluateCode, isForkedCompletion, nodeInitialExecutionContext } from "../src";
import { ESBoolean } from "../src/boolean/ESBoolean";
import { setVariablesInScope } from "../src/execution-context/ExecutionContext";
import { ESObject } from "../src/Object";
import { ESString } from "../src/string/String";
import { resolveBoolean } from "../src/symbolic";
import { Any, ESNumber, Undefined } from "../src/types";
import { assertPinnedNode } from "./commonjs/oracle";

function run(source: string, inputs: Record<string, Any>) {
  return evaluateCode(source, setVariablesInScope(nodeInitialExecutionContext, inputs));
}

test("indexOf keeps argument evaluation before length, then sees changed inherited indices within the captured bound", () => {
  assertPinnedNode();
  const source = `
    let trace = "", answer = -2;
    function Read() {}
    const obj = new Read();
    obj.length = { valueOf() { trace += "L"; if (flag) throw "length"; return 2; } };
    function arg() { trace += "A"; return "hit"; }
    const start = { valueOf() {
      trace += "P"; obj.length = 0;
      Read.prototype[1] = "hit";
      return -1;
    } };
    try { answer = [].indexOf.call(obj, arg(), start); } catch (e) { trace += e; }
    const proof = flag ? trace === "ALlength" && answer === -2 :
      trace === "ALP" && answer === 1 && obj.length === 0;
    const uncertain = answer === 1;
  `;
  for (const flag of [true, false]) {
    const actual = execFileSync(process.env.PROPHET_NODE_BINARY || process.execPath,
      ["--no-global-search-paths", "-e", `const flag=${flag};` + source +
        "process.stdout.write(JSON.stringify([proof,uncertain]));"],
      { encoding:"utf8", timeout:10000, env:{...process.env, NODE_OPTIONS:"", NODE_PATH:""} });
    expect(JSON.parse(actual)).toEqual([true, !flag]);
  }
  const [done, context] = run(source, {flag:ESBoolean()});
  expect(done).toBe(Undefined);
  expect(context.value.scope.proof).toMatchObject({value:true});
  expect(context.value.scope.uncertain).toMatchObject({value:undefined});
});

test("matching the conditional own entry suppresses a partial prototype only on that path", () => {
  const flag = ESBoolean();
  const obj = ESObject({length:ESNumber(1)});
  obj.prototype = Object.assign(ESObject({}), {unknownProperties:"partial prototype"});
  const [done] = run(`
    if (flag) obj[0] = undefined;
    let answer = 7, trace = "";
    try { answer = [].indexOf.call(obj, undefined, {valueOf(){trace += "P";return 0;}}); trace += "!"; }
    catch (e) { trace += "caught"; }
  `, {flag, obj});
  if (!isForkedCompletion(done)) throw new Error("expected partial search");
  expect(done.state).toBe("partial");
  for (const [completion, context] of [done.consequent,done.alternate]) {
    const present = resolveBoolean(flag, context.value.knowledge);
    expect(present).toBeDefined();
    if (present) expect(completion).toBe(Undefined);
    else expect(completion).toMatchObject({type:"ExecutionBoundary", kind:"unsupported"});
    expect(context.value.scope.answer).toMatchObject({value:present ? 0 : 7});
    expect(context.value.scope.trace).toMatchObject({value:present ? "P!" : "P"});
  }
});

test("the original receiver counts toward the indexOf prototype lookup budget", () => {
  const chain = (objects: number) => {
    let tail = ESObject({0:ESString("hit")});
    for (let i=1; i<objects; i++) {
      const parent = tail;
      tail = ESObject({length:ESNumber(1)});
      tail.prototype = parent;
    }
    return tail;
  };
  const [done,context] = run(`
    const proof = [].indexOf.call(exact,"hit") === 0;
    [].indexOf.call(over,"hit");
  `, {exact:chain(128), over:chain(129)});
  expect(context.value.scope.proof).toMatchObject({value:true});
  expect(done).toMatchObject({type:"ExecutionBoundary", kind:"budget"});
});

test("an open number may be NaN, but a repeated alias cannot first match the second slot", () => {
  const [done,context] = run(`
    const i=[num,num].indexOf(num);
    const proof=i!==1 && (num===num ? i===0 : i===-1);
    const uncertain=i===0;
  `, {num:ESNumber()});
  expect(done).toBe(Undefined);
  expect(context.value.scope.proof).toMatchObject({value:true});
  expect(context.value.scope.uncertain).toMatchObject({value:undefined});
});
