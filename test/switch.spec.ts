import { execFileSync } from "child_process";
import { evaluateCode, nodeInitialExecutionContext, isExecutionBoundary, isForkedCompletion } from "../src";
import { ESBoolean } from "../src/boolean/ESBoolean";
import { ESString } from "../src/string/String";
import { setVariablesInScope } from "../src/execution-context/ExecutionContext";
import { resolveBoolean } from "../src/symbolic";
import { Any, Undefined } from "../src/types";
import { assertPinnedNode } from "./commonjs/oracle";

beforeAll(assertPinnedNode);
function run(source: string, input: Record<string,Any> = {}) {
  return evaluateCode(source, setVariablesInScope(nodeInitialExecutionContext, input));
}

for (const [name, source] of [
  ["ordered selection skips later tests during fallthrough", `
    let trace="";
    function step(x) { trace+=x; return x; }
    switch(step("b")) {
      case step("a"): trace+="A"; break;
      case step("b"): trace+="B";
      default: trace+="D";
      case step("c"): trace+="C"; break;
      case step("b"): trace+="bad";
    }
    const proof=trace==="babBDC";`],
  ["matching after default bypasses it, no match falls back and falls through", `
    function select(k) {
      let trace="";
      switch(k) {
        case (trace+="a",1): throw 1;
        default: trace+="D";
        case (trace+="b",2): trace+="B";
        case (trace+="c",3): trace+="C";
      }
      return trace;
    }
    const proof=select(2)==="abBC" && select(9)==="abcDBC";`],
  ["strict matching, identity and no coercion", `
    let n=0;
    const x={valueOf(){throw 1;}};
    switch(x){case 0: throw 2; case {}: throw 3; case x: n+=1;}
    switch(0){case false:throw 4;case -0:n+=1;break;default:throw 5;}
    switch(NaN){case NaN: throw 6;}
    switch("5"){case 5: throw 7;}
    switch(n+=1){}
    const proof=n===3;`],
  ["one block spans selectors and unexecuted cases, discriminant runs outside it", `
    let x=5, n=0, f;
    switch(x) { case 5: let x=3; case 9: f=()=>x; break; }
    try { switch(1) { case x: break; default: let x; } }
    catch(e) { if(e instanceof ReferenceError)n+=1; }
    try { switch(1) { case 0: const x=7; case 1: n=x; } }
    catch(e) { if(e instanceof ReferenceError)n+=1; }
    const proof=n===2 && x===5 && f()===3;`],
  ["strict lexical functions and hoisted var", `
    "use strict";
    let n=0;
    switch(2){case f():n+=1;break;default:function f(){return 2;}var skipped=1;}
    const proof=n===1 && skipped===undefined && typeof f==="undefined";`],
  ["consume only local break, pass continue through finally to loop", `
    let trace="";
    for(let i=0;i<3;i++) {
      switch(i) {
        case 0: try{continue;}finally{trace+="c";}
        case 1: try{break;}finally{trace+="b";}
        default: trace+="d";
      }
      trace+=".";
    }
    const proof=trace==="cb.d.";`],
  ["throw in selector stops all later tests and break in finally overrides return", `
    let trace="";
    function fail(){trace+="s";throw 3;}
    function call(k) {
      switch(k) {case 1:try{return 1;}finally{break;} default: return 9; case fail(): return 8;}
      return 2;
    }
    let n=call(1);try{call(3);}catch(e){n+=e;}
    const proof=n===5 && trace==="s";`],
  ["eval keeps values across empty and declaration tails but executes their initializers", `
    let trace = "";
    function fail(){trace+="f";throw 4;}
    let caught = false;
    try { eval("switch(1){case 1: 6;break;} var bad = fail();"); } catch (e) { caught = e===4; }
    const proof = caught && eval("switch(1){case 1: 7;break;};")===7 &&
      eval("switch(1){case 1: 8;break;} var t;")===8 &&
      eval("switch(1){case 1: 9;break;} let y = (trace+='y'); function z(){}")===9 &&
      eval("switch(1){case 1: 10;break;} undefined; var u;")===undefined &&
      eval("11; var a; ;")===11 && trace==="fy";`],
  ["direct eval preserves case expression values across empty statements and break", `
    const proof=eval("1;switch(2){case 2: 3; default: var a; break;}")===3 &&
      eval("4;switch(0){case 1:7;}")===undefined &&
      eval("switch(2){default: 1;case 2: 3; case 4: undefined;}")===undefined;`]
]) test("switch " + name, () => {
  expect(execFileSync(process.env.PROPHET_NODE_BINARY || process.execPath,
    ["-e",source+";process.stdout.write(String(proof));"],{encoding:"utf8",timeout:10000})).toBe("true");
  const [done,ctx]=run(source);
  expect(done).toBe(Undefined);
  expect(ctx.value.scope.proof).toMatchObject({value:true});
});

