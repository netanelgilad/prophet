import { execFileSync } from "child_process";
import { evaluateCode, nodeInitialExecutionContext, hasExecutionBoundary, isForkedCompletion, isThrownValue } from "../src";
import { setVariablesInScope } from "../src/execution-context/ExecutionContext";
import { Any, ESNumber } from "../src/types";
import { assertPinnedNode } from "./commonjs/oracle";
import { ESBoolean } from "../src/boolean/ESBoolean";
import { ESString } from "../src/string/String";
import { createRegExpLiteral } from "../src/regexp/RegExp";
import { orderedMatcher, orderedCaptureMatcher } from "../src/regexp/matcher";

beforeAll(assertPinnedNode);

const nodeBinary = process.env.PROPHET_NODE_BINARY || process.execPath;

function scope(source: string, input: { [key: string]: Any } = {}) {
  const [completion, context] = evaluateCode(source, setVariablesInScope(nodeInitialExecutionContext, input));
  expect(hasExecutionBoundary(completion)).toBe(false);
  expect(isForkedCompletion(completion)).toBe(false);
  expect(isThrownValue(completion)).toBe(false);
  expect(context.value.uncaught).toBeUndefined();
  return context.value.scope;
}

// The native oracle checks the concrete expectation independently under pinned
// Node 24.21.0. Every compare source must define `proof` as true natively.
function compare(source: string) {
  assertPinnedNode();
  const native = execFileSync(nodeBinary,
    ["-e", source + ";process.stdout.write(JSON.stringify(proof));"],
    { encoding: "utf8", timeout: 10000, env: { ...process.env, NODE_OPTIONS: "", NODE_PATH: "" } });
  expect(JSON.parse(native)).toBe(true);
  const result = scope(source);
  expect(result.proof).toMatchObject({ value: true });
  return result;
}

describe("String.prototype.split over concrete strings", () => {
  test("splits on a literal separator", () => {
    compare(`const parts = "2-5".split("-");
      const proof = parts.length === 2 && parts[0] === "2" && parts[1] === "5";`);
  });

  test("a missing separator yields the whole string", () => {
    compare(`const parts = "abc".split("x");
      const proof = parts.length === 1 && parts[0] === "abc";`);
  });

  test("an omitted separator yields the whole string", () => {
    compare(`const parts = "abc".split();
      const proof = parts.length === 1 && parts[0] === "abc";`);
  });

  test("an empty separator splits into characters", () => {
    compare(`const parts = "abc".split("");
      const proof = parts.length === 3 && parts[0] === "a" && parts[2] === "c";`);
  });

  test("an empty input yields one empty element", () => {
    compare(`const parts = "".split("-");
      const proof = parts.length === 1 && parts[0] === "";`);
  });

  test("adjacent separators keep empty elements", () => {
    compare(`const parts = "a--b".split("-");
      const proof = parts.length === 3 && parts[1] === "";`);
  });

  test("the sirv range shape destructures through the array binding pattern", () => {
    compare(`const [x, y] = "bytes=2-5".replace("bytes=", "").split("-");
      const proof = x === "2" && y === "5";`);
  });
});

function splitResult(source: string, input: Record<string, Any> = {}) {
  return evaluateCode(source, setVariablesInScope(nodeInitialExecutionContext, input));
}

