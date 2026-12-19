import {executionBoundaries} from "../src/execution-context/Completion";
import {evaluateCode, nodeInitialExecutionContext, hasExecutionBoundary} from "../src";
import {ESObject} from "../src/Object";
import {ESBoolean} from "../src/boolean/ESBoolean";
import {setVariablesInScope} from "../src/execution-context/ExecutionContext";
import {ExecutionContext} from "../src/execution-context/ExecutionContext";
import {Any, ESNumber, TESBoolean, Undefined} from "../src/types";

const properties:Record<string,Any>={};
for(let i=0;i<4096;i++) properties["k"+i]=ESNumber(i);
const initial=setVariablesInScope(nodeInitialExecutionContext,{input:ESObject(properties), flag:ESBoolean()});

test("Object.keys preserves insertion and index order on thousands of ordinary properties",()=>{
  const [done,ctx]=evaluateCode(`
    input[3]=true; input[1]=false;
    const keys=Object.keys(input);
    const proof=keys.length===4098 && keys[0]==="1" && keys[1]==="3" &&
      keys[2]==="k0" && keys[4097]==="k4095";
  `,initial);
  expect(done===Undefined).toBe(true);
  expect(ctx.value.scope.proof).toMatchObject({value:true});
});

test("a conditional key does not leak across the concrete suffix",()=>{
  const [done,ctx]=evaluateCode(`
    if(flag){input.optional=42;}
    input.tail=true;
    const keys=Object.keys(input);
    const proof=flag ? keys.length===4098 && keys[4096]==="optional" && keys[4097]==="tail"
      : keys.length===4097 && keys[4096]==="tail";
  `,initial);
  expect(done===Undefined).toBe(true);
  expect(ctx.value.scope.proof).toMatchObject({value:true});
});

test("independent optional keys exhaust an explicit shared branch budget",()=>{
  const props:Record<string,Any>={}, presence:Record<string,TESBoolean>={};
  for(let i=0;i<9;i++){
    props["x"+i]=ESNumber(i);
    presence["x"+i]=ESBoolean();
  }
  const obj=ESObject(props);
  const context=ExecutionContext({...nodeInitialExecutionContext.value,heap:new Map([[obj,{properties:props,presence}]])});
  const [done]=evaluateCode("const keys=Object.keys(obj);",setVariablesInScope(context,{obj}));
  expect(hasExecutionBoundary(done)).toBe(true);
  for(const stop of executionBoundaries(done)){
    expect(stop).toMatchObject({kind:"budget",message:"Object.keys exceeds 128 unresolved presence checks"});
  }
});
