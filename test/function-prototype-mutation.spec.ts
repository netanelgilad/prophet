import { evaluateCode, isForkedCompletion, nodeInitialExecutionContext } from "../src";
import { ESBoolean } from "../src/boolean/ESBoolean";
import { setVariablesInScope } from "../src/execution-context/ExecutionContext";
import { resolveBoolean } from "../src/symbolic";
import { TESBoolean, Undefined } from "../src/types";
import { assertPinnedNode, compareModule } from "./commonjs/oracle";

beforeAll(assertPinnedNode);

for (const [title, source] of [
  ["inherited receiver, aliases, own writes and construction", `
    function A(){return 3;} function B(){}
    const alias=A, initial=A.prototype;
    B.read=function(){return this.count;};
    const returned=Object.setPrototypeOf(A,B);
    A.count=4;
    B.later=5;
    const instance=new A();
    module.exports=returned===alias && alias.read()===4 && A.later===5 &&
      A.prototype===initial && instance instanceof A && !(instance instanceof B) &&
      A instanceof Function && A()===3 && A.name==="A" && A.call(null)===3;
  `],
  ["replacement and cycle failure leave the right links", `
    function A(){} function B(){} function C(){}
    A.x=1; B.y=2; C.z=3;
    Object.setPrototypeOf(A,B);
    Object.setPrototypeOf(B,C);
    const before=A.z;
    let count=0;
    try{Object.setPrototypeOf(A,A);}catch(e){if(e instanceof TypeError)count++;}
    try{Object.setPrototypeOf(C,A);}catch(e){if(e instanceof TypeError)count++;}
    const retained=A.y===2 && !("x" in C);
    Object.setPrototypeOf(A,C);
    module.exports=before===3 && retained && count===2 && !("y" in A) &&
      A.z===3 && Object.setPrototypeOf(A,C)===A;
  `]
]) test("function prototype "+title,()=>{
  expect(compareModule(source).loaded).toMatchObject({value:true});
});

for (const [title, source] of [
  ["opposing links and a conditional cycle", `
    function A(){} function B(){}
    A.x=1; B.y=2;
    if(flag)Object.setPrototypeOf(A,B);else Object.setPrototypeOf(B,A);
    const missing=!("missing" in A) && B.missing===undefined;
    let observed=false;
    try{Object.setPrototypeOf(B,A);}catch(e){observed=e instanceof TypeError;}
    const proof=missing && (flag ? observed && A.y===2 && !("x" in B)
                                : !observed && B.x===1 && !("y" in A));
  `],
  ["conditional assignment and retained default", `
    function A(){} function B(){}
    const alias=A;
    B.key=1;
    if(flag)Object.setPrototypeOf(A,B);
    alias.own=2;
    const observed="key" in A;
    const proof=alias.own===2 && A instanceof Function &&
      (flag ? observed && alias.key===1 : !observed && alias.key===undefined);
  `]
]) test("function prototype "+title,()=>{
  for(const flag of [true,false]){
    expect(compareModule("const flag="+flag+";"+source+"module.exports=proof;").loaded).toMatchObject({value:true});
  }
  const [done,after]=evaluateCode(source,setVariablesInScope(nodeInitialExecutionContext,{flag:ESBoolean()}));
  expect(done).toBe(Undefined);
  expect(after.value.scope.proof).toMatchObject({value:true});
  expect(resolveBoolean(after.value.scope.observed as TESBoolean,[])).toBeUndefined();
});

for (const target of ["Object","()=>1","A.bind(null)","{}"]) {
  test("unmodeled function prototype mutation preserves sibling for "+target,()=>{
    const [done]=evaluateCode(`
      function A(){} function B(){}
      B.x=1;
      Object.setPrototypeOf(flag?(${target}):A,B);
      const proof=A.x===1;
    `,setVariablesInScope(nodeInitialExecutionContext,{flag:ESBoolean()}));
    if(!isForkedCompletion(done))throw Error("Expected guarded stop");
    expect(done.consequent[0]).toMatchObject({type:"ExecutionBoundary",kind:"unsupported"});
    expect(done.alternate[1].value.scope.proof).toMatchObject({value:true});
  });
}

test("resetting to Function.prototype removes only inherited members",()=>{
  expect(compareModule(`
    function A(){} function B(){}
    A.own=1; B.extra=2;
    Object.setPrototypeOf(A,B);
    const before=A.extra;
    const reset=Object.setPrototypeOf(A,Function.prototype);
    module.exports=before===2 && reset===A && !("extra" in A) && A.own===1 &&
      A instanceof Function && new A() instanceof A;
  `).loaded).toMatchObject({value:true});
});

test("walk budget applies to the proposed chain even when built in forward order",()=>{
  const names=Array.from({length:129},(_,i)=>"f"+i);
  const declarations=names.map(name=>"function "+name+"(){}").join("\n");
  const links=names.slice(1).map((name,i)=>"Object.setPrototypeOf("+names[i]+","+name+");");
  const [done]=evaluateCode(declarations+links.join("\n")+"function tail(){} Object.setPrototypeOf(tail,f0);",
    nodeInitialExecutionContext);
  expect(done).toMatchObject({type:"ExecutionBoundary",kind:"budget"});
});
