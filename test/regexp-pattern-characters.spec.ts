import { evaluateCode, isForkedCompletion, nodeInitialExecutionContext } from "../src";
import { ESBoolean } from "../src/boolean/ESBoolean";
import { setVariablesInScope } from "../src/execution-context/ExecutionContext";
import { matches, orderedCaptureMatcher, orderedMatcher } from "../src/regexp/matcher";
import { resolveBoolean } from "../src/symbolic";
import { TESBoolean, Undefined } from "../src/types";
import { assertPinnedNode, compareModule } from "./commonjs/oracle";

beforeAll(assertPinnedNode);

for (const source of [
  'const r=/(\\[[^[\\]]*])/g;const a=r.exec("x[y][]"),b=r.exec("x[y][]");module.exports=a[1]==="[y]"&&a.index===1&&b[1]==="[]"&&r.lastIndex===6&&r.exec("x[y][]")===null&&r.lastIndex===0;',
  'module.exports=/^x{o}x$/.test("x{o}x") && /^{]}/i.test("{]}") && /^{2x}$/.test("{2x}");',
  'module.exports=new RegExp("a{999999,0x}").test("a{999999,0x}") && !/a{1,}/.test("b");',
  'module.exports="a]b}c{d".split(/[]}]/).length===1 && "a]b}c{d".split(/]|}|{/).join("")==="abcd";',
  'module.exports="a}b]c{".replace(/}|]|{/g,"!") === "a!b!c!";',
  'module.exports=/^]{2,3}?}$/.test("]]}") && !/^]{2,3}?}$/.test("]}") && /^{]{2}{2x}/.test("{]]{2x}");',
  'module.exports=/^a{2,3x}$/.test("a{2,3x}") && /^a{,2}$/.test("a{,2}") && /^a{2,}$/.test("aaa");'
]) test("Annex B pattern characters " + source, () => {
  expect(compareModule(source).loaded).toMatchObject({type:"boolean",value:true});
});

for (const flags of ["u","v"]) for (const pattern of ["]","}","{","a{2x}","a{3,"]) {
  test("Unicode syntax rejects " + pattern + " with " + flags, () => {
    const source = 'try{new RegExp('+JSON.stringify(pattern)+',"'+flags+'");module.exports=false;}catch(e){module.exports=e instanceof SyntaxError;}';
    expect(compareModule(source).loaded).toMatchObject({type:"boolean",value:true});
  });
}

test("incomplete braces stay literal but real quantifiers require an atom and retain budgets", () => {
  for (const pattern of ["{1}", "{1,}", "{2,3}", "a{1}{1}", "a{3,2}", "^{2}"]) {
    expect(() => new RegExp(pattern)).toThrow(SyntaxError);
    expect(() => matches(pattern,"")).toThrow(/syntax|assertion/);
    expect(() => orderedMatcher(pattern,"")).toThrow(/syntax|assertion/);
  }
  for (const pattern of ["x{129}","]{129,}","}{0,129}"]) {
    expect(() => matches(pattern,"")).toThrow(/repetition budget/);
    expect(() => orderedCaptureMatcher(pattern,"")).toThrow(/repetition budget/);
  }
});

test("bounded legacy matcher and sticky offsets agree with pinned Node", () => {
  for (const pattern of ["{","]","}","{x}", "a{0002}", "a{,2}", "a{1,2", "a{1,2}?", "a{1}{x}",
    "]{2}", "}{1,}", "{+","a{999x}", "\\{1}", "a{2,3x}", "1}}", "^{{2}$", "[a]]", "x|]"]) {
    for (const text of ["","a","aa","]]", "}}", "a{,2}","{{","a{999x}","a{1,2","a{2,3x}", "a{x}", "a]", "{1}"]) {
      const sticky = new RegExp(pattern,"y");
      expect(matches(pattern,text)).toBe(new RegExp(pattern).test(text));
      const run = orderedMatcher(pattern,text);
      for (let offset=0;offset<=text.length;offset++) {
        sticky.lastIndex=offset;
        expect(run(offset)).toBe(sticky.exec(text) ? sticky.lastIndex : undefined);
      }
    }
  }
});

test("conditional inputs preserve the selected lastIndex and do not prove unconditional success", () => {
  const [done,ctx]=evaluateCode('const r=/]/g,m=r.exec(flag?"a]":"a}");const proof=flag?m.index===1&&r.lastIndex===2:m===null&&r.lastIndex===0;const always=r.lastIndex===2;',
    setVariablesInScope(nodeInitialExecutionContext,{flag:ESBoolean()}));
  expect(done === Undefined).toBe(true);
  expect(resolveBoolean(ctx.value.scope.proof as TESBoolean,ctx.value.knowledge)).toBe(true);
  expect(resolveBoolean(ctx.value.scope.always as TESBoolean,ctx.value.knowledge)).toBeUndefined();
});

test("a bounded repeat failure cannot erase the matching sibling",()=>{
  const [done]=evaluateCode('if(flag)/]{129}/.test("");const proof=/]{129x}/.test("]{129x}");',
    setVariablesInScope(nodeInitialExecutionContext,{flag:ESBoolean()}));
  if (!isForkedCompletion(done)) throw Error("Expected fork");
  expect(done.consequent[0]).toMatchObject({kind:"budget"});
  expect(done.alternate[1].value.scope.proof).toMatchObject({value:true});
});