describe("intrinsic RegExp split", () => {
  for (const [name, source] of [
    ["primitive separators and limits", `
      const proof="xtruey".split(true).join("|")==="x|y"&&
        "a2b".split(2,true).join("|")==="a"&&
        "anullb".split(null).join("|")==="a|b"&&"x".split(undefined,0).length===0;`],
    ["mixed separators and Unicode whitespace", String.raw`
      const p="a,  b\t,,c\u00a0d\ufeffe".split(/[\s,]+/);
      const proof=p.length===5&&p.join("|")==="a|b|c|d|e";`],
    ["leading and trailing empty strings", `
      const p=",a,,b,".split(/,+/);
      const proof=p.length===4&&p.join("|")==="|a|b|";`],
    ["greedy, lazy and bounded quantifiers", `
      const proof="xaayy".split(/a+/).join("-")==="x-yy"&&
        "xaayy".split(/a+?/).join("-")==="x--yy"&&
        "xaaa".split(/a{1,2}/).join("-")==="x--"&&
        "xaaa".split(/a{1,2}?/).join("-")==="x---";`],
    ["backtracking and leftmost alternatives", `
      const proof="xaab".split(/a+ab/).join("|")==="x|"&&
        "xaby".split(/a|ab/).join("|")==="x|by"&&
        "xaby".split(/ab|a/).join("|")==="x|y";`],
    ["nullable repeated alternatives must still advance", `
      const proof="xaaay".split(/(?:|a)*/).join("|")==="x|y"&&
        "ab".split(/(?:)/).join("|")==="a|b"&&
        "ab".split(/^|$/).join("|")==="ab"&&
        "abb".split(/b*?/).join("|")==="a|b|b";`],
    ["empty input", `
      const proof="".split(/a*/).length===0&&"".split(/x/).length===1&&"".split(/x/)[0]==="";`],
    ["the private splitter never coerces or updates lastIndex", `
      let touched=false; const index={valueOf(){touched=true;throw 1;}};
      const r=/[a-c]+/ig;r.lastIndex=index;
      const proof="xABcy".split(r).join("|")==="x|y"&&!touched&&r.lastIndex===index&&
        "a-b-c".split(/-/y).join("|")==="a|b|c";`],
    ["uint32 limit and constructed regexps", `
      const r=new RegExp("[,;]+","g");
      const proof="a,b;c".split(r,"2.5").join("|")==="a|b"&&"a,b;c".split(r,-1).length===3&&
        "a,b;c".split(r,4294967296).length===0&&"".split(/x/,0).length===0&&
        "a,b;c".split(",",1)[0]==="a";`]
  ]) test(name, () => { compare(source); });

  test("symbolic separator and limit choices preserve correlations and uncertainty", () => {
    const result=scope(`const parts="x,a;b".split(flag?/,/:/;/,flag?2:1);
      const proof=flag?parts.length===2&&parts[1]==="a;b":parts.length===1&&parts[0]==="x,a";
      const uncertain=parts[0]==="x";`,{flag:ESBoolean()});
    expect(result.proof).toMatchObject({value:true});
    expect(result.uncertain).toMatchObject({value:undefined});
  });

  test("unsupported path preserves its prior work and completing sibling", () => {
    const [done]=splitResult(`let calls=0;
      const n="a,b".split(flag?/(?<=,)/:/,/,(calls+=1)).length;`,{flag:ESBoolean()});
    if (!isForkedCompletion(done)) throw Error("expected both paths");
    expect(done.consequent[0]).toMatchObject({type:"ExecutionBoundary",kind:"unsupported"});
    expect(done.consequent[1].value.scope.calls).toMatchObject({value:1});
    expect(done.alternate[1].value.scope.n).toMatchObject({value:1});
  });

  test("unclassified operands, customized dispatch and unsupported flags stop explicitly",()=>{
    const custom=createRegExpLiteral(",","");
    Object.assign(custom.properties,{constructor:ESNumber(1)});
    for (const source of ['"a".split(/a/u);','"a".split(/(?<=a)/);','"a".split(/(?<n>a)/);',
      '"é".split(/e/i);','"x".split(custom);','open.split(/x/);','"a".split(/a/,limit);']) {
      expect(splitResult(source,{custom,open:ESString(),limit:ESNumber()})[0])
        .toMatchObject({type:"ExecutionBoundary",kind:"unsupported"});
    }
  });

  test("large inputs, patterns, repeat counts and ambiguous search respect budgets",()=>{
    for(const [source,input] of [
      ["s.split(/,/);","x".repeat(4097)],
      ["s.split(new RegExp(s));","x".repeat(513)],
      ["s.split(/x{129}/);","x"],
      ["s.split(/(?:x|xx)+z/);","x".repeat(32)]
    ])expect(splitResult(source,{s:ESString(input)})[0]).toMatchObject({type:"ExecutionBoundary",kind:"budget"});
  });
});

test("symbolic receivers retain the same delimiter choice at each cut", () => {
  const result = scope(`const input=flag?"a,b":"x;y";
    const value=input.split(flag?/,/:/;/).join(":");
    const proof=flag?value==="a:b":value==="x:y";
    const uncertain=value==="a:b";`, {flag:ESBoolean()});
  expect(result.proof).toMatchObject({value:true});
  expect(result.uncertain).toMatchObject({value:undefined});
});

