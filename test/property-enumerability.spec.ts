import {evaluateCode,isForkedCompletion,nodeInitialExecutionContext} from "../src";
import {ESBoolean} from "../src/boolean/ESBoolean";
import {setVariablesInScope} from "../src/execution-context/ExecutionContext";
import {resolveBoolean} from "../src/symbolic";
import {TESBoolean,Undefined} from "../src/types";
import {assertPinnedNode,compareModule} from "./commonjs/oracle";

beforeAll(assertPinnedNode);
for(const [title,source] of [
  ["own, inherited and hidden data",`
    const o=Object.create({inherited:1});o.visible=undefined;
    Object.defineProperty(o,"hidden",{value:true});
    module.exports=o.propertyIsEnumerable("visible") && !o.propertyIsEnumerable("inherited") &&
      !o.propertyIsEnumerable("hidden") && !o.propertyIsEnumerable("missing");
  `],
  ["no getter invocation",`
    let reads=0;function f(){}
    Object.defineProperty(f,"x",{get:function(){reads++;return 42;},enumerable:true});
    module.exports=f.propertyIsEnumerable("x") && !f.propertyIsEnumerable("name") && reads===0;
  `],
  ["key conversion before rejecting a null receiver",`
    const read=Object.prototype.propertyIsEnumerable;let count=0;
    const key={toString:function(){count++;throw 42;}};
    try{read.call(null,key);}catch(e){if(e===42)count++;}
    module.exports=count===2 && read.call("xy",1) && !read.call("xy","length") &&
      !read.call(true,"valueOf") && read.length===1 && read.name==="propertyIsEnumerable";
  `]
])test(title,()=>expect(compareModule(source).loaded).toMatchObject({value:true}));

test("symbolic enumerability retains the original decision",()=>{
  const [done,ctx]=evaluateCode(`
    const o={};Object.defineProperty(o,"key",{value:7,enumerable:flag});
    const result=o.propertyIsEnumerable("key");
    const proof=flag?result:!result;
  `,setVariablesInScope(nodeInitialExecutionContext,{flag:ESBoolean()}));
  expect(done).toBe(Undefined);
  expect(ctx.value.scope.proof).toMatchObject({value:true});
  expect(resolveBoolean(ctx.value.scope.result as TESBoolean)).toBeUndefined();
});

test("partial receivers preserve the ordinary sibling",()=>{
  const [done]=evaluateCode("const proof=Object.prototype.propertyIsEnumerable.call(flag?Math:{x:1},'x');",
    setVariablesInScope(nodeInitialExecutionContext,{flag:ESBoolean()}));
  if(!isForkedCompletion(done))throw Error("Expected incomplete descriptor");
  expect(done.consequent[0]).toMatchObject({kind:"unsupported"});
  expect(done.alternate[1].value.scope.proof).toMatchObject({value:true});
});
