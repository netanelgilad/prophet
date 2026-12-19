import { dirname } from "path";
import { evaluateCode, isForkedCompletion, nodeInitialExecutionContext } from "../src";
import { ESBoolean } from "../src/boolean/ESBoolean";
import { runFile } from "../src/cli/runtime";
import { setVariablesInScope } from "../src/execution-context/ExecutionContext";
import { resolveBoolean } from "../src/symbolic";
import { TESBoolean, Undefined } from "../src/types";
import { assertPinnedNode, compareModule, nodeModuleObservation, withModuleFixture } from "./commonjs/oracle";

beforeAll(assertPinnedNode);

for(const [name,source] of [
  ["constructor and prototype identity",`
    const C=typeof ArrayBuffer==="undefined"?undefined:ArrayBuffer;
    const p=C.prototype;
    module.exports=typeof C==="function" && C!==Uint8Array && C.name==="ArrayBuffer" && C.length===1 &&
      p.constructor===C && Object.getPrototypeOf(C)===Function.prototype && Reflect.getPrototypeOf(p)===Object.prototype &&
      C instanceof Function && !(p instanceof C) && !({} instanceof C);
  `],
  ["ordinary calls evaluate arguments but never convert the length",`
    let trace="",count=0;
    const length={valueOf(){trace+="v";return 1;}};
    function read(){trace+="r";return length;}
    try{ArrayBuffer(read());}catch(e){if(e instanceof TypeError)count++;}
    try{ArrayBuffer.call(null,read());}catch(e){if(e instanceof TypeError)count++;}
    try{Reflect.apply(ArrayBuffer,null,[read()]);}catch(e){if(e instanceof TypeError)count++;}
    module.exports=count===3 && trace==="rrr";
  `],
  ["abrupt arguments precede call and construction",`
    let n=0;
    function fail(){throw ++n;}
    try{new ArrayBuffer(1,fail());}catch(e){n+=e;}
    try{ArrayBuffer(fail());}catch(e){n+=e;}
    module.exports=n===6;
  `]
])test("ArrayBuffer "+name,()=>{
  expect(compareModule(source).loaded).toMatchObject({value:true});
});

test("Node globals share the intrinsic but replacing a binding leaves its original identity intact",()=>{
  const source=`
    const C=ArrayBuffer;
    const same=globalThis.ArrayBuffer===C && global.ArrayBuffer===C && "ArrayBuffer" in global;
    global.ArrayBuffer=Array;
    module.exports=same && ArrayBuffer===Array && C!==Array && C.prototype.constructor===C;
  `;
  withModuleFixture(source,file=>{
    expect(nodeModuleObservation(file)).toMatchObject({kind:"return",value:{value:true}});
    expect(runFile({script:file,args:[],runtime:"node@24.21.0",maxSteps:100000},dirname(file)).completion)
      .toMatchObject({value:true});
  });
});

test("a symbolic constructor selection preserves the matching prototype without proving one choice",()=>{
  const source=`
    function Local(){}
    const C=flag?ArrayBuffer:Local;
    const belongs=C.prototype.constructor===ArrayBuffer;
    const proof=flag?belongs:!belongs && C===Local;
  `;
  for(const flag of [true,false]){
    expect(compareModule("const flag="+flag+";"+source+"module.exports=proof;").loaded).toMatchObject({value:true});
  }
  const [done,ctx]=evaluateCode(source,setVariablesInScope(nodeInitialExecutionContext,{flag:ESBoolean()}));
  expect(done).toBe(Undefined);
  expect(ctx.value.scope.proof).toMatchObject({value:true});
  expect(resolveBoolean(ctx.value.scope.belongs as TESBoolean)).toBeUndefined();
});

for(const operation of [
  "new C(++n)", "new C(0,{maxByteLength:++n})", "new C(length)", "C.isView", "C.extra=1",
  "C.name=1", "C.length=1", "C.prototype={}", "C.call=1", "C.apply=1", "p.constructor=1",
  "p.byteLength", "p.byteLength=1", "p.slice", "p.resizable", "p.transfer", "p.maxByteLength",
  "Object.prototype.toString.call(p)", "Object.keys(C)", "Object.keys(p)",
  "Object.getOwnPropertyDescriptor(C,'prototype')", "Object.getOwnPropertyDescriptor(p,'constructor')",
  "Object.create(p)", "function F(){} F.prototype=p;new F()", "Object.setPrototypeOf(C,null)"
])test("ArrayBuffer stops only the unsupported branch for "+operation,()=>{
  const [done]=evaluateCode(`
    const C=ArrayBuffer,p=C.prototype;
    let n=0,proof=false;
    const length={valueOf(){n+=9;return 2;}};
    if(flag){try{${operation};}catch(err){n=99;}}else proof=p.constructor===C;
  `,setVariablesInScope(nodeInitialExecutionContext,{flag:ESBoolean()}));
  if(!isForkedCompletion(done))throw Error("Expected guarded operation");
  expect(done.consequent[0]).toMatchObject({kind:"unsupported"});
  expect(done.consequent[1].value.scope.n).toMatchObject({value:operation.includes("++n")?1:0});
  expect(done.alternate[1].value.scope.proof).toMatchObject({value:true});
});