test("ordered search shares work across starts and limits pending alternatives", () => {
  for (const pattern of ["x+z", "(?:x|x|x)+"]) {
    const [done]=splitResult(`s.split(new RegExp(pattern));`,
      {s:ESString("x".repeat(4096)),pattern:ESString(pattern)});
    expect(done).toMatchObject({type:"ExecutionBoundary",kind:"budget",
      message:expect.stringContaining(pattern==="x+z"?"work":"pending continuations")});
  }
  const input=ESString("x".repeat(4096));
  expect(scope('const n=input.split(/x+/).length;',{input}).n).toMatchObject({value:2});
});

test("custom symbol slots and limit conversion hooks remain explicit", () => {
  const custom=Object.assign(createRegExpLiteral(",",""),{
    wellKnownSymbols:new Map([[{name:"Symbol.split"},ESNumber(0)]])
  });
  for(const source of ['"x".split(custom);','"a".split(/a/,{valueOf(){return 1;}});']){
    expect(splitResult(source,{custom})[0]).toMatchObject({type:"ExecutionBoundary",kind:"unsupported"});
  }
});

test("legacy segmented strings keep character splits and reject cross-segment guesses", () => {
  const input=ESString([ESString("ab"),ESString(),ESString("cd")]);
  const state=scope('const parts=input.split("");',{input});
  expect(state.parts).toMatchObject({shape:{kind:"segments"}});
  for(const source of ['input.split("bc");','input.split(/bc/);','input.split("",1);']) {
    expect(splitResult(source,{input})[0]).toMatchObject({type:"ExecutionBoundary",kind:"unsupported"});
  }
  const large=ESString([ESString("a".repeat(65536))]);
  expect(splitResult('input.split("");',{input:large})[0]).toMatchObject({type:"ExecutionBoundary",kind:"budget"});
});

describe("capture groups in split",()=>{
  for(const [name,source] of [
    ["nested parentheses in opening order",String.raw`
      const p="a:b/c".split(/((:)(b))(\/)/);
      const proof=p.length===6&&p.join("|")==="a|:b|:|b|/|c";`],
    ["unmatched groups are present undefined, not holes",`
      const p="a,b;c".split(/(,)|(;)/);
      const proof=p.length===7&&p[0]==="a"&&p[1]===","&&p[2]===undefined&&2 in p&&
        p[3]==="b"&&p[4]===undefined&&4 in p&&p[5]===";"&&p[6]==="c";`],
    ["a quantified atom resets all nested captures on the last iteration",`
      const p="XbaY".split(/((a)|(b))+/);
      const proof=p.length===5&&p[0]==="X"&&p[1]==="a"&&p[2]==="a"&&p[3]===undefined&&p[4]==="Y";`],
    ["backtracking restores captures and leaves failed alternatives empty",`
      const p="zaab!".split(/((a+)bq|(a+))ab/);
      const proof=p.length===5&&p[0]==="z"&&p[1]==="a"&&p[2]===undefined&&p[3]==="a"&&p[4]==="!";`],
    ["anchors and empty captures",`
      const p="ab".split(/()/);
      const proof=p.length===3&&p[0]==="a"&&p[1]===""&&p[2]==="b"&&
        "".split(/()/).length===0&&"ab".split(/(^)|($)/).length===1&&
        "abc".split(/^(a)/).join("|")==="|a|bc"&&"abc".split(/(c)$/).join("|")==="ab|c|";`],
    ["a limit can end between captures",`
      const p="a,b".split(/(,)|(x)/,3);
      const proof=p.length===3&&p[0]==="a"&&p[1]===","&&p[2]===undefined&&2 in p&&
        "a,b".split(/(,)/,1).join("|")==="a"&&"a,b".split(/(,)/,2).join("|")==="a|,";`],
    ["optional captures distinguish absent from empty",`
      const p="xabcyacy".split(/a(b)?()c/);
      const proof=p.length===7&&p[1]==="b"&&p[2]===""&&p[4]===undefined&&p[5]==="";`],
    ["lazy priority and case-insensitive capture spelling",`
      const r=/(a+?)(a*)/ig;r.lastIndex=8;
      const p="xAAay".split(r);
      const proof=p.join("|")==="x|A|Aa|y"&&r.lastIndex===8;`],
    ["path tokens",String.raw`
      const p="foo/:key/bar".split(/(\/:)([A-Za-z]+)/);
      const proof=p.length===4&&p.join("|")==="foo|/:|key|/bar";`]
  ])test(name,()=>{compare(source);});

  test("symbolic branch and limit choices keep capture positions correlated",()=>{
    const value=scope(`const input=flag?"A,B":"A;B";const p=input.split(/(,)|(;)/,flag?2:4);
      const proof=flag?p.length===2&&p[1]===",":p.length===4&&p[1]===undefined&&p[2]===";"&&p[3]==="B";
      const uncertain=p[1]===",";`,{flag:ESBoolean()});
    expect(value.proof).toMatchObject({value:true});
    expect(value.uncertain).toMatchObject({value:undefined});
  });

  test("legacy escapes, lookbehind and named groups remain explicit",()=>{
    for(const source of [String.raw`"aaa".split(/(a)\2/);`,'"aaa".split(/(?<=a)(a)/);','"aaa".split(/(?<letter>a)/);']){
      expect(splitResult(source)[0]).toMatchObject({type:"ExecutionBoundary",kind:"unsupported"});
    }
  });
});

