import { execFileSync } from "child_process";
import { evaluateCode, isForkedCompletion, nodeInitialExecutionContext } from "../src";
import { ESBoolean } from "../src/boolean/ESBoolean";
import { setVariablesInScope } from "../src/execution-context/ExecutionContext";
import { ESObject } from "../src/Object";
import { toPrimitiveSymbol } from "../src/Object/wellKnownSymbols";
import { assume, resolveBoolean, choiceOf } from "../src/symbolic";
import { Any, ESNumber, TESNumber, Undefined } from "../src/types";
import { assertPinnedNode, compareModule } from "./commonjs/oracle";

beforeAll(assertPinnedNode);
function run(source: string, inputs: Record<string, Any> = {}) {
  return evaluateCode(source, setVariablesInScope(nodeInitialExecutionContext, inputs));
}
function normal(source: string, inputs: Record<string, Any> = {}) {
  const [done, context] = run(source, inputs);
  expect(done).toBe(Undefined);
  return context.value.scope;
}

for (const name of ["min", "max"]) {
  test(name + " returns exact numbers including zero signs, infinities, empty and NaN", () => {
    const inputs = ["", "-0", "0,-0", "-0,0", "0,0", "-0,-0", "NaN,3", "true,false", "null", "undefined,2",
      "Infinity,-Infinity", "-Infinity,NaN", "1e308,-1e308", "-5e-324,5e-324", "'-0','0'", "1,2,3,-15,7", "'bad',1"];
    const expressions = inputs.map(args => "Math." + name + "(" + args + ")");
    const native = execFileSync(process.env.PROPHET_NODE_BINARY || process.execPath, ["-e",
      "process.stdout.write(JSON.stringify([" + expressions.join(",") + "].map(x=>Object.is(x,-0)?'-0':String(x))));"
    ], {encoding:"utf8", env:{NODE_OPTIONS:"", NODE_PATH:""}, timeout:10000});
    const expected = JSON.parse(native);
    expressions.forEach((expr, i) => {
      const n = normal("const n = " + expr + ";").n as TESNumber;
      expect(n.type).toBe("number");
      expect(Object.is(n.value,-0) ? "-0" : String(n.value)).toBe(expected[i]);
    });
  });

  test(name + " ignores its receiver, is not a constructor and exposes the proper metadata", () => {
    expect(compareModule(`
      const f = Math.${name};
      let trace = "";
      const obj = { valueOf() { throw "wrong"; } };
      try { new f((trace+="a", obj)); } catch (e) { if (e instanceof TypeError) trace+="t"; }
      module.exports = f === Math.${name} && f.name === "${name}" && f.length === 2 &&
        f.prototype === undefined && trace === "at" && f.call(obj, 3) === 3;
    `).loaded).toMatchObject({value:true});
  });

  test(name + " converts in sequence after all expressions, even after NaN, until guest throw", () => {
    expect(compareModule(`
      let trace = "", reason = "";
      const a = { valueOf(){ trace+="a"; return this; }, toString(){ trace+="b"; return "oops"; } };
      const b = { valueOf(){ trace+="c"; throw "stop"; } };
      const c = { valueOf(){ trace+="wrong"; return 5; } };
      try { Math.${name}((trace+="1",a), (trace+="2",b), (trace+="3",c)); }
      catch (e) { reason = e; }
      module.exports = trace==="123abc" && reason==="stop";
    `).loaded).toMatchObject({value:true});
  });

  test(name + " observes a replaced later method and throws when neither conversion produces a primitive", () => {
    expect(compareModule(`
      let trace = "";
      const later = { valueOf(){ trace+="wrong"; return 5; } };
      const first = { valueOf(){
        later.valueOf=function(){ trace+="v"; return this; };
        later.toString=function(){ trace+="s"; return {}; };
        return ${name === "min" ? "-Infinity" : "Infinity"};
      } };
      try { Math.${name}(first, later); } catch(e) { if(e instanceof TypeError) trace+="t"; }
      module.exports = trace==="vst";
    `).loaded).toMatchObject({value:true});
  });

  test(name + " preserves symbolic Boolean conversion, repeated guards and unresolved results", () => {
    const scope = normal(`
      const result = Math.${name}(flag ? "2" : "1", flag ? 5 : -5);
      const proof = flag ? result === ${name === "min" ? 2 : 5} : result === ${name === "min" ? -5 : 1};
      const uncertain = result > 1;
      const b = Math.${name}(flag, 0.5);
      const boolProof = flag ? b === ${name === "min" ? 0.5 : 1} : b === ${name === "min" ? 0 : 0.5};
    `, { flag:ESBoolean() });
    expect(scope.proof).toMatchObject({value:true});
    expect(scope.boolProof).toMatchObject({value:true});
    expect(scope.uncertain).toMatchObject({value:undefined});
  });

  test(name + " preserves signed zero for each symbolic alternative", () => {
    const flag = ESBoolean();
    const scope = normal("const n=Math." + name + "(flag ? -0 : 0, " + (name === "min" ? "0" : "-0") + ");", {flag});
    const expr = choiceOf(scope.n);
    if (!expr) throw new Error("expected signed-zero choice");
    for (const truth of [false, true]) {
      const result = (resolveBoolean(expr.condition,assume([],flag,truth)) ? expr.consequent : expr.alternate) as TESNumber;
      expect(Object.is(result.value, truth ? -0 : 0)).toBe(true);
    }
  });

  test(name + " converts later operands after NaN and keeps typed stops beside normal branches", () => {
    const hook = ESObject({});
    hook.wellKnownSymbols = new Map([[toPrimitiveSymbol,ESNumber(1)]]);
    const [done] = run(`
      let trace = "", answer = 0;
      const first = { valueOf(){ trace+="a"; return NaN; } };
      const last = { valueOf(){ trace+="b"; return 1; } };
      try { answer = Math.${name}(first, flag ? hook : 1, last); } catch(e) { trace+="wrong"; }
    `, {flag:ESBoolean(),hook});
    if (!isForkedCompletion(done)) throw new Error("expected partial fork");
    expect(done.consequent[0]).toMatchObject({type:"ExecutionBoundary",kind:"unsupported"});
    expect(done.consequent[1].value.scope.trace).toMatchObject({value:"a"});
    expect(done.alternate[1].value.scope.trace).toMatchObject({value:"ab"});
    expect(done.alternate[1].value.scope.answer).toMatchObject({value:NaN});
  });
}

