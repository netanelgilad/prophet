import {createHash} from "crypto";
import {readFileSync} from "fs";
import {execFileSync} from "child_process";
import {evaluateCode, nodeInitialExecutionContext} from "../src";
import {ESBoolean} from "../src/boolean/ESBoolean";
import {setVariablesInScope} from "../src/execution-context/ExecutionContext";
import {orderedCaptureMatcher, matches} from "../src/regexp/matcher";
import {Undefined} from "../src/types";
import {assertPinnedNode, compareModule} from "./commonjs/oracle";

beforeAll(assertPinnedNode);

test("ordered assertions retain the first successful captures without reopening the assertion",()=>{
  const patterns = [
    "(?=(a+))a*b\\1","(?=(a|ab))\\1c","(?=(ab|a))\\1c","(?=(a+?))\\1",
    "(?=(a))b|a\\1","(a|(b))\\2","(?!(a))\\1b","(a)(?!\\1).",
    "(a)?\\1", "\\1(a)", "(a\\1)", "(?=(?!(b))(a))\\2",
    "(?:(a)|(b))+\\1\\2","(a)()()()()()()()()(b)\\10","(.)\\1",
    "(?=(a))?\\1","(?=(a)){1}\\1","((?=(a))a)*\\2","a|(?=b)"
  ];
  const rows: [string,string,boolean][] = [];
  for (const pattern of patterns) for (const text of ["","a","aa","aba","abc","baabac","aabb","aA","bB","éé","😀"]) {
    rows.push([pattern,text,false]);
    if (/^[a-zA-Z]*$/.test(text)) rows.push([pattern,text,true]);
  }
  const native=JSON.parse(execFileSync(process.env.PROPHET_NODE_BINARY || process.execPath,["-e",`
    const rows=JSON.parse(require("fs").readFileSync(0,"utf8"));
    process.stdout.write(JSON.stringify(rows.map(([source,text,i])=>{
      const r=new RegExp(source,i?"iy":"y");
      return Array.from({length:text.length+1},(_,at)=>{
        r.lastIndex=at;
        const m=r.exec(text);
        return m && {end:r.lastIndex,captures:m.slice(1)};
      });
    })));
  `],{input:JSON.stringify(rows),encoding:"utf8"}));
  rows.forEach(([source,text,i],index)=>{
    const match=orderedCaptureMatcher(source,text,i);
    const actual=Array.from({length:text.length+1},(_,at)=>match(at));
    expect({source,text,i,result:JSON.parse(JSON.stringify(actual))}).toEqual({source,text,i,result:native[index]});
    expect(matches(source,text,i)).toBe(native[index].some(Boolean));
  });
});

test("symbolic choices retain both capture outcomes across exec, match, split, replace and test",()=>{
  const [value,after]=evaluateCode(String.raw`
    const s = flag ? "aa" : "ab";
    const hit = /(a)\1/.test(s);
    const m = /(a)\1/.exec(s);
    const a = s.match(/(a)\1/);
    const p = s.split(/(a)\1/);
    const t = s.replace(/(?=(a))\1/g,"[$1]");
    const proof = flag ? hit && a[1] === "a" && m[0] === "aa" && p.length===3 &&
      p[1]==="a" && t==="[a][a]" : !hit && a===null && m===null && p[0]==="ab" && t==="[a]b";
    const zero = "a".replace(/(?=a)/,"b")==="ba" && "a".split(/(?=a)/).length===1 &&
      "aaa".split(/(?=a)(a)/)[1]==="a" && new RegExp("(?=a)a").test("aa");
  `,setVariablesInScope(nodeInitialExecutionContext,{flag:ESBoolean()}));
  expect((value as any).kind).toBeUndefined();
  expect(value).toBe(Undefined);
  expect(after.value.scope.hit).toMatchObject({value:undefined});
  expect(after.value.scope.proof).toMatchObject({value:true});
  expect(after.value.scope.zero).toMatchObject({value:true});
});

test("legacy decimal escapes, named references and lookbehind still stop",()=>{
  for (const pattern of ["(a)\\2","(a)\\10","\\8","[\\1]","(?<=a)","(?<a>b)\\k<a>"]) {
    expect(()=>orderedCaptureMatcher(pattern,"a")).toThrow(/does not yet support/);
  }
});

test("assertion paths and each backreference comparison share the scan work limit",()=>{
  expect(()=>orderedCaptureMatcher("(?=(?:a|aa)+z).","a".repeat(32))(0)).toThrow(/work/);
  expect(()=>orderedCaptureMatcher("(a+)\\1b","a".repeat(1800))(0)).toThrow(/work/);
});

test("the pinned property-path pattern reports quotes, numeric subscripts and empty elements",()=>{
  const file=readFileSync("node_modules/get-intrinsic/index.js");
  expect(createHash("sha256").update(file).digest("hex"))
    .toBe("9d7ffea461b855b2425a1bc0c15058ebc8c6af545f7fec4afbe062fa38c0fd47");
  const pattern=file.toString("utf8").split("var rePropName = ")[1].split(";")[0];
  expect(compareModule(`
    const path = ${pattern};
    const parts = [];
    const text = '%Map["a.b"][-2.5]..get%';
    text.replace(path, function(match, number, quote, subString) {
      parts[parts.length] = quote ? subString : number || match;
    });
    module.exports = parts.length === 5 && parts[0] === "Map" && parts[1] === "a.b" &&
      parts[2] === "-2.5" && parts[3] === "" && parts[4] === "get" && path.lastIndex === 0;
  `).loaded).toMatchObject({value:true});
});