test("capture matcher is sticky, isolates attempts, and leaves capture-free replacement guarded",()=>{
  const match=orderedCaptureMatcher("((a)|(b))+","!abba#b");
  expect(match(0)).toBeUndefined();
  expect(match(1)).toEqual({end:5,captures:["a","a",undefined]});
  expect(match(6)).toEqual({end:7,captures:["b",undefined,"b"]});
  expect(match(7)).toBeUndefined();
  expect(orderedCaptureMatcher("()","")(0)).toEqual({end:0,captures:[""]});
  expect(orderedMatcher("a+","!aa")(1)).toBe(3);
  expect(()=>orderedMatcher("(a)","a")).toThrow(/capturing groups/);
});

test("capture storage, copied text and split output are bounded across one scan",()=>{
  expect(()=>orderedCaptureMatcher("()".repeat(33),"a")).toThrow(/capture count/);
  for(const [pattern,text,budget] of [
    ["()".repeat(30)+"a","a".repeat(320),"capture slots"],
    ["(".repeat(17)+"a+"+")".repeat(17),"a".repeat(4096),"capture text"],
    ["(a)()()","a".repeat(4096),"pieces"]
  ]) {
    const [done]=splitResult("text.split(new RegExp(pattern));",{text:ESString(text),pattern:ESString(pattern)});
    expect(done).toMatchObject({type:"ExecutionBoundary",kind:"budget",message:expect.stringContaining(budget)});
  }
  expect(scope("const n=text.split(/(a)()()/,2).length;",{text:ESString("a".repeat(4096))}).n)
    .toMatchObject({value:2});
});

test("sticky captures match pinned Node at every offset of small adversarial strings",()=>{
  // Closed fixtures only. No application pattern or input reaches native RegExp.
  const oracle=String.raw`
    const patterns=[/(a|(b))+/y, /((a+)(b)?)+/y, /((a)?b?){1,3}/y, /((ab)|(a)b?)+?b/y,
      /(a?)(a*)/y, /((a)|())*/y, /((a)|(b))+(a)/y, /((a)*)+b/y, /^(a)?(b)?$/y,
      /()|([ab])/y, /((?:a|(b))*)a/y, /(a(b)?)+?(b|$)/y, /(.)(.)?/y, /(a)(?:(b)|(a))*/iy];
    const rows=[];
    for(const r of patterns)for(const text of ["","a","b","ab","aaab","abba","aABa","a😀b"]){
      const expected=[];
      for(let i=0;i<=text.length;i++){
        r.lastIndex=i;
        const result=r.exec(text);
        expected.push(result?[r.lastIndex,result.slice(1)]:null);
      }
      rows.push({pattern:r.source,text,ignoreCase:r.ignoreCase,expected});
    }
    process.stdout.write(JSON.stringify(rows));
  `;
  const rows: {pattern:string;text:string;ignoreCase:boolean;expected:([number,(string|null)[]]|null)[]}[] =
    JSON.parse(execFileSync(nodeBinary,["--no-global-search-paths","-e",oracle],{encoding:"utf8",timeout:10000}));
  expect(rows).toHaveLength(112);
  for(const row of rows) {
    if(row.ignoreCase && row.text==="a😀b"){
      expect(()=>orderedCaptureMatcher(row.pattern,row.text,true)).toThrow(/non-ASCII/);
      continue;
    }
    const match=orderedCaptureMatcher(row.pattern,row.text,row.ignoreCase);
    const actual=row.expected.map((_,start)=>match(start));
    expect(actual).toStrictEqual(row.expected.map(item=>item===null?undefined:{
      end:item[0],captures:item[1].map(capture=>capture===null?undefined:capture)
    }));
  }
});
