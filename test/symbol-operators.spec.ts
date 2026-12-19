import { evaluateCode, isForkedCompletion, nodeInitialExecutionContext } from "../src";
import { ESBoolean } from "../src/boolean/ESBoolean";
import { setVariablesInScope } from "../src/execution-context/ExecutionContext";
import { assertPinnedNode, compareModule } from "./commonjs/oracle";
import { Undefined } from "../src/types";

beforeAll(assertPinnedNode);

const operators = ["+", "-", "*", "/", "%", "**", "<", ">", "<=", ">=", "|", "&", "^", "<<", ">>", ">>>"];
for (const operator of operators) test("Symbol numeric operands for " + operator, () => {
  const source = `
    const key=Symbol.iterator;
    let trace="", errors=0;
    function record(tag, value) { trace+=tag; return value; }
    try { record("a",key) ${operator} record("b",2); } catch (e) { if(e instanceof TypeError) errors++; }
    try { record("c",2) ${operator} record("d",key); } catch (e) { if(e instanceof TypeError) errors++; }
    module.exports=trace==="abcd" && errors===2;
  `;
  expect(compareModule(source).loaded).toMatchObject({ value: true });
});

for (const expr of ["+s", "-s", "~s", "s++", "--s", "++s", "s--", "s(inc())",
  "a.length=s", "m+=s", "m<<=s", "m|=s", "'x'+s"]) test("Symbol rejects " + expr, () => {
  const source = `
    let s=Symbol.toStringTag, a=[1,2], m=2, caught=false, count=0;
    function inc(){count++;return 1;}
    try { ${expr}; } catch (e) { caught=e instanceof TypeError; }
    module.exports=caught && s===Symbol.toStringTag && a.length===2 && a[1]===2 &&
      m===2 && count===${expr==="s(inc())" ? 1 : 0};
  `;
  expect(compareModule(source).loaded).toMatchObject({ value: true });
});

for (const expr of ["x-1","1*x","x>1","1<=x","+x","-x","x++","++x","a.length=x","x+1"]) {
  test("joined Symbol and Number for " + expr, () => {
    const [done,ctx]=evaluateCode(`
      let x=flag?Symbol.iterator:2;
      const a=[1,2,3];
      let caught=false;
      try { ${expr}; } catch(e) { caught=e instanceof TypeError; }
      const proof=flag?caught && x===Symbol.iterator && a.length===3:!caught;
    `,setVariablesInScope(nodeInitialExecutionContext,{flag:ESBoolean()}));
    expect(done).toBe(Undefined);
    expect(ctx.value.scope.proof).toMatchObject({value:true});
  });
}

for(const expr of ["s+o","o-s","o<s","s>=o"])test("do not skip object coercion for " + expr,()=>{
  const [done]=evaluateCode(`
    let mark=0;
    const o={valueOf(){mark++;throw 1;}},s=Symbol.iterator;
    if(flag){ ${expr}; }else mark=2;
  `,setVariablesInScope(nodeInitialExecutionContext,{flag:ESBoolean()}));
  if(!isForkedCompletion(done))throw Error("Expected a guarded conversion");
  expect(done.consequent[0]).toMatchObject({kind:"unsupported"});
  expect(done.alternate[1].value.scope.mark).toMatchObject({value:2});
});

for (const expr of ["x+1","x-1","-x","x()","x++","a.length=x"]) {
  test("unregistered symbol-shaped value cannot justify a guest error for " + expr,()=>{
    const [done]=evaluateCode(`
      let x=opaque;
      const a=[];
      let status=0;
      if(flag) { try { ${expr}; } catch(e){ status=1; } } else status=2;
    `,setVariablesInScope(nodeInitialExecutionContext,{flag:ESBoolean(),opaque:{type:"symbol"}}));
    if(!isForkedCompletion(done))throw Error("Expected an unclassified value");
    expect(done.consequent[0]).toMatchObject({kind:"unsupported"});
    expect(done.consequent[1].value.scope.status).toMatchObject({value:0});
    expect(done.alternate[1].value.scope.status).toMatchObject({value:2});
  });
}

test("a missing numeric operation on one path cannot erase the Symbol throw",()=>{
  const [done]=evaluateCode(`
    const x=flag?Symbol.iterator:1;
    let caught=false;
    try{x**2;}catch(e){caught=e instanceof TypeError;}
  `,setVariablesInScope(nodeInitialExecutionContext,{flag:ESBoolean()}));
  if(!isForkedCompletion(done))throw Error("Expected the unsupported numeric path");
  expect(done.consequent[1].value.scope.caught).toMatchObject({value:true});
  expect(done.alternate[0]).toMatchObject({kind:"unsupported"});
});