test("symbolic cases retain effects and the first matching selector", () => {
  const [done,ctx]=run(`
    let trace="";
    switch(flag ? "a" : "b"){
      case "a": trace+="A"; break;
      case (trace+="?", "b"): trace+="B"; break;
      default: throw 1;
    }
    const answer=trace==="A";
    const proof=flag ? answer : trace==="?B";
  `,{flag:ESBoolean()});
  expect(done).toBe(Undefined);
  expect(ctx.value.scope.proof).toMatchObject({value:true});
  expect(ctx.value.scope.answer).toMatchObject({value:undefined});
});

test("open discriminant and repeated selector cannot justify an impossible second hit", () => {
  const [done,ctx]=run(`
    function f(key) {
      switch(key){case "a":return 1; case "a":throw 1; default:return 2;}
    }
    const answer=f(k)===1;
  `,{k:ESString()});
  expect(done).toBe(Undefined);
  expect(ctx.value.scope.answer).toMatchObject({value:undefined});
});

test("symbolic branch can stop during selector lookup while a successful branch resumes outside", () => {
  const flag=ESBoolean();
  const [done]=run(`
    let n=0;
    switch(flag){case true:n=1;break;case Array.from([]):n=2;}
    n+=10;
  `,{flag});
  if (!isForkedCompletion(done)) throw Error("expected mixed completion");
  for (const [value,ctx] of [done.consequent,done.alternate]) {
    if (resolveBoolean(flag,ctx.value.knowledge)) {
      expect(value).toBe(Undefined);
      expect(ctx.value.scope.n).toMatchObject({value:11});
    } else {
      expect(isExecutionBoundary(value)).toBe(true);
      expect(ctx.value.scope.n).toMatchObject({value:0});
    }
  }
});

test("strict equality with a literal Boolean carries the original guard in either operand order", () => {
  const [done,ctx]=run(`
    const a=(flag===true) ? flag : !flag;
    const b=(false===flag) ? !flag : flag;
    const unrelated=flag===other;
  `,{flag:ESBoolean(),other:ESBoolean()});
  expect(done).toBe(Undefined);
  expect(ctx.value.scope.a).toMatchObject({value:true});
  expect(ctx.value.scope.b).toMatchObject({value:true});
  expect(ctx.value.scope.unrelated).toMatchObject({value:undefined});
});

test("switch declaration conflicts are early errors across clauses and nested var scopes", () => {
  for (const source of [
    "function f(){switch(1){case 1: let x;default: const x=3;}}",
    "switch(0){case 0: const {a:x}={};case 1: if(false){var x;}}",
    "function outer(){'use strict';switch(0){case 1:function f(){} default:function f(){}}}"
  ]) expect(() => run(source)).toThrow(SyntaxError);
  const [done,ctx]=run(`
    switch(1){case 0:let x;default:{let x;} var f=function(){var x;return 4;};}
    const proof=f()===4;
  `);
  expect(done).toBe(Undefined);
  expect(ctx.value.scope.proof).toMatchObject({value:true});
});

test("unsupported declarations and compound eval completions remain explicit", () => {
  for (const source of [
    "switch(0){case 1:class X{}}",
    "switch(0){case 1:function f(){} default:function f(){}}",
    'eval("switch(1){case 1: {1;break;}}");'
  ]) expect(isExecutionBoundary(run(source)[0])).toBe(true);
});

test("concrete selectors iterate, unresolved selector depth has a typed boundary", () => {
  const clauses=Array.from({length:256},(_,i)=>"case "+i+":break;").join("");
  expect(run("switch(255){"+clauses+"}")[0]).toBe(Undefined);
  const open=Array.from({length:65},(_,i)=>'case "' +i+ '":break;').join("");
  let result=run("switch(k){"+open+"}",{k:ESString()})[0];
  let depth=0;
  while(isForkedCompletion(result)) { depth++; result=result.alternate[0]; }
  expect(depth).toBe(64);
  expect(result).toMatchObject({type:"ExecutionBoundary",kind:"budget"});
});

test("eval retains a branch-dependent switch value through a declaration", () => {
  const [done,ctx]=run(`
    let n = 0;
    const result=eval("switch(flag){case true:1;break;default:2;} var t=(n+=1);");
    const proof=n===1 && (flag ? result===1 : result===2);
    const uncertain=result===1;
  `,{flag:ESBoolean()});
  expect(done).toBe(Undefined);
  expect(ctx.value.scope.proof).toMatchObject({value:true});
  expect(ctx.value.scope.uncertain).toMatchObject({value:undefined});
});
