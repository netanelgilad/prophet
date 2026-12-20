import { execFileSync } from "child_process";
import { evaluateCode, isForkedCompletion, nodeInitialExecutionContext } from "../src";
import { ESBoolean } from "../src/boolean/ESBoolean";
import { ESString } from "../src/string/String";
import { ExecutionContext } from "../src/execution-context/ExecutionContext";
import { getProperties } from "../src/execution-context/Heap";
import { createRegExpLiteral, TESRegExp } from "../src/regexp/RegExp";
import { ESObject } from "../src/Object";
import { isThrownValue, Undefined } from "../src/types";
import { setVariablesInScope } from "../src/execution-context/ExecutionContext";
import { assertPinnedNode } from "./commonjs/oracle";

beforeAll(assertPinnedNode);

function native(expression: string) {
  assertPinnedNode();
  return JSON.parse(execFileSync(process.env.PROPHET_NODE_BINARY || process.execPath,
    ["--no-global-search-paths", "-e", `process.stdout.write(JSON.stringify(${expression}));`],
    { encoding: "utf8", timeout: 10000,
      env: { ...process.env, NODE_OPTIONS: "", NODE_PATH: "" }, stdio: ["ignore", "pipe", "pipe"] }));
}

function run(code: string, inputs: { [name: string]: any } = {}) {
  const initial = ExecutionContext({ ...nodeInitialExecutionContext.value,
    global: ESObject({ ...nodeInitialExecutionContext.value.global.properties, ...inputs }) });
  const [value, context] = evaluateCode(code, initial);
  return { value, context };
}

// The oracle is pinned independently of VM matching.
function compare(code: string) {
  const expected = native(code);
  const result = run(`const answer = (${code});`);
  expect(isThrownValue(result.value)).toBe(false);
  expect(isForkedCompletion(result.value)).toBe(false);
  expect(result.context.value.scope.answer).toMatchObject({ value: expected });
}

test("a no-match RegExp replace is the identity, matching native", () => {
  compare('"hello.txt".replace(/\\\\+/g, "/")');
  compare('"hello.txt".replace(/\\\\+/g, "[$&]")');
  compare('"hello.txt".replace(/z+/, "x")');
  compare('"".replace(/\\\\+/g, "/")');
  compare('"hello.txt".replace(/\\\\+/g, () => "never called")');
});

test("nullish receivers are guest TypeErrors, matching native", () => {
  const expected = native('(() => { try { String.prototype.replace.call(undefined, /a/, "b"); } catch (e) { return e.name; } })()');
  expect(expected).toBe("TypeError");
  const result = run('let answer = ""; try { String.prototype.replace.call(undefined, /a/, "b"); } catch (e) { answer = e.name; }');
  expect(result.context.value.scope.answer).toMatchObject({ value: "TypeError" });
});

test("non-string searches, unsupported flags and open inputs stop as typed boundaries", () => {
  const cases: Array<[string, string]> = [
    ['"a1c".replace(1, "-")', "String.replace non-string search values are not yet supported"],
    ['"ABC".replace(/z/y, "x")', "String.replace regexp flags other than g and i are not yet supported"]
  ];
  for (const [code, message] of cases) {
    const { value } = run(code);
    expect(value).toMatchObject({ type: "ExecutionBoundary", kind: "unsupported", message });
  }
  const { value } = run('selected.replace(/z/, "x")', { selected: ESString() });
  expect(value).toMatchObject({ type: "ExecutionBoundary", kind: "unsupported",
    message: "String.replace open symbolic or legacy chunk input is not yet supported" });
});

test("a conditional no-match replace completes on both symbolic branches and preserves correlations", () => {
  const selected = ESBoolean();
  const [done, merged] = evaluateCode(
    'let mark = 0, key = ""; if (selected) { mark = 1; key = "/" + "hello.txt".normalize().replace(/\\\\+/g, "/"); } else { mark = 2; }',
    setVariablesInScope(nodeInitialExecutionContext, { selected }));
  expect(done).toBe(Undefined);
  const [checkDone, checked] = evaluateCode(
    'const answer = selected ? (mark === 1 && key === "/hello.txt") : (mark === 2 && key === "");', merged);
  if (isForkedCompletion(checkDone)) {
    for (const leaf of [checkDone.consequent, checkDone.alternate]) {
      expect(leaf[1].value.scope.answer).toMatchObject({ value: true });
    }
  } else {
    expect(checkDone).toBe(Undefined);
    expect(checked.value.scope.answer).toMatchObject({ value: true });
  }
});


