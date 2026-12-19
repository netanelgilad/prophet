import {evaluateCode,isForkedCompletion,nodeInitialExecutionContext} from "../src";
import {getObjectPrototype} from "../src/Object/prototype";
import {Undefined} from "../src/types";
import {opaqueReference} from "../src/execution-context/opaque-reference";
import {ESBoolean} from "../src/boolean/ESBoolean";
import {setVariablesInScope} from "../src/execution-context/ExecutionContext";
import {ESObject} from "../src/Object";
import {matchSymbol} from "../src/Object/wellKnownSymbols";
import {createBufferModule} from "../src/node/buffer-module";
import {assertPinnedNode,compareModule} from "./commonjs/oracle";

beforeAll(assertPinnedNode);

for(const source of [
  `const read=Object.getOwnPropertySymbols;
   const o=Object.create(null); o.key=1;
   Object.defineProperty(o,"hidden",{value:42});
   const a=read(o),b=read(o);
   module.exports=a.length===0 && b.length===0 && a!==b &&
     read("abc").length===0 && read(true).length===0 && read(17).length===0;`,
  `const read=Object.getOwnPropertySymbols;let errors=0;
   try{read();}catch(e){if(e instanceof TypeError)errors++;}
   try{read(null);}catch(e){if(e instanceof TypeError)errors++;}
   try{new read({});}catch(e){if(e instanceof TypeError)errors++;}
   module.exports=errors===3 && read.length===1 && read.name==="getOwnPropertySymbols" &&
     read.prototype===undefined && read.call(null,{}).length===0;`
])test("string-only own property domain "+source.slice(0,34),()=>{
  expect(compareModule(source).loaded).toMatchObject({value:true});
});

for(const [label,input] of Object.entries({
  opaque:{},partial:opaqueReference(ESObject()),buffer:createBufferModule().Buffer,
  internal:Object.assign(ESObject(),{wellKnownSymbols:new Map([[matchSymbol,ESBoolean(false)]])})
}))test("unknown symbols cannot be proved absent on "+label,()=>{
  const [done]=evaluateCode("const proof=Object.getOwnPropertySymbols(flag?input:{}).length===0;",
    setVariablesInScope(nodeInitialExecutionContext,{flag:ESBoolean(),input}));
  if(!isForkedCompletion(done))throw Error("Expected unsupported target");
  expect(done.consequent[0]).toMatchObject({type:"ExecutionBoundary",kind:"unsupported"});
  expect(done.alternate[1].value.scope.proof).toMatchObject({value:true});
});

test("an intrinsic with a symbol slot does not change string-only descendants",()=>{
  const prototype=getObjectPrototype();
  const prior=prototype.wellKnownSymbols;
  try {
    prototype.wellKnownSymbols=new Map([[matchSymbol,Undefined]]);
    const [done]=evaluateCode("const proof=Object.getOwnPropertySymbols(flag?Object.prototype:{}).length===0;",
      setVariablesInScope(nodeInitialExecutionContext,{flag:ESBoolean()}));
    if(!isForkedCompletion(done))throw Error("Expected a guarded intrinsic");
    expect(done.consequent[0]).toMatchObject({kind:"unsupported"});
    expect(done.alternate[1].value.scope.proof).toMatchObject({value:true});
  } finally {
    if(prior)prototype.wellKnownSymbols=prior;
    else delete prototype.wellKnownSymbols;
  }
});
