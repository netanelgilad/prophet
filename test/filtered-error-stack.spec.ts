import { dirname } from "path";
import { encodeGraph } from "../src/cli/graph";
import { runFile } from "../src/cli/runtime";
import { ESBoolean } from "../src/boolean/ESBoolean";
import { createError } from "../src/error/Error";
import { setVariablesInScope } from "../src/execution-context/ExecutionContext";
import { opaqueReference } from "../src/execution-context/opaque-reference";
import { installErrorStackHooks } from "../src/node/error-stack";
import { ESString } from "../src/string/String";
import { effectPaths, evaluateCode, isForkedCompletion, nodeInitialExecutionContext } from "../src";
import { getProperties } from "../src/execution-context/Heap";
import { WithProperties } from "../src/types";
import { assertPinnedNode, nodeModuleObservation, withModuleFixture } from "./commonjs/oracle";
import { decodeGraph } from "./decode-cli-graph";

beforeAll(assertPinnedNode);

function run(source:string){
  return withModuleFixture(source,filename=>
    runFile({script:filename,args:[],runtime:"node@24.21.0",maxSteps:100000},dirname(filename)));
}

for(const constructor of ["Error","TypeError","RangeError"]) {
  test("filtered "+constructor+" capture and recapture stay lazy",()=>{
    const source=`
      let calls=0;
      Error.prepareStackTrace=function(){calls++;throw 1;};
      function Inner(message){
        const e=new ${constructor}(message);
        Error.captureStackTrace(e,Inner);
        return e;
      }
      function outer(){
        const e=new Inner("x");
        e.extra=7;
        const result=Error.captureStackTrace(e,outer);
        return result===undefined && calls===0 && e.message==="x" && e.extra===7 && e instanceof ${constructor};
      }
      module.exports=outer();
    `;
    withModuleFixture(source,filename=>{
      expect(nodeModuleObservation(filename)).toMatchObject({kind:"return",value:{value:true}});
    });
    expect(run(source).completion).toMatchObject({value:true});
  });
}

test("the graph keeps the latest filter and capture limit without inventing sites",()=>{
  const result=run(`
    const e=Error("x");
    function first(){}
    function last(){}
    Error.captureStackTrace(e,first);
    Error.stackTraceLimit=4;
    Error.captureStackTrace(e,last);
    Error.stackTraceLimit=0;
    module.exports={e,first,last};
  `);
  expect(result.status).toBe("evaluated");
  const {current,completion}=decodeGraph(encodeGraph({current:result.current,completion:result.completion}));
  const {e,first,last}=getProperties(completion,current);
  const paths=effectPaths(result.current.value.effects,result.current.value.knowledge);
  expect(paths).toHaveLength(1);
  const calls=paths[0].events.filter(event=>event.kind==="call")
    .map(event=>event.call).filter(call=>call.operation==="Error.captureStackTrace");
  const exported=getProperties(result.completion as WithProperties,result.current);
  expect(calls).toHaveLength(2);
  expect(calls.every(call=>call.args[0]===exported.e)).toBe(true);
  expect(calls[0].args[1]===exported.first && calls[1].args[1]===exported.last).toBe(true);
  expect(first===last).toBe(false);
  const slot=getProperties(e as WithProperties,current).stack as any;
  expect(slot.type).toBe("filtered-stack-accessor");
  expect(slot.constructorOpt===last).toBe(true);
  expect(slot.limit).toBe(4);
  expect(slot.sites).toBeUndefined();
  expect(slot.frameCount).toBeUndefined();
});

