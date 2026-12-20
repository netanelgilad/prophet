import { execFileSync } from "child_process";
import { evaluateCode, isForkedCompletion, nodeInitialExecutionContext } from "../src";
import { ESNumber } from "../src/types";
import { getObjectPrototype } from "../src/Object/prototype";
import { getFunctionPrototype } from "../src/Function/prototype";
import { ESBoolean } from "../src/boolean/ESBoolean";
import { setVariablesInScope } from "../src/execution-context/ExecutionContext";
import { opaqueReference } from "../src/execution-context/opaque-reference";
import { assertPinnedNode, compareModule } from "./commonjs/oracle";
beforeAll(assertPinnedNode);

for(const definition of [
  'function target(x){}', 'const target=function named(){"use strict";};',
  'const target=(x)=>x;', 'function target(){} target.prototype.user=1;'
])test("no enumerable keys on an unchanged interpreted function "+definition,()=>{
  const result=compareModule(definition+`
    let calls=0,iterations=0;
    function get(){calls++;return target;}
    for(const k in get()){iterations++;throw k;}
    module.exports=calls===1 && iterations===0;
  `);
  expect((result.loaded as any).value).toBe(true);
});

test("function and ordinary object alternatives visit only their actual keys",()=>{
  const [,ctx]=evaluateCode(`
    function f(){}
    const source=flag?{one:1}:f;
    let text="";
    for(const key in source)text+=key;
    const proof=flag ? text==="one" : text==="";
  `,setVariablesInScope(nodeInitialExecutionContext,{flag:ESBoolean()}));
  expect(ctx.value.scope.proof).toMatchObject({value:true});
});

for(const change of [
  'f.x=3;', 'f[1]=2;', 'Object.defineProperty(f,"hidden",{value:2});',
  'Object.setPrototypeOf(f,function parent(){});',
  'Object.prototype.extra=3;', 'Function.prototype.extra=2;'
])test("refuse uncertain function enumeration after "+change,()=>{
  const [done]=evaluateCode(`
    function f(){}
    if(flag){${change}for(const key in f)throw key;}
    else {for(const key in f)throw key;}
  `,setVariablesInScope(nodeInitialExecutionContext,{flag:ESBoolean()}));
  if(!isForkedCompletion(done))throw Error("Expected partial enumeration");
  expect(done.consequent[0]).toMatchObject({kind:"unsupported"});
  expect((done.alternate[0] as any).type).toBe("undefined");
});

for(const mutation of ["hidden","getter","copy","opaque","replacement","wrong prototype","prototype getter","metadata flag","missing name","metadata ancestry"]){
  test("no host getter or metadata assumption for "+mutation,()=>{
    const [,initial]=evaluateCode("function f(){}",nodeInitialExecutionContext);
    const f=initial.value.scope.f as any;
    let reads=0;
    if(mutation==="hidden")Object.defineProperty(f.properties,"hidden",{value:1});
    if(mutation==="getter")Object.defineProperty(f.properties,"name",{get(){reads++;throw Error("host getter");}});
    if(mutation==="copy")Object.assign(f,{unknownProperties:"partial"});
    if(mutation==="opaque")opaqueReference(f);
    if(mutation==="replacement")f.properties={...f.properties};
    if(mutation==="wrong prototype")f.prototype={};
    if(mutation==="prototype getter")Object.defineProperty(f,"prototype",{get(){reads++;throw Error("host prototype");}});
    if(mutation==="metadata flag")Object.defineProperty(f.properties,"name",{enumerable:false});
    if(mutation==="missing name")delete f.properties.name;
    if(mutation==="metadata ancestry")Object.setPrototypeOf(f.properties,{extra:true});
    const [done]=evaluateCode("for(var k in f)throw k;",initial);
    expect(reads).toBe(0);
    expect((done as any).kind).toBe("unsupported");
  });
}

test("an arrow with an added prototype may expose an enumerable property",()=>{
  const source='const f=()=>0;f.prototype=1;let seen="";for(const key in f)seen+=key;process.stdout.write(seen);';
  expect(execFileSync(process.env.PROPHET_NODE_BINARY||process.execPath,["-e",source],
    {encoding:"utf8",env:{},timeout:5000})).toBe("prototype");
  const [,ctx]=evaluateCode("const f=()=>0;",nodeInitialExecutionContext);
  const fn=ctx.value.scope.f as any;
  fn.properties.prototype=ESNumber(1);
  expect((evaluateCode("for(const k in f)throw k;",ctx)[0] as any).kind).toBe("unsupported");
});

for(const change of ["missing prototype","wrapper flags","slot flags","host getter","custom read","host state",
  "unknown descriptor","partial parent","partial root","parent table","root table"]){
  test("require pristine function and ancestor metadata: "+change,()=>{
    const [,ctx]=evaluateCode("function f(){}",nodeInitialExecutionContext);
    const f=ctx.value.scope.f as any;
    const target=change.includes("parent")?getFunctionPrototype():change.includes("root")?getObjectPrototype():f;
    const key=change.includes("table")?"properties":change==="custom read"?"propertyAccess":
      change==="host state"?"hostSlots":change==="unknown descriptor"?"unmodeledOwnPropertyInspection":"unknownProperties";
    const previous=Object.getOwnPropertyDescriptor(target,key);
    let reads=0;
    try{
      if(change==="missing prototype")delete f.properties.prototype;
      else if(change==="wrapper flags")Object.defineProperty(f,"properties",{writable:false});
      else if(change==="slot flags")Object.defineProperty(f.properties,"name",{configurable:false});
      else if(target===f)Object.defineProperty(f,key,{get(){reads++;throw Error("unexpected metadata read");}});
      else Object.defineProperty(target,key,{value:key==="properties"?{}:"partial",configurable:true});
      const [done]=evaluateCode("for(const k in f)throw k;",ctx);
      expect(reads).toBe(0);
      expect((done as any).kind).toBe("unsupported");
    }finally{
      if(target!==f){
        if(previous)Object.defineProperty(target,key,previous);
        else delete target[key];
      }
    }
  });
}
