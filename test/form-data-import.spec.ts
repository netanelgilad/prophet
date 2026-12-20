import { execFileSync, spawnSync } from "child_process";
import { createHash } from "crypto";
import { mkdtempSync, readdirSync, readFileSync, realpathSync, writeFileSync } from "fs";
import { copySync, removeSync } from "fs-extra";
import { tmpdir } from "os";
import { join, relative, resolve } from "path";
import { effectContext, effectPaths, isExecutionBoundary, isForkedCompletion } from "../src";
import { getProperties } from "../src/execution-context/Heap";
import { Any, WithProperties } from "../src/types";
import { TExecutionContext } from "../src/execution-context/ExecutionContext";
import { runFile } from "../src/cli/runtime";
import { resolveBoolean } from "../src/symbolic";
import { decodeGraph } from "./decode-cli-graph";
import { assertPinnedNode } from "./commonjs/oracle";

// form-data 2.3.3 and its complete installed dependency tree. mime-db 1.38.0
// lives under mime-types, shadowing the unrelated top-level copy.
let directory: string;
const files=new Map<string,string>();
const entry="entry.cjs";
beforeAll(()=>{
  assertPinnedNode();
  directory=realpathSync(mkdtempSync(join(tmpdir(),"prophet-form-data-")));
  const roots=["form-data","asynckit","combined-stream","delayed-stream","mime-types"];
  for(const name of roots)copySync(resolve("node_modules",name),join(directory,"node_modules",name));
  function visit(name:string) {
    for(const item of readdirSync(join(directory,name),{withFileTypes:true})) {
      const file=join(name,item.name);
      if(item.isDirectory())visit(file);
      else files.set(file,createHash("sha256").update(readFileSync(join(directory,file))).digest("hex"));
    }
  }
  visit("node_modules");
  const tree=createHash("sha256");
  for(const file of Array.from(files.keys()).sort())tree.update(file+"\0"+files.get(file)+"\n");
  expect(files.size).toBe(50);
  expect(tree.digest("hex")).toBe("4e9048a4e58a820fcf5504ee293c52b24a4330ceade00f48d9950ce139278271");
});

afterAll(()=>{if(directory)removeSync(directory);});

function analyze(source:string) {
  writeFileSync(join(directory,entry),source);
  const environment=join(directory,"env.json");
  writeFileSync(environment,JSON.stringify({version:1,values:{},
    process:{env:{SEND:{select:{condition:{symbolic:"boolean"},then:"yes",else:"no"}}},envComplete:true,stdout:"pipe",stderr:"pipe"}}));
  return runFile({script:entry,args:[],runtime:"node@24.21.0",maxSteps:300000,maxEvents:0,environment},directory);
}

const diagnostic="Function prototype has an unmodeled host property '_boundary': stream.Stream prototype API";
const delayed="node_modules/delayed-stream/lib/delayed_stream.js";
const combined="node_modules/combined-stream/lib/combined_stream.js";
const formData="node_modules/form-data/lib/form_data.js";
function checkSources(sources:Map<string,{sha256:string}>) {
  const expected=["node_modules/form-data/package.json",formData,
    "node_modules/combined-stream/package.json",combined,
    "node_modules/delayed-stream/package.json",delayed,
    "node_modules/combined-stream/lib/defer.js","node_modules/mime-types/package.json","node_modules/mime-types/index.js",
    ...["package.json","index.js","db.json"].map(file=>"node_modules/mime-types/node_modules/mime-db/"+file),
    ...["package.json","index.js","parallel.js","lib/iterate.js","lib/async.js","lib/defer.js","lib/abort.js",
      "lib/state.js","lib/terminator.js","serial.js","serialOrdered.js"].map(file=>"node_modules/asynckit/"+file),
    "node_modules/form-data/lib/populate.js"];
  expect(Array.from(sources.keys(),file=>relative(directory,file))).toEqual([entry,...expected]);
  for(const file of expected)expect(sources.get(join(directory,file))!.sha256).toBe(files.get(file));
}