for (const operation of [
  "e.stack","e.stack=7","delete e.stack","Object.keys(e)","e.hasOwnProperty('stack')",
  "Fake.prototype=e;new Fake().stack=7","Fake.prototype=e;new Fake().stack",
  "Object.defineProperty(e,'stack',{value:1})","Error.captureStackTrace(e,()=>{})",
  "Object.getOwnPropertyDescriptor(e,'stack')",
  "Error.captureStackTrace({},filter)","Error.captureStackTrace(new Fake(),filter)",
  "Error.captureStackTrace(Error.prototype,filter)","Error.captureStackTrace(e,42)",
  "Error.captureStackTrace(e,Error)","Error.captureStackTrace(e,filter,0)",
  "Error.stackTraceLimit=33;Error.captureStackTrace(e,filter)"
]) test("filtered stack keeps a guarded sibling for "+operation,()=>{
  const source=`
    const e=Error("x");
    function filter(){}
    function Fake(){}
    Fake.prototype=Error.prototype;
    let n=0;
    Error.prepareStackTrace=function(){n++;return "";};
    Error.captureStackTrace(e,filter);
    if(Math.random()<0.5){try{${operation};}catch(ex){n=2;}}
    module.exports=n===0 && e.message==="x";
  `;
  const done=run(source).completion;
  if(!done||!isForkedCompletion(done))throw Error("Expected a guarded stack boundary");
  expect(done.consequent[0]).toMatchObject({kind:"unsupported"});
  expect(done.alternate[0]).toMatchObject({value:true});
});

test("native assignment to a child can change the captured parent stack",()=>{
  const source=`
    const e=Error("x");
    function F(){}
    Error.captureStackTrace(e,F);
    F.prototype=e;
    const x=new F();
    x.stack=7;
    module.exports=e.stack===7 && x.stack===7 && !x.hasOwnProperty("stack");
  `;
  withModuleFixture(source,path=>{
    expect(nodeModuleObservation(path)).toMatchObject({kind:"return",value:{value:true}});
  });
});

test("filter selection retains the successful capture and an untouched unsupported target",()=>{
  const result=run(`
    function Filter(){throw 1;}
    const e=Error();
    const filter=Math.random()<0.5?Filter:Error;
    const result=Error.captureStackTrace(e,filter);
    module.exports=result===undefined;
  `);
  const done=result.completion;
  if(!done||!isForkedCompletion(done))throw Error("Expected conditional filter");
  expect(done.consequent[0]).toMatchObject({value:true});
  expect(done.alternate[0]).toMatchObject({kind:"unsupported"});
  for(const [branch,expected] of [[done.consequent[1],1],[done.alternate[1],0]] as Array<[typeof result.current,number]>){
    const entries=Array.from(branch.value.heap!.values());
    expect(entries.filter(entry=>entry.properties.stack &&
      (entry.properties.stack as any).type==="filtered-stack-accessor")).toHaveLength(expected);
  }
});

for(const title of ["copied brand","opaque","custom stack","custom read","unknown prototype","host model"]){
  test("filtered capture rejects embedded targets with "+title,()=>{
    const error=createError("Error");
    const input=title==="copied brand"?{...error}:title==="opaque"?opaqueReference(error):error;
    if(title==="unknown prototype") input.unmodeledPrototype="custom";
    if(title==="host model") input.ownPropertyModel="host-data";
    if(title==="custom stack") input.properties.stack=ESString("foreign");
    if(title==="custom read") Object.assign(input,{propertyAccess:{
      read(){throw Error("unexpected host read");},write(){throw Error("unexpected host write");}
    }});
    const [done]=evaluateCode(`
      function filter(){}
      let proof=false;
      Error.captureStackTrace(flag?input:new Error(),filter);
      proof=true;
    `,setVariablesInScope(installErrorStackHooks(nodeInitialExecutionContext),{input,flag:ESBoolean()}));
    if(!isForkedCompletion(done))throw Error("Expected a guarded target");
    expect(done.consequent[0]).toMatchObject({kind:"unsupported"});
    expect(done.alternate[1].value.scope.proof).toMatchObject({value:true});
  });
}

test("a recapture after a guarded earlier capture overwrites both alternatives",()=>{
  const result=run(`
    const e=Error();
    function first(){}
    function last(){}
    if(Math.random()<0.5)Error.captureStackTrace(e,first);
    Error.captureStackTrace(e,last);
    module.exports={e,last};
  `);
  expect(result.status).toBe("evaluated");
  const {e,last}=getProperties(result.completion as WithProperties,result.current);
  const slot=getProperties(e as WithProperties,result.current).stack as any;
  expect(slot.constructorOpt===last).toBe(true);
});
