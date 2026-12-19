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
 "Symbol.prototype.toString.call(Math)","Symbol('fresh').description","({})[Symbol.iterator]",
 "Symbol.iterator in {}","({[Symbol.toStringTag]:1})","Object.keys(Symbol.iterator)"])
  test("incomplete symbol use "+expr+" keeps siblings",()=>{
    const [done]=evaluateCode('if(flag){'+expr+';} const proof=true;',
      setVariablesInScope(nodeInitialExecutionContext,{flag:ESBoolean()}));
    if(!isForkedCompletion(done))throw Error("Expected a guarded completion");
    expect(done.consequent[0]).toMatchObject({type:"ExecutionBoundary",kind:"unsupported"});
    expect(done.alternate[1].value.scope.proof).toMatchObject({value:true});
  });

for(const expr of [
  "Object.prototype.hasOwnProperty.call({},s)",
  "Object.prototype.hasOwnProperty.call(Symbol,s)",
  "Object.prototype.hasOwnProperty.call({},{toString(){return s;}})",
  "Object.prototype.hasOwnProperty.call(s,'x')","Object.prototype.valueOf.call(s)",
  "[s].join()","Object(s)","String(fake)","!!fake","String(opaque)"
])test("symbol conversion cannot discard a sibling "+expr,()=>{
  const [done]=evaluateCode("const s=Symbol.iterator; if(flag){"+expr+";} const proof=true;",
    setVariablesInScope(nodeInitialExecutionContext,{flag:ESBoolean(),opaque:{},fake:{type:"symbol"}}));
  if(!isForkedCompletion(done))throw Error("Expected an unresolved symbol conversion");
  expect(done.consequent[0]).toMatchObject({kind:"unsupported"});
  expect(done.alternate[1].value.scope.proof).toMatchObject({value:true});
});

test("an unclassified operand is not evidence of symbol inequality",()=>{
  const [done,ctx]=evaluateCode("const a=Symbol.iterator===opaque,b=opaque===Symbol.iterator;",
    setVariablesInScope(nodeInitialExecutionContext,{opaque:{}}));
  expect(done).toBe(Undefined);
  for(const key of ["a","b"])expect(resolveBoolean(ctx.value.scope[key] as TESBoolean)).toBeUndefined();
});

test("Object.prototype.toString describes a registered symbol",()=>{
  expect(compareModule('module.exports=Object.prototype.toString.call(Symbol.iterator)==="[object Symbol]";')
    .loaded).toMatchObject({value:true});
});
