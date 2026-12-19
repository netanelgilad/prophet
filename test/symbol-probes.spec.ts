import {evaluateCode,isForkedCompletion,nodeInitialExecutionContext} from "../src";
import {ESBoolean} from "../src/boolean/ESBoolean";
import {setVariablesInScope} from "../src/execution-context/ExecutionContext";
import {resolveBoolean} from "../src/symbolic";
import {TESBoolean,Undefined} from "../src/types";
import {assertPinnedNode,compareModule} from "./commonjs/oracle";
beforeAll(assertPinnedNode);

for(const source of [
  `const a=Symbol.iterator,b=Symbol.toStringTag;
   module.exports=typeof a==="symbol" && typeof b==="symbol" && !!a && !!b &&
     a===Symbol.iterator && b===Symbol.toStringTag && a!==b && a!=="Symbol.iterator";`,
  `const method=Symbol.prototype.toString;
   module.exports=method.name==="toString" && method.length===0 &&
     method.call(Symbol.iterator)==="Symbol(Symbol.iterator)" &&
     Symbol.toStringTag.toString()==="Symbol(Symbol.toStringTag)" &&
     String(Symbol.iterator)==="Symbol(Symbol.iterator)";`,
  `let n=0;const read=Symbol.prototype.toString;
   try{read.call({});}catch(e){if(e instanceof TypeError)n++;}
   try{read.call(Symbol.prototype);}catch(e){if(e instanceof TypeError)n++;}
   try{new read();}catch(e){if(e instanceof TypeError)n++;}
   module.exports=n===3;`
])test("well-known symbol "+source.slice(0,36),()=>{
  expect(compareModule(source).loaded).toMatchObject({value:true});
});

test("conditional symbol selections preserve identity and branch correlation",()=>{
  const [done,ctx]=evaluateCode(`
    const key=flag?Symbol.iterator:Symbol.toStringTag;
    const observed=key===Symbol.iterator;
    const proof=typeof key==="symbol" && (flag?observed:!observed);
  `,setVariablesInScope(nodeInitialExecutionContext,{flag:ESBoolean()}));
  expect(done).toBe(Undefined);
  expect(ctx.value.scope.proof).toMatchObject({value:true});
  expect(resolveBoolean(ctx.value.scope.observed as TESBoolean)).toBeUndefined();
});

for(const expr of ["Symbol.iterator=1","Symbol.toStringTag.description","Symbol.iterator.x=3",
 "Symbol.prototype.toString.call(Math)","Symbol('fresh')","({})[Symbol.iterator]",
 "Symbol.iterator in {}","({[Symbol.toStringTag]:1})","Object.keys(Symbol.iterator)"])
  test("incomplete symbol use "+expr+" keeps siblings",()=>{
    const [done]=evaluateCode('if(flag){'+expr+';} const proof=true;',
      setVariablesInScope(nodeInitialExecutionContext,{flag:ESBoolean()}));
    if(!isForkedCompletion(done))throw Error("Expected a guarded completion");
    expect(done.consequent[0]).toMatchObject({type:"ExecutionBoundary",kind:"unsupported"});
    expect(done.alternate[1].value.scope.proof).toMatchObject({value:true});
  });
