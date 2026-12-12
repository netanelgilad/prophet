import { execFileSync } from "child_process";
import { evaluateCode, isForkedCompletion, nodeInitialExecutionContext } from "../src";
import { ESBoolean } from "../src/boolean/ESBoolean";
import { setVariablesInScope } from "../src/execution-context/ExecutionContext";
import { matches, orderedCaptureMatcher, orderedMatcher } from "../src/regexp/matcher";
import { ESString } from "../src/string/String";
import { Any, Undefined } from "../src/types";
import { assertPinnedNode } from "./commonjs/oracle";

beforeAll(assertPinnedNode);
const node = process.env.PROPHET_NODE_BINARY || process.execPath;
function run(source: string, inputs: Record<string, Any> = {}) {
  return evaluateCode(source, setVariablesInScope(nodeInitialExecutionContext, inputs));
}

for (const [name, source] of [
  ["failed child paths keep outer captures and leave inner groups undefined", `
    const p="ab-ac-ad".split(/(a)(?!(b))(.)/g);
    const proof=p.length===9 && p[0]==="ab-" && p[1]==="a" && 2 in p && p[2]===undefined &&
      p[3]==="c" && p[5]==="a" && p[6]===undefined && p[7]==="d" && p[8]==="";`],
  ["negative assertions inspect only the current position", `
    const parts="aaba".split(/(?!b)/);
    const proof=parts.length===3 && parts.join(":")==="a:ab:a" &&
      "".split(/(?!a)/).length===0 && "".split(/(?!)/).length===1;`],
  ["nested assertions retain outer alternatives and zero-width positions", `
    const p="ab".split(/(?!(?!a))(.)/);
    const proof=p.length===3 && p[0]==="" && p[1]==="a" && p[2]==="b" &&
      "Aab".split(/(?!b)(a)/i,4).join(":")===":A::a";`]
]) test("negative lookahead split " + name, () => {
  const native = execFileSync(node, ["--no-global-search-paths","-e",source+"process.stdout.write(String(proof));"],
    {encoding:"utf8",timeout:10000});
  expect(native).toBe("true");
  const [done, after] = run(source);
  expect(done).toBe(Undefined);
  expect(after.value.scope.proof).toMatchObject({value:true});
});

test("negative lookahead isolates inner writes and discards pending paths on a child match", () => {
  expect(orderedCaptureMatcher("(a)(?!(b)c)(b)", "ab")(0))
    .toStrictEqual({end:2,captures:["a",undefined,"b"]});
  expect(orderedCaptureMatcher("(?!(a|b))(.)|(a)", "a")(0))
    .toStrictEqual({end:1,captures:[undefined,undefined,"a"]});
  expect(orderedMatcher("a+(?!b)", "aab")(0)).toBe(1);
  expect(orderedMatcher("(?!(?:a|aa)*b)a", "aab")(0)).toBeUndefined();
  expect(orderedMatcher("(?!a|(?:a|aa)+z).", "a".repeat(32))(0)).toBeUndefined();
});

test("sticky attempts agree with pinned Node on nested, repeated and escaped groups", () => {
  const oracle = String.raw`
    const patterns=[/(a)(?!(b)c)(b)/y, /(?!(a|b))(.)|(a)/y, /a+(?!b)/y,
      /((?!ab).)+/y, /((a)?(?!(b)))+?/y, /(?!a|ab)(b?)/iy, /(?!(?!a))(.)/y,
      /(?!(?:a|(b))+$)(.)/y, /(?!a)?(a)/y, /(?!b)+(.)/y, /(?!a){0,2}(.)/y,
      /(?!$)(.)/y, /(?!(a*)b)(a+?)(?!b)/y, /(?!)(.)/y,
      /\\.|\((?:\?<(.*?)>)?(?!\?)/y];
    const rows=[];
    for(const re of patterns)for(const input of ["","a","b","ab","aba","aab","BaA","(a)(?:x)(?<name>..)", "\\(x(?=a)"]){
      const results=[];
      for(let i=0;i<=input.length;i++){
        re.lastIndex=i;
        const found=re.exec(input);
        results.push(found?[re.lastIndex,found.slice(1)]:null);
      }
      rows.push({source:re.source,input,ignoreCase:re.ignoreCase,results});
    }
    process.stdout.write(JSON.stringify(rows));`;
  const rows: {source:string;input:string;ignoreCase:boolean;results:([number,(string|null)[]]|null)[]}[] =
    JSON.parse(execFileSync(node, ["--no-global-search-paths","-e",oracle],{encoding:"utf8",timeout:10000}));
  expect(rows).toHaveLength(135);
  for (const row of rows) {
    const match=orderedCaptureMatcher(row.source,row.input,row.ignoreCase);
    expect(row.results.map((_,i)=>match(i))).toStrictEqual(row.results.map(item=>item===null?undefined:{
      end:item[0],captures:item[1].map(value=>value===null?undefined:value)
    }));
  }
});

test("symbolic branches retain captures and explicit unsupported siblings", () => {
  const [done,ctx]=run(`
    const parts=(flag?"ab":"ac").split(/a(?!b)(.)/);
    const proof=flag?parts.length===1&&parts[0]==="ab":parts.length===3&&parts[1]==="c";
    const uncertain=parts.length===1;
  `,{flag:ESBoolean()});
  expect(done).toBe(Undefined);
  expect(ctx.value.scope.proof).toMatchObject({value:true});
  expect(ctx.value.scope.uncertain).toMatchObject({value:undefined});
  const [mixed]=run('const n="ac".split(flag?/a(?!b)/:/a(?=c)/).length;',{flag:ESBoolean()});
  if (!isForkedCompletion(mixed)) throw Error("expected a mixed result");
  expect(mixed.consequent[1].value.scope.n).toMatchObject({value:2});
  expect(mixed.alternate[0]).toMatchObject({type:"ExecutionBoundary",kind:"unsupported"});
});

test("assertion attempts charge the same work, slot and nesting limits as the outer scan", () => {
  expect(()=>orderedMatcher("(?!(?:a|aa)+z).","a".repeat(32))(0)).toThrow(/work/);
  expect(()=>orderedMatcher("(?!(?:a|a|a)+z).","a".repeat(4096))(0)).toThrow(/pending continuations/);
  expect(orderedCaptureMatcher("(?!"+"()".repeat(32)+"z).","a")(0)).toStrictEqual({end:1,captures:new Array(32).fill(undefined)});
  expect(()=>orderedCaptureMatcher("(?!"+"()".repeat(33)+"z).","a")).toThrow(/capture count/);
  expect(()=>orderedCaptureMatcher("(?!".repeat(33)+"z"+")".repeat(33),"a")).toThrow(/nesting/);
  for(const [pattern,budget] of [["(?!a+z).","work"],["(?!"+"()".repeat(30)+"z).","capture slots"]]){
    const [done]=run("text.split(new RegExp(pattern));",{pattern:ESString(pattern),text:ESString("a".repeat(512))});
    expect(done).toMatchObject({type:"ExecutionBoundary",kind:"budget",message:expect.stringContaining(budget)});
  }
});

test("other lookarounds, backreferences and Boolean NFA assertions remain unsupported", () => {
  expect(()=>matches("(?!a)b","b")).toThrow(/lookaround/);
  for (const pattern of ["(?=a)","(?<=a)","(?<!a)","(?!(a)\\1)","(?<name>a)"]) {
    expect(()=>orderedCaptureMatcher(pattern,"ab")).toThrow(/does not yet support/);
  }
});