// The reference process intercepts both request factories before loading any
// dependency. Throw at dispatch so no ClientRequest, upload or response occurs.
// Lower-level tripwires also fail the test on any unexpected transport attempt.
function native(SEND="no") {
  return JSON.parse(execFileSync(process.env.PROPHET_NODE_BINARY || process.execPath,
    ["--no-global-search-paths","-e",`
      const http=require("node:http"), https=require("node:https"), net=require("node:net");
      let attempts=0,transportAttempts=0;
      const blocked=()=>{transportAttempts++;throw Error("Unexpected transport attempt")};
      http.get=https.get=net.createConnection=net.connect=net.Socket.prototype.connect=blocked;
      require("node:dns").lookup=require("node:tls").connect=blocked;
      http.Agent.prototype.createConnection=https.Agent.prototype.createConnection=blocked;
      const util=require("node:util"),inherits=util.inherits,links=[];
      util.inherits=function(child,parent){
        const result=inherits.apply(this,arguments);
        if(["DelayedStream","CombinedStream","FormData"].includes(child.name)){
          if(child.super_!==parent)throw Error("Missing inheritance");
          links.push([child.name,parent.name]);
        }
        return result;
      };
      const stop={};
      const intercept=client=>options=>{
        attempts++;
        result={client,method:options.method,host:options.host,path:options.path,protocol:options.protocol,
          multipart:options.headers["content-type"].startsWith("multipart/form-data; boundary=")};
        throw stop;
      };
      let result;
      http.request=intercept("http");
      https.request=intercept("https");
      try{result={value:require("./entry.cjs")};}catch(error){if(error!==stop)throw error;}
      const loaded=!!require.cache[require.resolve("form-data")];
      const expected=loaded?[["DelayedStream","Stream"],["CombinedStream","Stream"],["FormData","CombinedStream"]]:[];
      if(JSON.stringify(links)!==JSON.stringify(expected))throw Error("Unexpected inheritance "+JSON.stringify(links));
      if(transportAttempts || attempts!==(process.env.SEND==="yes"?1:0))throw Error("Unexpected request history");
      if(Object.keys(require.cache).some(path=>!path.startsWith(process.cwd()+"/")))throw Error("Unexpected module source");
      process.stdout.write(JSON.stringify({result,loaded}));
    `],{cwd:directory,encoding:"utf8",timeout:10000,env:{NODE_OPTIONS:"",NODE_PATH:"",SEND}}));
}

function checkEffects(ctx:TExecutionContext,url?:string) {
  const paths=effectPaths(ctx.value.effects,ctx.value.knowledge);
  expect(paths.length).toBe(1);
  const events=paths[0].events;
  const pair=(name:string)=>["call "+name,"return "+name];
  expect(events.map(e=>e.kind+" "+e.call.operation)).toEqual([
    ...(url?pair("process.env.get"):[]),
    ...pair("util.inherits"),...pair("util.inherits"),...pair("util.inherits"),
    ...(url?pair("url.parse"):[])
  ]);
  const links=[delayed,combined,formData].map((file,i)=>{
    const index=(url?2:0)+i*2;
    const start=events[index],end=events[index+1];
    expect(start.call===end.call).toBe(true);
    expect(start.call.origin.sourceFile).toBe(join(directory,file));
    const [child,parent]=start.call.args as WithProperties[];
    expect(getProperties(child,effectContext(start,ctx)).super_).toBeUndefined();
    expect(getProperties(child,effectContext(end,ctx)).super_===parent).toBe(true);
    return {child,parent};
  });
  expect(links[0].parent===links[1].parent).toBe(true);
  expect(links[2].parent===links[1].child).toBe(true);
  if(url){
    const parse=events[events.length-2].call;
    const returned=events[events.length-1];
    if(returned.kind!=="return")throw Error("Expected a parsed URL");
    expect(returned.call===parse).toBe(true);
    const parsed=getProperties(returned.value as WithProperties,effectContext(returned,ctx));
    expect(parsed).toMatchObject({protocol:{value:url.split("/")[0]},host:{value:"uploads.invalid"},
      pathname:{value:"/test"},path:{value:"/test"},href:{value:url}});
    expect(parse.origin.sourceFile).toBe(join(directory,formData));
    expect(parse.args).toMatchObject([{type:"string",value:url}]);
  }
  return links[2].child;
}

function checkStop(stop:Any|undefined,ctx:TExecutionContext,url:string) {
  if (!isExecutionBoundary(stop)) throw Error("Expected the multipart boundary lookup");
  expect(stop.kind).toBe("unsupported");
  expect(stop.message).toBe(diagnostic);
  // CommonJS wrapper locations include an extra line above the package text.
  expect(stop.frames[0].sourceFile).toBe(join(directory,formData));
  expect(stop.frames[0].node.type).toBe("MemberExpression");
  expect(stop.frames[0].node.loc!.start).toEqual({line:310,column:7});
  checkEffects(ctx,url);
}

