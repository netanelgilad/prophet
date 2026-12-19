import { dirname } from "path";
import { evaluateCode, isForkedCompletion, nodeInitialExecutionContext } from "../src";
import { ESBoolean } from "../src/boolean/ESBoolean";
import { runFile } from "../src/cli/runtime";
import { setVariablesInScope } from "../src/execution-context/ExecutionContext";
import { resolveBoolean } from "../src/symbolic";
import { TESBoolean, Undefined } from "../src/types";
import { assertPinnedNode, compareModule, nodeModuleObservation, withModuleFixture } from "./commonjs/oracle";

beforeAll(assertPinnedNode);

for (const [name,body] of [
  ["constructor and prototype identity", `
    const C=typeof AggregateError==="undefined"?undefined:AggregateError;
    const p=C.prototype;
    module.exports=typeof C==="function" && C!==Error && C.name==="AggregateError" && C.length===2 &&
      p.constructor===C && p.name==="AggregateError" && p.message==="" && p.toString()==="AggregateError" &&
      Object.getPrototypeOf(C)===Error && Reflect.getPrototypeOf(p)===Error.prototype;
  `],
  ["ordinary prototype traversal", `
    const C=AggregateError;
    module.exports=C.prototype instanceof Error && !(C.prototype instanceof C) &&
      !(new Error() instanceof C) && C instanceof Function;
  `],
  ["arguments throw before call or construction", `
    let n=0;
    function fail(){throw ++n;}
    try{AggregateError(fail());}catch(e){n+=e;}
    try{new AggregateError([],fail());}catch(e){n+=e;}
    module.exports=n===6;
  `]
]) test("AggregateError "+name,()=>{
  expect(compareModule(body).loaded).toMatchObject({value:true});
});

test("the intrinsic is shared by Node globals and survives replacement of the binding",()=>{
  const source=`
    const C=AggregateError;
    const ok=globalThis.AggregateError===C && global.AggregateError===C && "AggregateError" in global;
    global.AggregateError=Error;
    module.exports=ok && AggregateError===Error && C.prototype.constructor===C && C!==Error;
  `;
  withModuleFixture(source,file=>{
    expect(nodeModuleObservation(file)).toMatchObject({kind:"return",value:{value:true}});
    const result=runFile({script:file,args:[],runtime:"node@24.21.0",maxSteps:100000},dirname(file));
    expect(result.completion).toMatchObject({value:true});
  });
});

test("the selected error family remains correlated with the prototype and constructor",()=>{
  const code=`
    const C=flag?AggregateError:TypeError;
    const belongs=C.prototype.constructor===AggregateError;
    const proof=Object.getPrototypeOf(C)===Error && (flag?belongs:!belongs);
  `;
  for(const flag of [true,false]){
    expect(compareModule("const flag="+flag+";"+code+"module.exports=proof;").loaded).toMatchObject({value:true});
  }
  const [done,ctx]=evaluateCode(code,setVariablesInScope(nodeInitialExecutionContext,{flag:ESBoolean()}));
  expect(done===Undefined).toBe(true);
  expect(ctx.value.scope.proof).toMatchObject({value:true});
  expect(resolveBoolean(ctx.value.scope.belongs as TESBoolean)).toBeUndefined();
});

for(const operation of [
  "C(++n)", "new C([],++n)", "C.call(null,++n)", "C.apply(null,[++n])",
  "C.name=1","C.length=1","C.prototype={}","C.call=1","C.apply=1","C.extra=1","C.caller",
  "p.name=1","p.message=1","p.constructor=1","p.toString=1","p.errors",
  "Object.keys(C)","Object.keys(p)","Object.getOwnPropertyDescriptor(C,'prototype')",
  "Object.getOwnPropertyDescriptor(p,'message')","Object.defineProperty(p,'name',{value:1})",
  "Object.setPrototypeOf(C,Error)","Object.setPrototypeOf(p,{})","Object.create(p)",
  "function F(){}F.prototype=C;const x=new F();x.length=8;",
  "function F(){}F.prototype=p;const x=new F();x.name=8;"
])test("AggregateError preserves the successful sibling for "+operation,()=>{
  const [done]=evaluateCode(`
    const C=AggregateError,p=C.prototype;
    let n=0,proof=false;
    if(flag){try{${operation};}catch(err){n=99;}}else proof=p.constructor===C;
  `,setVariablesInScope(nodeInitialExecutionContext,{flag:ESBoolean()}));
  if(!isForkedCompletion(done))throw Error("Expected a guarded operation");
  expect(done.consequent[0]).toMatchObject({kind:"unsupported"});
  expect(done.consequent[1].value.scope.n).toMatchObject({value:operation.includes("++n")?1:0});
  expect(done.alternate[1].value.scope.proof).toMatchObject({value:true});
});

test("the parent Error constructor has the Function prototype and subclasses share Error",()=>{
  const source=`
    module.exports=Object.getPrototypeOf(Error)===Function.prototype &&
      Reflect.getPrototypeOf(AggregateError)===Error && Object.getPrototypeOf(TypeError)===Error;
  `;
  expect(compareModule(source).loaded).toMatchObject({value:true});
});