// P028: concrete string search values replace the first occurrence, with the
// bounded GetSubstitution forms ($$, $&, $`, $'); $n/$< stay literal with no
// capture groups. Function replacements and non-string search/replacement
// conversions stay out.
describe("string search values", () => {
  function compare(expression: string) {
    const expected = native(expression);
    const { value, context } = run("const result = " + expression + ";");
    expect(isThrownValue(value)).toBe(false);
    expect(isForkedCompletion(value)).toBe(false);
    expect(context.value.scope.result).toMatchObject({ value: expected });
  }

  test("replaces only the first occurrence", () => {
    compare(String.raw`"aaa".replace("a", "b")`);
    compare(String.raw`"abcabc".replace("bc", "-")`);
  });

  test("a missing search value is the identity", () => {
    compare(String.raw`"abc".replace("x", "y")`);
  });

  test("an empty search value inserts at position zero", () => {
    compare(String.raw`"abc".replace("", "-")`);
    compare(String.raw`"".replace("", "-")`);
  });

  test("search values are literal, not patterns", () => {
    compare(String.raw`"a.c".replace(".", "-")`);
    compare(String.raw`"a*c".replace("*", "-")`);
  });

  test("matched, prefix, suffix and dollar substitutions", () => {
    compare(String.raw`"abc".replace("b", "[$&]")`);
    compare(String.raw`"abc".replace("b", "[$\u0060]")`);
    compare(String.raw`"abc".replace("b", "[$']")`);
    compare(String.raw`"abc".replace("b", "$$")`);
    compare(String.raw`"abc".replace("b", "$$[$&]$$")`);
  });

  test("capture substitutions stay literal without groups", () => {
    compare(String.raw`"abc".replace("b", "$1x")`);
    compare(String.raw`"abc".replace("b", "$<n>")`);
    compare(String.raw`"abc".replace("b", "x$")`);
  });

  test("substitutions apply at the match position", () => {
    compare(String.raw`"aXbXc".replace("Xb", "[$\u0060|$&|$']")`);
  });

  test("literal replacement callbacks receive the full input and use the result verbatim",()=>{
    compare('"abc".replace("b",function(m,i,s){"use strict";return (this===undefined)+m+i+s+"$&";})');
    compare('"abc".replace("x",function(){throw "unreached";})');
  });

  test("non-string replacement values remain an explicit gap", () => {
    const { value } = run(String.raw`"abc".replace("b", 7)`);
    expect(value).toMatchObject({ type: "ExecutionBoundary", kind: "unsupported",
      message: "String.replace non-string replacement values are not yet supported" });
  });
});

