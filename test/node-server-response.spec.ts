import { execFileSync } from "child_process";
import { createCommonJSLoader, isForkedCompletion, nodeInitialExecutionContext } from "../src";
import { ESBoolean } from "../src/boolean/ESBoolean";
import { runFile } from "../src/cli/runtime";
import { defineDataProperty } from "../src/execution-context/Heap";
import { createHTTPModel } from "../src/node/http";
import { getObjectPrototype } from "../src/Object/prototype";
import { ESNumber, WithProperties } from "../src/types";
import { assertPinnedNode, nodeModuleObservation, withModuleGraphFixture } from "./commonjs/oracle";

beforeAll(assertPinnedNode);
const prelude='const h=require("http"),R=h.ServerResponse,p=R.prototype,r=Object.create(p);';

function pinned(source: string) {
  return execFileSync(process.env.PROPHET_NODE_BINARY || process.execPath,["--no-global-search-paths","-e",source],
    {encoding:"utf8",timeout:10000,env:{NODE_OPTIONS:"",NODE_PATH:""}});
}

test("pinned response prototype identity and hidden inherited accessors",()=>{
  expect(pinned(prelude+`
    const S=require("node:stream"), E=require("node:events");
    let link=p,ctor=R;
    for(const expected of [R,h.OutgoingMessage,S,E]){
      if(ctor!==expected || link!==expected.prototype || Object.hasOwn(ctor,Symbol.hasInstance))throw Error("chain");
      link=Object.getPrototypeOf(link);ctor=Object.getPrototypeOf(ctor);
    }
    if(link!==Object.prototype || ctor!==Function.prototype ||
       !Object.getOwnPropertyDescriptor(p,"constructor").writable ||
       !Object.getOwnPropertyDescriptor(h.OutgoingMessage.prototype,"socket").set ||
       !Object.getOwnPropertyDescriptor(h.OutgoingMessage.prototype,"headersSent").get)throw Error("descriptor");
    process.stdout.write("ok");
  `)).toBe("ok");
});

for(const source of [
  'const E=require("events"),e=new E();module.exports=e.constructor===E&&E.prototype.constructor===E;',
  'module.exports=typeof R==="function"&&R===require("node:http").ServerResponse&&R!==h.IncomingMessage&&p!==h.IncomingMessage.prototype&&p.constructor===R&&r.constructor===R&&Object.getPrototypeOf(r)===p&&r instanceof R&&!({} instanceof R);',
  'const alias=r;const absent=!("tag" in alias)&&alias.tag===undefined;alias.tag=function(){return this===r;};module.exports=absent&&r.tag()&&p.tag===undefined&&Object.getOwnPropertyDescriptor(r,"tag").writable;',
  'r.constructor=7;module.exports=r.constructor===7&&p.constructor===R&&r instanceof R;',
  'const child=Object.create(r);r.visit=function(){return this===child;};module.exports=child.visit()&&child instanceof R;'
])test("native and modeled response extensions "+source,()=>{
  withModuleGraphFixture({"entry.cjs":prelude+source},(_,directory)=>{
    expect(nodeModuleObservation(directory+"/entry.cjs")).toEqual({kind:"return",value:{type:"boolean",value:true}});
    const result=runFile({script:"entry.cjs",args:[],runtime:"node@24.21.0",maxSteps:100000},directory);
    if(result.status!=="evaluated")throw Error(result.diagnostic);
    expect((result.completion as any).value).toBe(true);
  });
});

test("response identities are isolated and writable native descriptors cannot be assumed after a heap change",()=>{
  const http=createHTTPModel().module;
  const ctor=http.properties.ServerResponse as WithProperties;
  expect(ctor===createHTTPModel().module.properties.ServerResponse).toBe(false);
  const parent=ctor.properties.prototype as WithProperties;
  const initial=defineDataProperty(parent,"constructor",ctor,{
    writable:ESBoolean(false),configurable:ESBoolean(false),enumerable:ESBoolean(false)
  },nodeInitialExecutionContext);
  const [result]=createCommonJSLoader({"/app/main.cjs":prelude+`
    if(Math.random()<0.5)r.constructor=1;
    else module.exports=r.constructor===R;
  `},{builtins:{http}}).load("/app/main.cjs",initial);
  if(!isForkedCompletion(result))throw Error("Expected a guarded native descriptor");
  expect(result.consequent[0]).toMatchObject({kind:"unsupported",message:"Modified opaque prototype chain"});
  expect((result.alternate[0] as any).value).toBe(true);
});

test("an extension respects live non-writable data beyond the native chain",()=>{
  const source='"use strict";'+prelude+'let caught=false;try{r.tag=2;}catch(e){caught=e instanceof TypeError;}'+
    'module.exports=caught&&r.tag===1&&("tag" in r)&&Object.getOwnPropertyDescriptor(r,"tag")===undefined;';
  expect(pinned('require("http");const run=Function('+JSON.stringify(source.replace("module.exports=","return "))+');'+
    'Object.defineProperty(Object.prototype,"tag",{value:1});process.stdout.write(String(run()));')).toBe("true");
  const initial=defineDataProperty(getObjectPrototype(),"tag",ESNumber(1),{
    writable:ESBoolean(false),configurable:ESBoolean(false),enumerable:ESBoolean(false)
  },nodeInitialExecutionContext);
  const [result]=createCommonJSLoader({"/app/main.cjs":source},
    {builtins:{http:createHTTPModel().module}}).load("/app/main.cjs",initial);
  expect((result as any).value).toBe(true);
});

for(const op of [
  "new R({})","R.call({})","h.ServerResponse=1","R.prototype=1","p.constructor=1","p.tag=1",
  "Object.getPrototypeOf(p)","Object.getPrototypeOf(R)","Object.keys(p)",'Object.getOwnPropertyDescriptor(p,"statusCode")',
  "r.statusCode","r.socket=1","r.headersSent=1","r.writeHead","r.end()","r.on","r.writableFinished",
  "r.finished","r.req","r._events","r[0]=1","r.__proto__=null",'"connection" in r',
  "r instanceof Object","p instanceof R","r instanceof h.IncomingMessage","R[Symbol.hasInstance]=1"
])test("incomplete response operation retains its sibling "+op,()=>{
  withModuleGraphFixture({"entry.cjs":prelude+'if(Math.random()<0.5){'+op+';}else{r.tag=2;module.exports=r.tag===2&&r instanceof R;}'},(_,directory)=>{
    const result=runFile({script:"entry.cjs",args:[],runtime:"node@24.21.0",maxSteps:100000},directory);
    if(!isForkedCompletion(result.completion))throw Error("Expected a guarded response: "+result.diagnostic);
    expect(result.completion.consequent[0]).toMatchObject({type:"ExecutionBoundary",kind:"unsupported"});
    expect((result.completion.alternate[0] as any).value).toBe(true);
  });
});

test("attaching event methods never invents a host constructor",()=>{
  const source='const server=require("http").createServer();module.exports=server.constructor===require("events");';
  withModuleGraphFixture({"entry.cjs":source},(_,directory)=>{
    expect(nodeModuleObservation(directory+"/entry.cjs")).toEqual({kind:"return",value:{type:"boolean",value:false}});
    const result=runFile({script:"entry.cjs",args:[],runtime:"node@24.21.0",maxSteps:100000},directory);
    expect(result.status).toBe("analysis-stop");
    expect((result.completion as any).kind).toBe("unsupported");
  });
});
