import { evaluateCode, isForkedCompletion, nodeInitialExecutionContext } from "../src";
import { ESBoolean } from "../src/boolean/ESBoolean";
import { setVariablesInScope } from "../src/execution-context/ExecutionContext";
import { ESString, getStringPrototype } from "../src/string/String";
import { assertPinnedNode, compareModule } from "./commonjs/oracle";

beforeAll(assertPinnedNode);

test("String iterator identity and shared iterator ancestry",()=>{
  const source=`
    const k=Symbol.iterator, p=Object.getPrototypeOf;
    const f=""[k], a=""[k](), b=f.call("hello"), c=String.prototype[k]();
    module.exports=String.prototype[k]===f && f!==[][k] && f.name==="[Symbol.iterator]" &&
      f.length===0 && a!==b && b!==c && p(a)===p(b) && p(c)===p(a) &&
      p(a)!==p([][k]()) && p(p(a))===p(p([][k]())) && p(p(a))===p(p(new Map()[k]()));
  `;
  expect(compareModule(source).loaded).toMatchObject({value:true});
});

test("an open string can allocate a fresh iterator without reading characters",()=>{
  const [,ctx]=evaluateCode(`
    const k=Symbol.iterator;
    const a=text[k]();
    const proof=a!==text[k]() && text[k]===""[k];
  `,setVariablesInScope(nodeInitialExecutionContext,{text:ESString()}));
  expect(ctx.value.scope.proof).toMatchObject({value:true});
});

for(const expr of ["s[k]().next()", "s[k].call({})", "s[k].name=1", "s[k]=1", "s[Symbol('Symbol.iterator')]"]) {
  test("unresolved string iteration preserves the alternate branch for "+expr,()=>{
    const [done]=evaluateCode(`
      const k=Symbol.iterator, s="value";
      let ok=false;
      if(flag){${expr};}else ok=s[k]===String.prototype[k];
    `,setVariablesInScope(nodeInitialExecutionContext,{flag:ESBoolean()}));
    if(!isForkedCompletion(done))throw Error("Expected a guarded completion");
    expect(done.consequent[0]).toMatchObject({kind:"unsupported"});
    expect(done.alternate[1].value.scope.ok).toMatchObject({value:true});
  });
}

test("a custom symbol override cannot prove intrinsic identity",()=>{
  const target=getStringPrototype(), saved=target.wellKnownSymbols;
  try {
    target.wellKnownSymbols=new Map([[{},{}]]);
    expect(evaluateCode('const f=""[Symbol.iterator];',nodeInitialExecutionContext)[0])
      .toMatchObject({kind:"unsupported"});
  } finally {
    if(saved) target.wellKnownSymbols=saved;
    else delete target.wellKnownSymbols;
  }
});

for (const body of ['n++;return "x";', 'throw "stop";']) {
  test("a replacement String.prototype conversion cannot be skipped: " + body, () => {
    const [done] = evaluateCode(`
      const p=String.prototype;
      let n=0;
      if(flag) {
        p.toString=function(){${body}};
        try { p[Symbol.iterator](); } catch(e) { if(e==="stop") n++; }
      } else n=2;
    `,setVariablesInScope(nodeInitialExecutionContext,{flag:ESBoolean()}));
    if (!isForkedCompletion(done)) throw Error("Expected a guarded conversion");
    expect(done.consequent[0]).toMatchObject({kind:"unsupported"});
    expect(done.alternate[1].value.scope.n).toMatchObject({value:2});
  });
}

test("primitive iteration cannot call a replacement String.prototype.toString", () => {
  const source=`
    let n=0;
    String.prototype.toString=function(){n++;return "x";};
    const item="a"[Symbol.iterator]();
    module.exports=typeof item==="object" && n===0;
  `;
  expect(compareModule(source).loaded).toMatchObject({value:true});
});