test("bounded symbolic extrema retain the inequalities of every operand without inventing the winner", () => {
  const scope = normal(`
    const a=Math.random(), b=Math.random(), c=Math.random();
    const lo=Math.min(a,b,c), hi=Math.max(a,b,c);
    const proof=lo<=a && lo<=b && lo<=c && hi>=a && hi>=b && hi>=c && lo<=hi;
    const uncertain = a===lo;
    const impossible = a<lo || b>hi;
  `);
  expect(scope.proof).toMatchObject({value:true});
  expect(scope.impossible).toMatchObject({value:false});
  expect(scope.uncertain).toMatchObject({value:undefined});
});

test("maybe-NaN input prevents ordering claims, and a definite NaN remains decisive", () => {
  const scope = normal(`
    const lo=Math.min(x,1), hi=Math.max(x,1);
    const first=lo<=1, second=hi>=1;
    const poison=Math.min(x,2,NaN);
    const one=Math.max(x);
  `,{x:ESNumber()});
  expect(scope.first).toMatchObject({value:undefined});
  expect(scope.second).toMatchObject({value:undefined});
  expect(scope.poison).toMatchObject({value:NaN});
  expect(scope.one).toBe(scope.x);
});

test("strict winners preserve their identity while possible opposite zero signs stay distinct", () => {
  const scope = normal(`
    const x=Math.random(), low=Math.min(x, 1), high=Math.max(x, -1);
    const uncertainZero=Math.max(x,0);
    const bottom=Math.min(x,-Infinity), top=Math.max(x,Infinity);
  `);
  expect(scope.low).toBe(scope.x);
  expect(scope.high).toBe(scope.x);
  expect(scope.uncertainZero).not.toBe(scope.x);
  expect(scope.bottom).toMatchObject({value:-Infinity});
  expect(scope.top).toMatchObject({value:Infinity});
});

test("infinities are identities or absorbing only when NaN is excluded", () => {
  const x = ESNumber();
  x.knowledge = [{kind:"notNaN",subject:x}];
  const scope = normal(`
    const lo=Math.min(x,Infinity), hi=Math.max(x,-Infinity);
    const bottom=Math.min(-Infinity,x), top=Math.max(Infinity,x);
    const unknown=Math.max(Infinity,y);
  `, {x, y:ESNumber()});
  expect(scope.lo).toBe(x);
  expect(scope.hi).toBe(x);
  expect(scope.bottom).toMatchObject({value:-Infinity});
  expect(scope.top).toMatchObject({value:Infinity});
  expect(scope.unknown).toMatchObject({value:undefined});
});

test("symbolic pair budget stops at the first excess reduction, concrete calls remain independent", () => {
  const args = new Array(129).fill("x").join(",");
  const [done, context] = run(`
    const concrete=Math.max(${new Array(200).fill("1").join(",")});
    const exact=Math.min(${args});
    let trace="";
    try { Math.max(${args},{ valueOf(){ trace+="last"; return 0; } }); }
    catch(e) { trace+="caught"; }
  `,{x:ESNumber()});
  expect(done).toMatchObject({type:"ExecutionBoundary", kind:"budget"});
  expect(context.value.scope.exact).toBe(context.value.scope.x);
  expect(context.value.scope.concrete).toMatchObject({value:1});
  expect(context.value.scope.trace).toMatchObject({value:"last"});
});
