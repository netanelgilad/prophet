import { execFileSync } from "child_process";
import { effectPaths, evaluateCode, isForkedCompletion, nodeInitialExecutionContext } from "../src";
import { ESBoolean } from "../src/boolean/ESBoolean";
import { setVariablesInScope } from "../src/execution-context/ExecutionContext";
import { createHTTPModel } from "../src/node/http";
import { Any, ESNull, Undefined } from "../src/types";
import { assertPinnedNode } from "./commonjs/oracle";

beforeAll(assertPinnedNode);

function run(source:string, inputs:Record<string,Any>={}) {
  const model=createHTTPModel(undefined,{bind:(_call,context)=>[ESNull,context]});
  return evaluateCode(source,setVariablesInScope(nodeInitialExecutionContext,{http:model.module,...inputs}));
}

// An explicit loopback address defers native binding. Close immediately on
// listening and report only the synchronous state and deferred callback.
function pinned(source:string) {
  return execFileSync(process.env.PROPHET_NODE_BINARY||process.execPath,["--no-global-search-paths","-e",
    'const http=require("node:http");'+source],{env:{},encoding:"utf8",timeout:10000});
}

const setup='const server=http.createServer(),other=http.createServer();';
for(const launch of [
  'server.listen.apply(server,arguments)',
  'other.listen.apply(server,arguments)',
  'Function.prototype.apply.call(other.listen,server,arguments)'
])test("shared live apply with strict arguments: "+launch,()=>{
  const source='"use strict";'+setup+
    'let count=0;function start(){return '+launch+';}'+
    'const same=start(0,"127.0.0.1",function(){if(this===server)count++;});'+
    'const proof=same===server && count===0 && !server.listening && !other.listening && '+
    'server.listen.apply===Function.prototype.apply && http.createServer.apply===server.listen.apply;';
  expect(pinned(source+'server.once("listening",()=>{server.close();process.stdout.write(String(proof&&count===1));});')).toBe("true");
  const [done,after]=run(source);
  expect(done===Undefined).toBe(true);
  expect(after.value.scope.proof).toMatchObject({value:true});
  const calls=effectPaths(after.value.effects)[0].events.filter(e=>e.kind==="call").map(e=>e.call);
  expect(calls.map(c=>c.operation)).toEqual(["http.createServer","http.createServer","http.server.listen"]);
  expect(calls[2].receiver===after.value.scope.server).toBe(true);
  expect(calls[2].args).toMatchObject([{value:0},{value:"127.0.0.1"},{type:"function"}]);
});

for(const source of [
  'const s=http.createServer.apply(null,[]);let code;try{s.listen.apply(s,[-1]);}catch(e){code=e.code;}const proof=code==="ERR_SOCKET_BAD_PORT"&&!s.listening;',
  setup+'const prior=Function.prototype.apply;Function.prototype.apply=function(self,args){return this===server.listen && self===other && args[0]===7;};'+
    'const proof=server.listen.apply(other,[7]) && http.createServer.apply===Function.prototype.apply;Function.prototype.apply=prior;',
  setup+'const detached=server.listen.apply;let caught=false;try{detached(server,[0]);}catch(e){caught=e instanceof TypeError;}const proof=caught&&!server.listening;'
])test("native validation or replacement without binding: "+source,()=>{
  expect(pinned(source+'process.stdout.write(String(proof));')).toBe("true");
  const [done,after]=run(source);
  expect(done===Undefined).toBe(true);
  expect(after.value.scope.proof).toMatchObject({value:true});
  expect(effectPaths(after.value.effects)[0].events.some(e=>e.call.operation==="http.server.bind")).toBe(false);
});

test("the implicit-host bind uses the explicit receiver and callback remains deferred",()=>{
  const [done,after]=run(setup+'let hits=0;const result=other.listen.apply(server,[0,function(){hits++;}]);'+
    'const proof=result===server && server.listening && !other.listening && hits===0;');
  expect(done===Undefined).toBe(true);
  expect(after.value.scope.proof).toMatchObject({value:true});
  const calls=effectPaths(after.value.effects)[0].events.filter(e=>e.kind==="call").map(e=>e.call);
  expect(calls.slice(-2).map(c=>c.operation)).toEqual(["http.server.listen","http.server.bind"]);
  expect(calls.slice(-2).every(c=>c.receiver===after.value.scope.server)).toBe(true);
});

for(const action of ['server.listen.name','server.listen.apply=1','http.createServer.length',
  'server.listen.apply({},[0])','server.listen.apply(null,[0])','server.listen.apply(server,["invalid"])']){
  test("unsupported branch preserves sibling: "+action,()=>{
    const [done]=run(setup+'if(flag){'+action+';}else{server.listen.apply(server,[0]);}',{flag:ESBoolean()});
    if(!isForkedCompletion(done))throw Error("expected a guarded branch");
    expect(done.consequent[0]).toMatchObject({kind:"unsupported"});
    expect(done.alternate[0]===Undefined).toBe(true);
    const effects=effectPaths(done.consequent[1].value.effects);
    expect(effects.every(path=>path.events.every(e=>e.call.operation!=="http.server.bind"))).toBe(true);
  });
}

test("a pending lookup guards only the repeated borrowed listen",()=>{
  const [done]=run(setup+'server.listen(0,"127.0.0.1");if(flag){other.listen.apply(server,[0]);}else{other.listen.apply(other,[0]);}',{flag:ESBoolean()});
  if(!isForkedCompletion(done))throw Error("expected an unsupported branch");
  expect(done.consequent[0]).toMatchObject({kind:"unsupported",message:expect.stringContaining("created")});
  expect(done.alternate[0]===Undefined).toBe(true);
  for(const branch of [done.consequent,done.alternate]){
    const events=effectPaths(branch[1].value.effects)[0].events;
    const binds=events.filter(e=>e.kind==="call"&&e.call.operation==="http.server.bind");
    expect(binds.length).toBe(branch===done.alternate?1:0);
  }
});
