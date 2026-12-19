import { evaluateCode, isForkedCompletion, nodeInitialExecutionContext } from "../src";
import { ESBoolean } from "../src/boolean/ESBoolean";
import { setVariablesInScope } from "../src/execution-context/ExecutionContext";
import { ESString } from "../src/string/String";
import { assertPinnedNode, compareModule } from "./commonjs/oracle";

beforeAll(assertPinnedNode);
test("JSON.parse preserves fresh data, own __proto__ keys and duplicates",()=>{
  const source=`
    const parse=JSON.parse;
    const text='{"a":1,"__proto__":{"p":1},"a":[null,true,"text",-12.5]}';
    const x=parse(text), y=parse.call(null,text);
    x.a[1]=false;
    module.exports=parse.name==="parse" && parse.length===2 && Object.getPrototypeOf(JSON)===Object.prototype &&
      Object.getPrototypeOf(x)===Object.prototype && x.__proto__.p===1 && x.p===undefined &&
      Object.keys(x).join(",")==="a,__proto__" && x!==y && y.a!==x.a &&
      y.a[0]===null && y.a[1]===true && y.a[2]==="text" && y.a[3]===-12.5;
  `;
  expect(compareModule(source).loaded).toMatchObject({value:true});
});

test("JSON.parse preserves SyntaxError and does not strip module BOMs",()=>{
  const source=`
    let caught=0;
    try {JSON.parse("\\uFEFF{}");} catch(e){if(e instanceof SyntaxError)caught++;}
    try {JSON.parse("[0,]");} catch(e){if(e instanceof SyntaxError)caught++;}
    module.exports=caught===2 && JSON.parse(" 42 ")===42 && JSON.parse("false")===false;
  `;
  expect(compareModule(source).loaded).toMatchObject({value:true});
});

test("a finite symbolic text choice preserves the success and failure conditions",()=>{
  const [,ctx]=evaluateCode(`
    let result=false;
    const text=flag?'{"ok":true}':'{';
    try {result=JSON.parse(text).ok===true && flag;} catch(e){result=e instanceof SyntaxError && !flag;}
    const proof=result;
  `,setVariablesInScope(nodeInitialExecutionContext,{flag:ESBoolean()}));
  expect(ctx.value.scope.proof).toMatchObject({value:true});
});

for(const expr of ["JSON.parse(text)", "JSON.parse('1',function(){return 2;})", "JSON.stringify", "JSON.parse.name=1",
  "JSON.parse({})", "JSON.parse(deep)", "JSON.parse(large)"]) {
  test("unsupported JSON operation retains its sibling "+expr,()=>{
    const [done]=evaluateCode(`
      let ok=false;
      if(flag){${expr};}else ok=JSON.parse("true");
    `,setVariablesInScope(nodeInitialExecutionContext,{flag:ESBoolean(),text:ESString(),
      deep:ESString("[".repeat(130)+"0"+"]".repeat(130)),large:ESString(" ".repeat(65536)+"1")}));
    if(!isForkedCompletion(done))throw Error("Expected a guarded completion");
    expect(done.consequent[0]).toMatchObject({kind:expr.includes("deep")||expr.includes("large")?"budget":"unsupported"});
    expect(done.alternate[1].value.scope.ok).toMatchObject({value:true});
  });
}
