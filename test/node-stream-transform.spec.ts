import { spawnSync } from "child_process";
import { join, resolve } from "path";
import { effectPaths, isForkedCompletion } from "../src";
import { runFile } from "../src/cli/runtime";
import { assertPinnedNode, nodeModuleObservation, withModuleGraphFixture } from "./commonjs/oracle";
import { decodeGraph } from "./decode-cli-graph";

beforeAll(assertPinnedNode);

test("Transform and its prototype agree across stream aliases and CommonJS modules", () => {
  withModuleGraphFixture({
    "entry.cjs": `
      const S=require("stream"),T=S.Transform,other=require("./alias");
      module.exports=typeof T==="function" && T!==S && "Transform" in S && T===other &&
        typeof T.prototype==="object" && T.prototype===other.prototype && T.prototype.constructor===T;
    `,
    "alias.js": 'module.exports=require("node:stream").Stream.Transform;'
  }, (_, directory) => {
    expect(nodeModuleObservation(join(directory,"entry.cjs"))).toEqual({kind:"return",value:{type:"boolean",value:true}});
    const result=runFile({script:"entry.cjs",args:[],runtime:"node@24.21.0",maxSteps:100000},directory);
    expect(result.status).toBe("evaluated");
    expect(result.completion).toMatchObject({value:true});
    expect(effectPaths(result.current.value.effects)[0].events).toEqual([]);
  });
});

test("CLI graph carries the Transform prototype and constructor cycle", () => {
  withModuleGraphFixture({"entry.cjs":'module.exports=require("node:stream").Transform;'}, (_, directory) => {
    const cli=spawnSync(process.env.PROPHET_NODE_BINARY || process.execPath,
      [resolve("bin/prophet.js"),"--","entry.cjs"],{cwd:directory,encoding:"utf8",timeout:30000,
        env:{...process.env,NODE_OPTIONS:"",NODE_PATH:""}});
    expect(cli.error).toBeUndefined();
    expect(cli.status).toBe(0);
    expect(cli.stderr).toBe("");
    const {completion}=decodeGraph(JSON.parse(cli.stdout));
    expect(completion.properties.prototype.properties.constructor).toBe(completion);
  });
},40000);

for (const expression of [
  "T(arg())", "T.call({},arg())", "new T(arg())", "T.name", "T.length", "T.prototype._transform",
  "p.pipe", "'write' in p", "({}) instanceof T", "p instanceof S",
  "S.Transform=arg()", "delete S.Transform", "T.prototype=arg()", "T.call=arg()", "p.constructor=arg()",
  "p._transform=arg()", "delete p.constructor", "Object.keys(p)", "Object.getOwnPropertyDescriptor(T,'prototype')",
  "Object.create(p).writable=arg()", "Object.create(p).unknown=arg()",
  "Object.create(Object.create(p)).destroyed=arg()", "Object.create(p).pipe", "Object.create(p) instanceof Object", "Object.setPrototypeOf({},p)", "F.prototype=p;new F()", "F.prototype=T;new F()"
]) test("the skipped Transform path retains its identity and effects for "+expression,()=>{
  withModuleGraphFixture({
    "entry.cjs":`
      const S=require("stream"),T=S.Transform,p=T.prototype;
      let mark=0;
      function F(){mark++;}
      function arg(){mark++;return 42;}
      if(Math.random()<0.5){try{${expression};}catch(e){mark=9;}mark=10;}
      module.exports=mark===0 && T===require("node:stream").Transform && p.constructor===T;
    `
  }, (_,directory)=>{
    const result=runFile({script:"entry.cjs",args:[],runtime:"node@24.21.0",maxSteps:100000},directory);
    if(!isForkedCompletion(result.completion))throw Error("Expected Transform branches: "+result.diagnostic);
    const [stop,ctx]=result.completion.consequent;
    expect(stop).toMatchObject({type:"ExecutionBoundary",kind:"unsupported"});
    expect(ctx.value.scope.mark).toMatchObject({value:expression.includes("arg()")?1:0});
    expect(result.completion.alternate[0]).toMatchObject({value:true});
    const events=effectPaths(ctx.value.effects,ctx.value.knowledge)[0].events
      .filter(event=>event.call.operation!=="Math.random");
    if(expression==="T(arg())" || expression==="T.call({},arg())"){
      expect(events.map(event=>[event.kind,event.call.operation])).toEqual([["call","stream.Transform"]]);
      expect(events[0].call.args[0]).toMatchObject({value:42});
    }else expect(events).toHaveLength(0);
  });
});

test("Transform children retain the link and allow verified writable shadows",()=>{
  withModuleGraphFixture({"entry.cjs":`
    "use strict";
    const p=require("stream").Transform.prototype;
    function C(){}
    C.prototype=Object.create(p,{constructor:{value:C}});
    const o=C.prototype, g=Object.create(o);
    o._transform=1; o._flush=2; g.collect=3;
    let caught=false;
    try{g.constructor=123;}catch(e){caught=e instanceof TypeError;}
    module.exports=caught && g.constructor===C && g._transform===1 && g._flush===2 &&
      g.collect===3 && Object.keys(o).join(",")==="_transform,_flush" && p.constructor!==C;
  `}, (_,directory)=>{
    expect(nodeModuleObservation(join(directory,"entry.cjs"))).toEqual({kind:"return",value:{type:"boolean",value:true}});
    const result=runFile({script:"entry.cjs",args:[],runtime:"node@24.21.0",maxSteps:100000},directory);
    expect(result.completion).toMatchObject({value:true});
  });
});

test("a deep child cannot skip an opaque inherited setter",()=>{
  withModuleGraphFixture({"entry.cjs":`
    let obj=require("stream").Transform.prototype;
    for(let i=0;i<130;i++)obj=Object.create(obj);
    obj.writable=1;
  `},(_,directory)=>{
    const result=runFile({script:"entry.cjs",args:[],runtime:"node@24.21.0",maxSteps:100000},directory);
    expect(result.completion).toMatchObject({type:"ExecutionBoundary",kind:"budget"});
  });
});
