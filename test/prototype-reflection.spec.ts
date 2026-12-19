import { evaluateCode, isForkedCompletion, nodeInitialExecutionContext } from "../src";
import { ESBoolean } from "../src/boolean/ESBoolean";
import { setVariablesInScope } from "../src/execution-context/ExecutionContext";
import { ESObject } from "../src/Object";
import { createBufferModule } from "../src/node/buffer-module";
import { Undefined } from "../src/types";
import { assertPinnedNode, compareModule } from "./commonjs/oracle";

beforeAll(assertPinnedNode);

for(const [title, source] of [
  ["null and custom links",`
    const parent=Object.create(null),o=Object.create(parent);
    const read=Object.getPrototypeOf;
    module.exports=read(parent)===null && read(o)===parent && Reflect.getPrototypeOf(o)===parent &&
      read(Object.prototype)===null && typeof Reflect==="object" && read!==Reflect.getPrototypeOf;
  `],
  ["ordinary functions, arrays and constructors",`
    function F(){}
    module.exports=Object.getPrototypeOf(F)===Function.prototype && Reflect.getPrototypeOf([])===Array.prototype &&
      Object.getPrototypeOf(new F())===F.prototype && Object.getPrototypeOf({})===Object.prototype;
  `],
  ["only Object converts primitives",`
    let count=0;const read=Reflect.getPrototypeOf;
    try{read(1);}catch(e){if(e instanceof TypeError)count++;}
    try{read(false);}catch(e){if(e instanceof TypeError)count++;}
    try{Object.getPrototypeOf(null);}catch(e){if(e instanceof TypeError)count++;}
    try{new read({});}catch(e){if(e instanceof TypeError)count++;}
    const g=Object.getPrototypeOf;
    module.exports=count===4 && g(1)===Number.prototype && g(false)===Boolean.prototype &&
      g("")===String.prototype && g(Symbol.iterator)===Symbol.prototype && read.name==="getPrototypeOf" &&
      read.length===1 && read.prototype===undefined;
  `]
])test("prototype reflection "+title,()=>expect(compareModule(source).loaded).toMatchObject({value:true}));

test("conditional parent identity survives reflection",()=>{
  const [done,ctx]=evaluateCode(`
    const x={},y={},o=Object.create(flag?x:y);
    const p=Reflect.getPrototypeOf(o);
    const proof=flag?p===x:p===y;
  `,setVariablesInScope(nodeInitialExecutionContext,{flag:ESBoolean()}));
  expect(done).toBe(Undefined);
  expect(ctx.value.scope.proof).toMatchObject({value:true});
});

for(const [name,target] of Object.entries({
  opaque:{}, partial:Object.assign(ESObject(),{unknownProperties:"plugin"}),
  buffer:createBufferModule().Buffer
}))test("unknown links keep the sibling "+name,()=>{
  const [done]=evaluateCode('const proof=Object.getPrototypeOf(flag?target:{})===Object.prototype;',
    setVariablesInScope(nodeInitialExecutionContext,{flag:ESBoolean(),target}));
  if(!isForkedCompletion(done))throw Error("Expected a guard");
  expect(done.consequent[0]).toMatchObject({kind:"unsupported"});
  expect(done.alternate[1].value.scope.proof).toMatchObject({value:true});
});
