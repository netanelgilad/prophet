import { execFileSync } from "child_process";
import { evaluateCode, isForkedCompletion, nodeInitialExecutionContext } from "../src";
import { Array as ESArray } from "../src/array/Array";
import { symbolicNumberArray } from "../src/array/symbolic";
import { ESBoolean } from "../src/boolean/ESBoolean";
import { setVariablesInScope } from "../src/execution-context/ExecutionContext";
import { ESObject } from "../src/Object";
import { toPrimitiveSymbol } from "../src/Object/wellKnownSymbols";
import { ESString } from "../src/string/String";
import { resolveBoolean } from "../src/symbolic";
import { Any, ESNull, ESNumber, Undefined } from "../src/types";
import { assertPinnedNode } from "./commonjs/oracle";

function run(source: string, inputs: Record<string, Any> = {}) {
  return evaluateCode(source, setVariablesInScope(nodeInitialExecutionContext, inputs));
}

beforeAll(assertPinnedNode);

for (const [name, source] of [
  ["own undefined, array holes and inherited fields", `
    function C() {}
    C.prototype.key = undefined;
    const obj = new C();
    const items = [,undefined];
    const proof = "key" in obj && !("missing" in obj) && "valueOf" in obj &&
      !(0 in items) && 1 in items && "length" in items && "map" in items;
  `],
  ["primitive string keys", `
    const o = {"0":1, "false":0, "undefined":false, "null":"", "NaN":1};
    const proof = -0 in o && false in o && undefined in o && null in o && NaN in o && !(true in o);
  `],
  ["capture the RHS before string-hint conversion effects", `
    let trace="", target={};
    const key = {toString(){ trace+="S"; return {}; }, valueOf(){ trace+="V"; return "x"; }};
    function left(){ trace+="L"; return key; }
    function right(){ trace+="R"; target.x=undefined; return target; }
    const proof = left() in right() && trace==="LRSV";
  `],
  ["non-object rejection precedes key conversion", `
    let trace="";
    const key = {toString(){ trace+="S"; throw 1; }};
    try { key in (trace+="R",false); } catch(e) { trace+=e.name; }
    const proof = trace==="RTypeError";
  `],
  ["throwing conversion and ordinary fallback TypeError", `
    let trace="";
    try { ({toString(){throw "fail";}}) in {}; } catch(e) { trace+=e; }
    try { ({toString(){return {};},valueOf(){return {};}}) in {}; } catch(e) { trace+=e.name; }
    const proof = trace==="failTypeError";
  `],
  ["conversion mutates the searched object", `
    const target={};
    const key={toString(){target.found=undefined;return "found";}};
    const proof = key in target;
  `]
]) test("in agrees with Node for " + name, () => {
  const native = execFileSync(process.env.PROPHET_NODE_BINARY || process.execPath,
    ["--no-global-search-paths", "-e", source + "process.stdout.write(JSON.stringify(proof));"],
    {encoding:"utf8", env:{}, timeout:10000});
  expect(native).toBe("true");
  const [done, after] = run(source);
  expect(done).toBe(Undefined);
  expect(after.value.scope.proof).toMatchObject({value:true});
});

test("conditional own presence, Boolean keys and correlated receivers retain true and uncertain results", () => {
  const [done, after] = run(`
    const obj={};
    if(flag) obj.key=undefined;
    const present = "key" in obj;
    const receiver = flag ? obj : {other:undefined};
    const key = flag ? "key" : "other";
    const proof = key in receiver && (flag ? present : !present) && flag in (flag ? {"true":1} : {"false":1});
  `, {flag:ESBoolean()});
  expect(done).toBe(Undefined);
  expect(after.value.scope.present).toMatchObject({value:undefined});
  expect(after.value.scope.proof).toMatchObject({value:true});
});

test("symbolic density proves only the indices fixed by the length bounds", () => {
  const array = symbolicNumberArray({minimumLength:1,maximumLength:2,element:ESNumber()});
  const [done, after] = run("const possible = 1 in array; const proof = (0 in array) && !(2 in array);", {array});
  expect(done).toBe(Undefined);
  expect(after.value.scope.possible).toMatchObject({value:undefined});
  expect(after.value.scope.proof).toMatchObject({value:true});
});

test("conditional prototype lookup preserves the own branch and stops only the unresolved sibling", () => {
  const flag = ESBoolean();
  const obj = Object.assign(ESObject({}), {prototype:Object.assign(ESObject({}),{unknownProperties:"partial"})});
  const [done] = run(`
    if(flag) obj.key=undefined;
    let trace="before";
    try { const answer = "key" in obj; trace+=answer; } catch(e) { trace+="caught"; }
  `, {flag,obj});
  if (!isForkedCompletion(done)) throw new Error("expected partial result");
  expect(done.state).toBe("partial");
  for (const [completion, context] of [done.consequent, done.alternate]) {
    const known = resolveBoolean(flag,context.value.knowledge);
    expect(known).toBeDefined();
    expect(context.value.scope.trace).toMatchObject({value:known?"beforetrue":"before"});
    if (known) expect(completion).toBe(Undefined);
    else expect(completion).toMatchObject({type:"ExecutionBoundary",kind:"unsupported"});
  }
});