describe("ordered RegExp replacement", () => {
  for (const code of [
    '"aa".replace(/a+/, "b")',
    '"aa".replace(/a+/g, "b")',
    String.raw`"api:*:route*".replace(/\*/g, ".*?")`,
    '"aba".replace(/a/, "-")',
    '"abcabc".replace(/a|ab/g, "_")',
    '"abcabc".replace(/ab|a/g, "_")',
    '"xaabxaab".replace(/a+ab/g, "[$&]")',
    '"aAxaA".replace(/a+?/ig, "_")',
    '"ABC".replace(/z/i, "x")',
    '"abc".replace(/(?:)/g, "-")',
    '"".replace(/^$/g, "0")',
    '"baaa".replace(/a*/g, "_")',
    '"abba".replace(/^|$/g, "x")',
    String.raw`"aXbXc".replace(/X/g,"[$\u0060|$&|$'|$$|$1|$<name>]")`,
    '"a,a".replace(/a/g, 7)',
    '"1a2".replace(/a/)',
    '"bbb".replace(/(a)/g, () => {throw "unreached";})',
    '(() => {const r=/a/g;r.lastIndex=2;const text="aaa".replace(r,"b");return text+":"+r.lastIndex;})()',
    '(() => {const r=/a/;r.lastIndex=2;const text="aaa".replace(r,"b");return text+":"+r.lastIndex;})()',
    '(() => {const r=/a/g;r.lastIndex=2;let s="";const text=String.prototype.replace.call({toString(){s+="t";return "aa";}},r,{toString(){s+=r.lastIndex;return "x";}});return s+text+r.lastIndex;})()',
    '(() => {const r=/a/g;r.lastIndex=3;try{"x".replace(r,{toString(){throw 7;}});}catch(e){return e+r.lastIndex;}})()'
  ]) test(code, () => { compare(code); });

  test("finite input, search and replacement choices stay correlated", () => {
    const {value,context}=run(`
      const text=flag?"aaa":"aba";
      const answer=text.replace(flag?/a+/g:/b/,{toString(){return flag?"one":"two";}});
      const proof=flag?answer==="one":answer==="atwoa";
      const uncertain=answer==="one";
    `,{flag:ESBoolean()});
    expect(value).toBe(Undefined);
    expect(context.value.scope.proof).toMatchObject({value:true});
    expect(context.value.scope.uncertain).toMatchObject({value:undefined});
  });

  test("a selected match invokes the callback only on its own path",()=>{
    const {value,context}=run(`
      const r=/a/g;r.lastIndex=2;let called=false;
      const answer=(flag?"a":"b").replace(r,()=>{called=true;return "x";});
      const proof=flag ? called && answer==="x" : !called && answer==="b";
    `,{flag:ESBoolean()});
    expect(value).toBe(Undefined);
    expect(context.value.scope.proof).toMatchObject({value:true});
    expect(context.value.scope.called).toMatchObject({value:undefined});
    expect(getProperties(context.value.scope.r as TESRegExp,context).lastIndex).toMatchObject({value:0});
  });

  test("open replacement text, custom layout and lookbehind stay explicit", () => {
    const custom=createRegExpLiteral("a","g");
    custom.properties.flags=ESString("y");
    for(const code of ['"a".replace(/a/,open);',
      '"a".replace(custom,"b");','"a".replace(/(?<=a)/,"b");','"é".replace(/a/i,"b");']){
      expect(run(code,{custom,open:ESString()}).value).toMatchObject({type:"ExecutionBoundary",kind:"unsupported"});
    }
  });

  test("bounded output and substitution work retain global reset and preceding effects", () => {
    for(const [expression, text, replacement] of [
      ["text.replace(r,object);","aa","x".repeat(32769)],
      ["text.replace(r,object);","a".repeat(1024),"$&".repeat(1000)],
      ["text.replace(r,object);","a".repeat(1024),"$'".repeat(2)],
      ["text.replace(r,object);","a".repeat(4097),"x"]
    ]) {
      const {value, context}=run(`const r=/a/g;r.lastIndex=7;let seen=0;
        const object={toString(){seen+=1;return rep;}};`+expression,{text:ESString(text),rep:ESString(replacement)});
      expect(value).toMatchObject({type:"ExecutionBoundary",kind:"budget"});
      expect(context.value.scope.seen).toMatchObject({value:1});
      expect(getProperties(context.value.scope.r as TESRegExp,context).lastIndex).toMatchObject({value:0});
    }
  });
});

test("an interrupted later global match retains the last completed match index", () => {
  const {value,context}=run('const r=/a|(?:x|xx)+z/g;r.lastIndex=5;text.replace(r,"-");',
    {text:ESString("a"+"x".repeat(40))});
  expect(value).toMatchObject({type:"ExecutionBoundary",kind:"budget"});
  expect(getProperties(context.value.scope.r as TESRegExp,context).lastIndex).toMatchObject({value:1});
});

test("empty matched substitutions charge scanning even if no output is added", () => {
  const {value}=run('text.replace(/(?:)/g,rep);',{text:ESString("q".repeat(200)),rep:ESString("$&".repeat(500))});
  expect(value).toMatchObject({type:"ExecutionBoundary",kind:"budget",message:expect.stringContaining("scan")});
});

test("unknown conversion kinds and partial replacement layouts retain an explicit boundary", () => {
  for(const rep of [{type:"other"},Object.assign(ESObject(),{unknownProperties:"partial"})]){
    expect(run('"abc".replace(/a/g,rep);',{rep}).value).toMatchObject({type:"ExecutionBoundary",kind:"unsupported"});
  }
});

test("wildcard substitutions produce a pattern usable by the VM", () => {
  const {value,context}=run(String.raw`
    const pattern = new RegExp("^" + (flag?"api:*":"api:v2").replace(/\*/g,".*?") + "$");
    const matched = pattern.test("api:v1");
    const proof = flag?matched:!matched;
  `,{flag:ESBoolean()});
  expect(value).toBe(Undefined);
  expect(context.value.scope.proof).toMatchObject({value:true});
  expect(context.value.scope.matched).toMatchObject({value:undefined});
});