for(const [stage,source] of [
  ["export inspection",`
    const F=require("form-data");
    const descriptor=Object.getOwnPropertyDescriptor(require("delayed-stream").prototype,"readable");
    module.exports=F===require("form-data") && typeof F.prototype.submit==="function" &&
      F.super_===require("combined-stream") && descriptor.enumerable && descriptor.configurable &&
      typeof descriptor.get==="function" && descriptor.set===undefined;
    F.super_=null;
    module.exports=module.exports && F.super_===null;
  `],
  ["construction",`
    const F=require("form-data");
    const form=new F();
    module.exports=form instanceof F && form.readable && !form.writable &&
      form._streams.length===0 && form._overheadLength===0;
  `]
])test("form-data completes "+stage,()=>{
  const result=analyze(source);
  expect(native()).toEqual({result:{value:true},loaded:true});
  expect(result.status).toBe("evaluated");
  expect(result.completion).toMatchObject({type:"boolean",value:true});
  checkSources(result.input.sources);
  const ctor=checkEffects(result.current);
  // Later writes must not change the util.inherits return snapshot.
  if(stage==="export inspection")expect(getProperties(ctor,result.current).super_).toMatchObject({type:"null"});
},60000);

for(const client of ["http","https"])test("a skipped "+client+" submission completes alongside the multipart boundary lookup after parsing",()=>{
  const result=analyze(`
    if(process.env.SEND==="yes"){
      const FormData=require("form-data");
      const form=new FormData();
      form.submit("${client}://uploads.invalid/test");
    }else module.exports="skipped";
  `);
  expect(native("no")).toEqual({result:{value:"skipped"},loaded:false});
  expect(native("yes")).toEqual({result:{client,protocol:client+":",method:"post",host:"uploads.invalid",
    path:"/test",multipart:true},loaded:true});
  expect(result.status).toBe("analysis-stop");
  expect(result.diagnostic).toBe(diagnostic);
  const cli=spawnSync(process.env.PROPHET_NODE_BINARY || process.execPath,
    [resolve("bin/prophet.js"),"--environment","env.json","--max-steps","300000","--max-events","0","--",entry],
    {cwd:directory,encoding:"utf8",timeout:40000,maxBuffer:48*1024*1024,env:{...process.env,NODE_OPTIONS:"",NODE_PATH:""}});
  expect(cli.error).toBeUndefined();
  expect(cli.status).toBe(2);
  expect(cli.stderr).toBe("prophet: "+diagnostic+"\n");
  const graph=JSON.parse(cli.stdout);
  expect(Object.keys(graph).sort()).toEqual(["nodes","roots"]);
  const transported=decodeGraph(graph);
  checkSources(result.input.sources);
  checkSources(transported.program.sources);
  for(const {completion} of [result,transported]){
    if(!isForkedCompletion(completion))throw Error("Expected both submission paths");
    expect(completion.state).toBe("partial");
    expect(resolveBoolean(completion.condition,completion.base.value.knowledge)).toBeUndefined();
    const [stop,active]=completion.consequent;
    const [value,skipped]=completion.alternate;
    expect(resolveBoolean(completion.condition,active.value.knowledge)).toBe(true);
    expect(resolveBoolean(completion.condition,skipped.value.knowledge)).toBe(false);
    checkStop(stop,active,client+"://uploads.invalid/test");
    expect(value).toMatchObject({type:"string",value:"skipped"});
    const paths=effectPaths(skipped.value.effects,skipped.value.knowledge);
    expect(paths.length).toBe(1);
    const events=paths[0].events;
    expect(events.map(e=>e.kind+" "+e.call.operation)).toEqual(["call process.env.get","return process.env.get"]);
    expect(events[0].call.args[0]).toMatchObject({value:"SEND"});
    const activeEvents=effectPaths(active.value.effects,active.value.knowledge)[0].events;
    expect(events[0].call===events[1].call).toBe(true);
    expect(activeEvents[0].call===events[0].call && activeEvents[1].call===events[1].call).toBe(true);
  }
},60000);