test("modeled inheritance on partial objects is per key and distinct from unknown fields", () => {
  const target = Object.assign(ESObject({present:Undefined}), {unknownProperties:"partial", modeledInheritedProperties:["absent"]});
  const [done, after] = run('const proof = "present" in target && !("absent" in target);',{target});
  expect(done).toBe(Undefined);
  expect(after.value.scope.proof).toMatchObject({value:true});
  expect(run('"other" in target;',{target})[0]).toMatchObject({type:"ExecutionBoundary",kind:"unsupported"});
});

test("deferred intrinsics, partial surfaces and unsupported keys are not negative evidence", () => {
  const [done,after]=run('const proof = "filter" in [] && ![].hasOwnProperty("filter");');
  expect(done).toBe(Undefined);
  expect(after.value.scope.proof).toMatchObject({value:true});
  for (const source of ['"ceil" in Math;', '"isPrototypeOf" in {};','"defineProperties" in Object;',
    'key in {};','numeric in {};','0 in array;','"x" in unknown;','"x" in broken;']) {
    expect(run(source,{key:ESString(),numeric:ESNumber(),array:ESArray(),unknown:{},
      broken:Object.assign(ESObject({}),{unmodeledPrototype:"unknown"})})[0])
      .toMatchObject({type:"ExecutionBoundary",kind:"unsupported"});
  }
});

test("presence never invokes an embedding read hook or assumes exotic absence", () => {
  const target = Object.assign(ESObject({}),{propertyAccess:{read(){throw new Error("read");},write(){return undefined;}}});
  expect(run('"x" in target;',{target})[0]).toMatchObject({type:"ExecutionBoundary",kind:"unsupported"});
});

test("only a reached prototype traversal uses the depth and cycle guards", () => {
  const head = ESObject({hit:Undefined});
  head.prototype=head;
  const [done,after] = run('const proof = "hit" in head;',{head});
  expect(done).toBe(Undefined);
  expect(after.value.scope.proof).toMatchObject({value:true});
  expect(run('"miss" in head;',{head})[0]).toMatchObject({type:"ExecutionBoundary",kind:"unsupported"});
  let parent: Any = ESNull;
  for(let i=0;i<128;i++) parent = Object.assign(ESObject({}),{prototype:parent});
  expect(run('"miss" in parent;',{parent})[0]).toBe(Undefined);
  expect(run('"miss" in parent;',{parent:Object.assign(ESObject({}),{prototype:parent})})[0])
    .toMatchObject({type:"ExecutionBoundary",kind:"budget"});
});

test("own absent symbol hook does not establish ordinary key conversion on a partial chain", () => {
  const key = Object.assign(ESObject({}), {wellKnownSymbols:new Map([[toPrimitiveSymbol,Undefined]]),
    prototype:Object.assign(ESObject({}),{unknownProperties:"prototype methods"})});
  expect(run('key in {};',{key})[0]).toMatchObject({type:"ExecutionBoundary",kind:"unsupported"});
});

test("in binds as a relational operator amid logical and equality operators", () => {
  const source = `
    const obj = {yes:true};
    let count = 0;
    function called(){ count++; return obj; }
    const yes = "yes", no = "other";
    const proof = (yes in obj === yes in obj) &&
      (true || yes in called() && false) &&
      (false && no in called() || yes in obj) &&
      (!(false || no in obj && true)) &&
      ((true || no) in obj) === false &&
      (yes in (false || obj)) &&
      count === 0;
  `;
  expect(execFileSync(process.env.PROPHET_NODE_BINARY || process.execPath,
    ["-e",source+'process.stdout.write(JSON.stringify(proof))'],{encoding:"utf8",env:{},timeout:10000})).toBe("true");
  const [done,context] = run(source);
  expect(done).toBe(Undefined);
  expect(context.value.scope.proof).toMatchObject({value:true});
});

test("grouping and comments distinguish a relational in from a for-in header", () => {
  const {parseECMACompliant} = require("../src/parseECMACompliant");
  const source = `
    for (const k in obj) { result = x === k /* in */ in obj; }
    for (let active = (k in obj); active; active=false) {}
    (x === k) in obj;
    x === k in obj;
    x === (k in obj);
    a || b in c && d;
    a in b < c;
    a == b in c == d in e;
    (a && b) in (c || d);
    x + y in z;
    x | y in z;
  `;
  const native = (text: string) => execFileSync(process.env.PROPHET_NODE_BINARY || process.execPath,
    ["--check"], {input:text, env:{}, stdio:"pipe", timeout:10000});
  native(source);
  const program = parseECMACompliant(source);
  const shape = (n:any):string => n.operator ? "("+shape(n.left)+n.operator+shape(n.right)+")" : n.name;
  expect(program.body[0].type).toBe("ForInStatement");
  expect(shape(program.body[0].body.body[0].expression.right)).toBe("(x===(kinobj))");
  expect(program.body[1].type).toBe("ForStatement");
  expect(shape(program.body[1].init.declarations[0].init)).toBe("(kinobj)");
  expect(program.body.slice(2).map((s:any)=>shape(s.expression))).toEqual([
    "((x===k)inobj)", "(x===(kinobj))", "(x===(kinobj))", "(a||((binc)&&d))",
    "((ainb)<c)", "((a==(binc))==(dine))", "((a&&b)in(c||d))", "((x+y)inz)", "(x|(yinz))"
  ]);
  for (const text of ["for (a in b; ; ) {}", "for (let k = a in b; ; ) {}"]) {
    expect(() => native(text)).toThrow(/SyntaxError/);
    expect(() => parseECMACompliant(text)).toThrow(SyntaxError);
  }
});