describe("regexp captures and callbacks",()=>{
  for(const expression of [
    '"aba".replace(/(a)|(b)/g,"<$1:$2:$3:$01:$12:$0:$00:$$>")',
    '"ab".replace(/(a)(b)/,"$2-$1-$02-$20-$10-$99")',
    '"abc".replace(/(x)?(a)/g,function(m,x,a,i,s){return x+":"+a+":"+i+":"+s;})',
    '"ab".replace(/()/g,(_,empty,i)=>i)',
    '"ab".replace(/(.)/g,function(_,v){return {toString(){return v+v;}};})',
    '(()=>{const r=/./g; r.lastIndex=3; let s=""; const out="ab".replace(r,(m,i)=>{s+=r.lastIndex;r.lastIndex=7;return i;});return s+"|"+out+"|"+r.lastIndex;})()',
    '(()=>{let trace="";try{"abc".replace(/./g,(m,i)=>{trace+=i;if(i===1)throw "stop";return m;});}catch(e){trace+=e;}return trace;})()',
    '(()=>{let s="";return "aa".replace(/a/g,()=>({toString(){s+="x";return s;}}));})()'
  ]) test(expression,()=>compare(expression));

  test("a symbolic callback result changes the text and preserves shared state",()=>{
    const {value,context}=run(`
      let visits=0;
      const result="aa".replace(/(a)/g,(m,c,i)=>{visits++;return flag?c:i;});
      const proof=visits===2 && (flag?result==="aa":result==="01");
      const unknown=result==="aa";
    `,{flag:ESBoolean()});
    expect(value).toBe(Undefined);
    expect(context.value.scope.proof).toMatchObject({value:true});
    expect(context.value.scope.unknown).toMatchObject({value:undefined});
  });
});

test("exhausting callback visits keeps earlier calls and the global reset",()=>{
  const {value,context}=run('const r=/a/g;let visits=0;text.replace(r,()=>{visits++;return "";});',
    {text:ESString("a".repeat(65))});
  expect(value).toMatchObject({type:"ExecutionBoundary",kind:"budget"});
  expect(context.value.scope.visits).toMatchObject({value:64});
  expect(getProperties(context.value.scope.r as TESRegExp,context).lastIndex).toMatchObject({value:0});
});

test("callback side effects precede unresolved replacement conversion",()=>{
  const {value,context}=run('let visited=0;"abc".replace(/./g,()=>{visited++;return open;});',{open:ESString()});
  expect(value).toMatchObject({type:"ExecutionBoundary",kind:"unsupported"});
  expect(context.value.scope.visited).toMatchObject({value:1});
});

test("a throwing callback preserves a successful sibling and does not visit later matches",()=>{
  const {value,context}=run(`
    let visited=0,caught=false,answer="";
    try { answer="abc".replace(/./g,m=>{visited++;if(flag && m==="b")throw "stop";return m;}); }
    catch(e){caught=e==="stop";}
    const proof=flag ? visited===2 && caught && answer==="" : visited===3 && !caught && answer==="abc";
  `,{flag:ESBoolean()});
  expect(value).toBe(Undefined);
  expect(context.value.scope.proof).toMatchObject({value:true});
});

test("numeric searches still consult inherited Symbol.replace before fallback", () => {
  const { getObjectPrototype } = require("../src/Object/prototype");
  const { replaceSymbol } = require("../src/Object/wellKnownSymbols");
  expect(native(`(() => {
    if (Object.hasOwn(Number.prototype, Symbol.replace)) return false;
    Object.prototype[Symbol.replace] = function () { return "hook"; };
    return "a1c".replace(1, "-") === "hook";
  })()`)).toBe(true);
  const prototype = getObjectPrototype();
  const previous = prototype.wellKnownSymbols;
  try {
    const { context } = run('function hook(){return "hook";}');
    prototype.wellKnownSymbols = new Map(previous).set(replaceSymbol, context.value.scope.hook);
    expect(run('"a1c".replace(1, "-")').value).toMatchObject({
      type: "ExecutionBoundary", kind: "unsupported",
      message: "String.replace custom Symbol.replace dispatch is not yet supported"
    });
  } finally {
    if (previous) prototype.wellKnownSymbols = previous;
    else delete prototype.wellKnownSymbols;
  }
});
