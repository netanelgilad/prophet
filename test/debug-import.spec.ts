import { decodeGraph } from "./decode-cli-graph";
import { execFileSync, spawnSync } from "child_process";
import { createHash } from "crypto";
import { mkdtempSync, readFileSync, realpathSync, writeFileSync } from "fs";
import { copySync, removeSync } from "fs-extra";
import { join, resolve } from "path";
import { tmpdir } from "os";
import { assertPinnedNode } from "./commonjs/oracle";
import { runFile } from "../src/cli/runtime";
import { getProperties } from "../src/execution-context/Heap";
import { effectPaths, isExecutionBoundary, isForkedCompletion } from "../src";
import { ESString, TESString } from "../src/string/String";
import { TESBoolean, WithProperties } from "../src/types";
import { assume, resolveBoolean, strictEquality } from "../src/symbolic";

let directory: string;
beforeAll(assertPinnedNode);
beforeEach(()=>{directory=realpathSync(mkdtempSync(join(tmpdir(),"prophet-debug-")));});
afterEach(()=>removeSync(directory));

function analyze(source:string,processInput:object={env:{}},values:object={}) {
  writeFileSync(join(directory,"entry.cjs"),source);
  const environment=join(directory,"env.json");
  writeFileSync(environment,JSON.stringify({version:1,process:processInput,values}));
  return runFile({script:"entry.cjs",args:[],runtime:"node@24.21.0",maxSteps:100000,maxEvents:0,environment},directory);
}

function native(source:string,env:Record<string,string>={}) {
  writeFileSync(join(directory,"entry.cjs"),source);
  return JSON.parse(execFileSync(process.env.PROPHET_NODE_BINARY || process.execPath,
    ["--no-global-search-paths","-e","process.stdout.write(JSON.stringify(require('./entry.cjs')))"],
    {env,cwd:directory,encoding:"utf8",timeout:10000}));
}

test("ordinary Node script launch has no process type and shares tty and util builtin aliases",()=>{
  const source=`
    module.exports = !("type" in process) && process.type === undefined &&
      typeof require("tty") === "object" && require("tty") === require("node:tty") &&
      typeof require("util") === "object" && require("util") === require("node:util") &&
      require("util") !== require("tty");
  `;
  expect(native(source)).toBe(true);
  const result=analyze(source);
  expect(result.diagnostic).toBeUndefined();
  expect(result.completion).toMatchObject({value:true});
  for(const code of ['require("tty").isatty(1)','require("util").inspect({})',
    'process.type="renderer"','require("node:tty").x=true']) {
    const stopped=analyze(code);
    expect(stopped.status).toBe("analysis-stop");
    expect(isExecutionBoundary(stopped.completion!)).toBe(true);
  }
});

function installDebug() {
  const files:Record<string,string>={
    "package.json":"6c3d2c892db282317913ce7c340dd2edccd326bcafd18b644b8738144967d6ee",
    "src/index.js":"9a34fedeb2d269c46ed94e6f13039eb0d16d866dd460ec66fa3acd78122fa9fe",
    "src/node.js":"a3e83594a4ce88997e2e4fc66bc942b17b9d736290ad62560c7f09d6d0989ad0",
    "src/debug.js":"d8d1c1d6c387ab67c3f28d78fd0b20b9becd69442db9d3efe110ca464b509c8a",
    "node_modules/ms/package.json":"30fbfaa3840b2f63978ad4bcd7ed8dc24d277b818e4755fe93eda8cb1bc8b74c",
    "node_modules/ms/index.js":"4bd92209cb9dacf3e3773e725acb7aaec43ea9e78540324e4d0f73e5ce9adef7"
  };
  const target=join(directory,"node_modules/debug");
  copySync(resolve("node_modules/debug"),target);
  for(const name of Object.keys(files)) {
    expect(createHash("sha256").update(readFileSync(join(target,name))).digest("hex")).toBe(files[name]);
  }
  return target;
}

test("unchanged debug and nested ms reach the incomplete environment enumeration",()=>{
  const target=installDebug();
  const source='module.exports = typeof require("debug");';
  expect(native(source)).toBe("function");
  const result=analyze(source,{env:{DEBUG:null},stdout:"pipe",stderr:"pipe"});
  expect(result.status).toBe("analysis-stop");
  for (const path of ["src/index.js","src/node.js","src/debug.js","node_modules/ms/index.js"]) {
    const filename=join(target,path);
    expect(result.input.sources.get(filename)!.sha256)
      .toBe(createHash("sha256").update(readFileSync(filename)).digest("hex"));
  }
  expect(result.diagnostic).toMatch(/enumeration/i);
  expect(result.completion).toMatchObject({type:"ExecutionBoundary",kind:"unsupported"});
});

test("a conditional debug import retains the skipped path beside the enumeration boundary",()=>{
  installDebug();
  const source=`
    let loaded = false;
    if (process.env.ENABLE_LOGGING === "yes") loaded = typeof require("debug") === "function";
    module.exports = loaded;
  `;
  for (const enabled of [true,false]) {
    expect(native(source,{ENABLE_LOGGING:enabled?"yes":"no"})).toBe(enabled);
  }
  const result=analyze(source,{env:{
    ENABLE_LOGGING:{select:{condition:{symbolic:"boolean"},then:"yes",else:"no"}}
  }});
  if(!result.completion || !isForkedCompletion(result.completion)) throw Error("expected conditional import");
  const completion=result.completion;
  for(const [done,ctx] of [completion.consequent,completion.alternate]){
    const paths=effectPaths(ctx.value.effects,ctx.value.knowledge);
    expect(paths).toHaveLength(1);
    const calls=paths[0].events.filter(event=>event.kind==="call");
    expect(calls[0].call.operation).toBe("process.env.get");
    expect(calls[0].call.args[0]).toMatchObject({value:"ENABLE_LOGGING"});
    const active=resolveBoolean(completion.condition,ctx.value.knowledge);
    expect(active).toBeDefined();
    if(active) expect(done).toMatchObject({type:"ExecutionBoundary",kind:"unsupported",message:expect.stringMatching(/enumeration/i)});
    else expect(done).toMatchObject({value:false});
  }
});

test("a complete empty environment lets debug filter and reduce its options",()=>{
  installDebug();
  const source='module.exports = typeof require("debug");';
  expect(native(source)).toBe("function");
  const result=analyze(source,{envComplete:true,env:{},stdout:"pipe",stderr:"pipe"});
  const calls=effectPaths(result.current.value.effects)[0].events.filter(e=>e.kind==="call");
  expect(result.diagnostic).toBeUndefined();
  expect(result.completion).toMatchObject({value:"function"});
  expect(calls[3].call.args[0]).toMatchObject({value:"DEBUG"});
  const last=effectPaths(result.current.value.effects)[0].events.slice(-1)[0];
  expect(last).toMatchObject({kind:"return",value:{value:true}});
  expect(calls.map(e=>e.call.operation)).toEqual(["process.env.keys","process.env.get","process.env.get","process.env.delete"]);
  expect(calls[1].call.args[0]).toMatchObject({value:"DEBUG_FD"});
  expect(calls[2].call.args[0]).toMatchObject({value:"DEBUG"});
  for (const event of calls) expect(event.call.origin.sourceFile).toBe(join(directory,"node_modules/debug/src/node.js"));
});

test("unchanged debug checks a namespace after import and keeps the CommonJS cache",()=>{
  installDebug();
  const source=`
    const log=require("debug");
    module.exports=log===require("debug") && !log.enabled("example") &&
      log.names.length===0 && log.skips.length===0;
  `;
  expect(native(source,{TERM:"dumb"})).toBe(true);
  const result=analyze(source,{envComplete:true,env:{TERM:"dumb"},stdout:"pipe",stderr:"pipe"});
  expect(result.diagnostic).toBeUndefined();
  expect(result.completion).toMatchObject({value:true});
  const calls=effectPaths(result.current.value.effects)[0].events.filter(e=>e.kind==="call");
  expect(calls.map(e=>e.call.operation)).toEqual(["process.env.keys","process.env.get","process.env.get","process.env.delete"]);
});

test("debug persists a declared namespace through its process alias",()=>{
  installDebug();
  const source='module.exports = typeof require("debug");';
  expect(native(source,{DEBUG:"app"})).toBe("function");
  const result=analyze(source,{envComplete:true,env:{DEBUG:"app"},stdout:"pipe",stderr:"pipe"});
  const calls=effectPaths(result.current.value.effects)[0].events.filter(e=>e.kind==="call");
  expect(result.diagnostic).toBeUndefined();
  expect(result.completion).toMatchObject({value:"function"});
  expect(calls.map(e=>e.call.operation)).toEqual(["process.env.keys","process.env.get","process.env.get","process.env.set"]);
  expect(calls[3].call.args).toMatchObject([{value:"DEBUG"},{value:"app"}]);
});

test("the same debug import conditionally enables a namespace and changes its host operation",()=>{
  installDebug();
  const source='const log=require("debug");module.exports=log.enabled("app");';
  expect(native(source,{})).toBe(false);
  expect(native(source,{DEBUG:"app"})).toBe(true);
  const result=analyze(source,{envComplete:true,stdout:"pipe",stderr:"pipe",
    env:{DEBUG:{select:{condition:{symbolic:"boolean"},then:"app",else:null}}}});
  expect(result.diagnostic).toBeUndefined();
  const paths=effectPaths(result.current.value.effects);
  expect(paths).toHaveLength(2);
  const choices=paths.map(path=>{
    const calls=path.events.filter(e=>e.kind==="call");
    expect(calls.map(e=>e.call.operation).slice(0,3)).toEqual(["process.env.keys","process.env.get","process.env.get"]);
    expect(calls).toHaveLength(4);
    expect(calls[3].call.args[0]).toMatchObject({value:"DEBUG"});
    const enabled=resolveBoolean(result.completion as TESBoolean,path.knowledge);
    expect(path.events[1]).toMatchObject({kind:"return",value:{value:enabled?[{value:"DEBUG"}]:[]}});
    return [calls[3].call.operation,enabled];
  });
  expect(choices).toEqual(expect.arrayContaining([["process.env.set",true],["process.env.delete",false]]));
});

test("debug resolves wildcard inclusion and an exclusion before enabling a namespace",()=>{
  installDebug();
  const source=`
    const log=require("debug");
    module.exports=log.enabled("app:read") && !log.enabled("app:private") && !log.enabled("other");
  `;
  const env={DEBUG:"app:*, -app:private"};
  expect(native(source,env)).toBe(true);
  const result=analyze(source,{envComplete:true,env,stdout:"pipe",stderr:"pipe"});
  expect(result.diagnostic).toBeUndefined();
  expect(result.completion).toMatchObject({value:true});
});

test("a symbolic namespace exclusion controls the result after wildcard expansion",()=>{
  installDebug();
  const source='module.exports=require("debug").enabled("app:private");';
  const include="app:*", exclude="app:*, -app:private";
  const result=analyze(source,{envComplete:true,stdout:"pipe",stderr:"pipe",
    env:{DEBUG:{select:{condition:{ref:"include"},then:include,else:exclude}}}},
    {include:{symbolic:"boolean"}});
  expect(result.diagnostic).toBeUndefined();
  const flag=(result.initial.value.global.hostSlots!["node.environment"] as any).values.get("include");
  const answer=result.completion as TESBoolean;
  expect(resolveBoolean(answer)).toBeUndefined();
  // Both alternatives produce the same operation sequence with a symbolic argument.
  const paths=effectPaths(result.current.value.effects);
  expect(paths).toHaveLength(1);
  const write=paths[0].events.find(e=>e.kind==="call" && e.call.operation==="process.env.set")!;
  for(const enabled of [true,false]) {
    const name=enabled?include:exclude;
    expect(native(source,{DEBUG:name})).toBe(enabled);
    const knowledge=assume([],flag,enabled);
    expect(resolveBoolean(strictEquality(write.call.args[1],ESString(name),knowledge),knowledge)).toBe(true);
    expect(resolveBoolean(answer,knowledge)).toBe(enabled);
  }
});

function installPreviousDebug() {
  const target=join(directory,"node_modules/debug");
  const modules=resolve("node_modules/socket.io/node_modules");
  copySync(join(modules,"debug"),target);
  copySync(join(modules,"ms"),join(target,"node_modules/ms"));
  const files:Record<string,string>={
    "package.json": "52e804db05c49d5d9975af689fb68a6f10f1bdbbf3234371ec991aa34f845ede",
    "node.js": "fb8e17ea5969f4a43803c7776d31a1533f0dd9a186474ce2ee80cce3051ae274",
    "index.js": "9a34fedeb2d269c46ed94e6f13039eb0d16d866dd460ec66fa3acd78122fa9fe",
    "debug.js": "e456471b1ef3ee475b4c8cfb33247453a75a36479572bc5f3a691c16579a96a1",
    "node_modules/ms/package.json": "0a6ea00593e95e1847e5c57c60a2f9f46b5f909593f9f74fea8f099b2b2ccf2d",
    "node_modules/ms/index.js": "fa2dcc3c5ceeb749a1f0b2ba342634e7bb16556e5e9c373c72bf18842e8b719e"
  };
  for(const name of Object.keys(files)) {
    expect(createHash("sha256").update(readFileSync(join(target,name))).digest("hex")).toBe(files[name]);
  }
  return target;
}

// Observe the real package in a child with synthetic variables. Ignore
// runtime internals by checking the nearest JavaScript caller of each trap.
function traceNativeDebug(source:string,enabled:boolean,origin:string) {
  writeFileSync(join(directory,"entry.cjs"),source);
  const code=`
    const original=process.env;
    delete original.__CF_USER_TEXT_ENCODING;
    const events=[];
    Error.prepareStackTrace=(_,frames)=>frames;
    function record(op,key){
      const frames=new Error().stack;
      const caller=frames.slice(2).find(frame=>frame.getFileName());
      if(caller && caller.getFileName()===${JSON.stringify(origin)})events.push([op,key]);
    }
    process.env=new Proxy(original,{
      get(t,k){record('get',k);return t[k]},
      ownKeys(t){record('keys',null);return Reflect.ownKeys(t)},
      set(t,k,v){record('set',k);t[k]=v;return true},
      deleteProperty(t,k){record('delete',k);return delete t[k]}
    });
    const value=require('./entry.cjs');
    process.env=original;
    process.stdout.write(JSON.stringify({events,value}));
  `;
  return JSON.parse(execFileSync(process.env.PROPHET_NODE_BINARY||process.execPath,
    ["--no-global-search-paths","-e",code],{cwd:directory,encoding:"utf8",timeout:10000,
      env:enabled?{DEBUG:"app",OTHER:"unused"}:{OTHER:"unused"}}));
}

for(const version of ["2.3.3","2.6.9"]) test("debug "+version+" import observations match native operations for both namespace choices",()=>{
  const previous=version==="2.3.3";
  const target=previous?installPreviousDebug():installDebug();
  const source='module.exports=require("debug").enabled("app");';
  const result=analyze(source,{envComplete:true,stdout:"pipe",stderr:"pipe",env:{
    DEBUG:{select:{condition:{symbolic:"boolean"},then:"app",else:null}},OTHER:"unused"}});
  expect(result.diagnostic).toBeUndefined();
  const paths=effectPaths(result.current.value.effects);
  expect(paths).toHaveLength(2);
  for(const enabled of [false,true]) {
    const origin=join(target,previous?"node.js":"src/node.js");
    const expected=[...(previous?[]:[["keys",null]]),["get","DEBUG_FD"],["get","DEBUG"],[enabled?"set":"delete","DEBUG"]];
    expect(traceNativeDebug(source,enabled,origin)).toEqual({events:expected,value:enabled});
    const matching=paths.filter(path=>resolveBoolean(result.completion as TESBoolean,path.knowledge)===enabled);
    expect(matching).toHaveLength(1);
    const ms=join(target,"node_modules/ms/index.js");
    expect(result.input.sources.get(ms)!.sha256).toBe(createHash("sha256").update(readFileSync(ms)).digest("hex"));
    if(!previous) {
      const names=enabled?["DEBUG","OTHER"]:["OTHER"];
      expect(matching[0].events[1]).toMatchObject({kind:"return",value:{value:names.map(value=>({value}))}});
    }
    const calls=matching[0].events.filter(e=>e.kind==="call").map(e=>e.call);
    expect(calls.map(call=>[call.operation.slice("process.env.".length),call.args.length?(call.args[0] as TESString).value:null])).toEqual(expected);
    for(const call of calls) {
      expect(call.origin.sourceFile).toBe(origin);
      expect(call.operation).toMatch(/^process\.env\./);
    }
  }
});

test("util.inspect exposes stable metadata and explicitly stops before formatting",()=>{
  const source=`
    const inspect=require("util").inspect;
    module.exports=inspect===require("node:util").inspect && typeof inspect==="function" &&
      inspect.name==="inspect" && inspect.length===2;
  `;
  expect(native(source)).toBe(true);
  expect(analyze(source).completion).toMatchObject({value:true});
  for (const extra of ['require("util").inspect=1','require("util").inspect.length=1',
    'require("util").inspect.name=""','new (require("util").inspect)()']) {
    expect(analyze(extra).status).toBe("analysis-stop");
  }
  const call=analyze('require("util").inspect({})');
  expect(call.status).toBe("analysis-stop");
  expect(effectPaths(call.current.value.effects)[0].events.map(e=>[e.kind,e.call.operation]))
    .toEqual([["call","util.inspect"]]);
});

test("unchanged debug consults the declared stderr pipe before selecting color",()=>{
  installDebug();
  const source='module.exports=require("debug").useColors();';
  expect(native(source)).toBe(false);
  const result=analyze(source,{envComplete:true,env:{},stdout:"pipe",stderr:"pipe"});
  expect(result.diagnostic).toBeUndefined();
  expect(result.completion).toMatchObject({value:false});
  const calls=effectPaths(result.current.value.effects)[0].events.filter(e=>e.kind==="call");
  expect(calls[calls.length-1].call).toMatchObject({operation:"tty.isatty",args:[{value:2}]});
});

test("isatty follows declared stdout and stderr pipe identities and leaves other descriptors unknown",()=>{
  const source=`
    const tty=require("tty");
    module.exports=tty.isatty===require("node:tty").isatty && tty.isatty.name==="isatty" &&
      tty.isatty.length===1 && tty.isatty(1)===false && tty.isatty(2)===false;
  `;
  expect(native(source)).toBe(true);
  const result=analyze(source,{stdout:"pipe",stderr:"pipe"});
  expect(result.diagnostic).toBeUndefined();
  expect(result.completion).toMatchObject({value:true});
  const events=effectPaths(result.current.value.effects)[0].events;
  expect(events.map(e=>[e.call.operation,e.kind])).toEqual([
    ["tty.isatty","call"],["tty.isatty","return"],["tty.isatty","call"],["tty.isatty","return"]
  ]);
  for(const code of ['require("tty").isatty(0)','require("tty").isatty(2)',
    'require("tty").isatty(99)']) {
    const unknown=analyze(code,{stdout:"pipe"});
    expect(unknown.status).toBe("analysis-stop");
    expect(effectPaths(unknown.current.value.effects)[0].events.map(e=>e.kind)).toEqual(["call"]);
  }
});

test("a descriptor choice preserves a known pipe beside an unclassified terminal",()=>{
  const source='module.exports=require("tty").isatty(process.env.FLAG==="yes"?1:2);';
  const result=analyze(source,{stdout:"pipe",env:{FLAG:{select:{
    condition:{symbolic:"boolean"},then:"yes",else:"no"}}}});
  if(!result.completion || !isForkedCompletion(result.completion)) throw Error("expected a mixed result");
  const alternatives=[result.completion.consequent,result.completion.alternate];
  for(const [completion,ctx] of alternatives) {
    const events=effectPaths(ctx.value.effects,ctx.value.knowledge)[0].events.filter(e=>e.call.operation==="tty.isatty");
    if(isExecutionBoundary(completion)) {
      expect(completion.kind).toBe("unsupported");
      expect(events.map(e=>e.kind)).toEqual(["call"]);
    } else {
      expect(completion).toMatchObject({value:false});
      expect(events.map(e=>e.kind)).toEqual(["call","return"]);
    }
  }
  expect(alternatives.filter(([done])=>isExecutionBoundary(done))).toHaveLength(1);
});

test("Node rejects invalid descriptor types and ranges without consulting a terminal",()=>{
  const source=`
    const isatty=require("node:tty").isatty;
    const obj={valueOf(){throw "must not convert";}};
    module.exports=!isatty() && !isatty(-1) && !isatty(1.1) && !isatty(2147483648) &&
      !isatty(Infinity) && !isatty(NaN) && !isatty("1") && !isatty(obj) &&
      !isatty(function(){}) && !isatty(null) && !isatty(true);
  `;
  expect(native(source)).toBe(true);
  const result=analyze(source);
  expect(result.diagnostic).toBeUndefined();
  expect(result.completion).toMatchObject({value:true});
  const events=effectPaths(result.current.value.effects)[0].events;
  expect(events.filter(e=>e.kind==="return")).toHaveLength(11);
});

test("creating a debug logger preserves disabled behavior and pipe color selection",()=>{
  installDebug();
  const source=`
    const log=require("debug")("example:router");
    module.exports=log.namespace==="example:router" && !log.enabled && !log.useColors &&
      log("discarded")===undefined;
  `;
  expect(native(source)).toBe(true);
  const result=analyze(source,{envComplete:true,env:{},stdout:"pipe",stderr:"pipe"});
  expect(result.diagnostic).toBeUndefined();
  expect(result.completion).toMatchObject({value:true});
});

test("logger color uses the full UTF-16 namespace including overflow",()=>{
  installDebug();
  for(const namespace of ["express:router:layer","app:😀","long:"+ "a".repeat(64)]) {
    const source='module.exports=require("debug")('+JSON.stringify(namespace)+').color;';
    const expected=native(source);
    expect(typeof expected).toBe("number");
    const result=analyze(source,{envComplete:true,env:{},stdout:"pipe",stderr:"pipe"});
    expect(result.diagnostic).toBeUndefined();
    expect(result.completion).toMatchObject({value:expected});
  }
});

function installExpressLayer() {
  installDebug();
  for(const name of ["express","path-to-regexp"]) {
    copySync(resolve("node_modules",name),join(directory,"node_modules",name),{
      filter:source=>source!==resolve("node_modules",name,"node_modules")
    });
  }
  const files:Record<string,string>={
    "express/package.json": "c8c3c3159737c9747b5f77f0a5312a890a416563250cf5a12e3d09032f02e91b",
    "express/lib/router/layer.js": "c90709dcba8d9a6cfd1f2b4ef6d7a22d833e317f0c876d884342cee5a96f8a02",
    "path-to-regexp/package.json": "643e7a3db344a1513c1c7797d2aff9c50fc52cab665233e11768cfbca9f8c0f9",
    "path-to-regexp/index.js": "a43ef587042b851058f07c35e9d10fd58ccea14a826bcb33f5acf8158e1661e7"
};
  for(const name of Object.keys(files)) {
    const path=join(directory,"node_modules",name);
    expect(createHash("sha256").update(readFileSync(path)).digest("hex")).toBe(files[name]);
  }
}

test("Express router layer imports its real logger and path compiler",()=>{
  installExpressLayer();
  const source='module.exports=typeof require("express/lib/router/layer");';
  expect(native(source)).toBe("function");
  const result=analyze(source,{envComplete:true,env:{},stdout:"pipe",stderr:"pipe"});
  expect(result.diagnostic).toBeUndefined();
  expect(result.completion).toMatchObject({value:"function"});
  for(const name of ["express/lib/router/layer.js","path-to-regexp/index.js","debug/src/node.js","debug/node_modules/ms/index.js"]) {
    const path=join(directory,"node_modules",name);
    expect(result.input.sources.get(path)!.sha256).toBe(createHash("sha256").update(readFileSync(path)).digest("hex"));
  }
  const calls=effectPaths(result.current.value.effects)[0].events.filter(e=>e.kind==="call").map(e=>e.call);
  expect(calls.map(call=>call.operation)).toEqual([
    "process.env.keys","process.env.get","process.env.get","process.env.delete","tty.isatty"
  ]);
  for(const call of calls) expect(call.origin.sourceFile).toBe(join(directory,"node_modules/debug/src/node.js"));
});

test("the imported Layer request helper forwards only the thrown branch to next",()=>{
  installExpressLayer();
  const source=`
    const Layer=require("express/lib/router/layer");
    let trace="";
    const layer={handle:function handler(req,res,next){
      trace+="enter";
      if(req.fail) throw new Error("selected");
      trace+=":done";
    }};
    Layer.prototype.handle_request.call(layer,{fail:process.env.FAIL==="yes"},{},
      function next(error){trace+=":next:"+error.message;});
    module.exports=trace;
  `;
  const result=analyze(source,{envComplete:true,stdout:"pipe",stderr:"pipe",env:{
    FAIL:{select:{condition:{ref:"fail"},then:"yes",else:"no"}}}},{fail:{symbolic:"boolean"}});
  expect(result.diagnostic).toBeUndefined();
  const flag=(result.initial.value.global.hostSlots!["node.environment"] as any).values.get("fail");
  for(const fail of [false,true]) {
    const observed=native(source,{FAIL:fail?"yes":"no"});
    expect(observed).toBe(fail?"enter:next:selected":"enter:done");
    const facts=assume([],flag,fail);
    expect(resolveBoolean(strictEquality(result.completion!,ESString(observed),facts),facts)).toBe(true);
  }
});

test("Express Layer decodes a route parameter or throws a 400 for malformed UTF-8",()=>{
  installExpressLayer();
  const source=`
    const Layer=require("express/lib/router/layer");
    const layer=new Layer("/items/:id",{},function handler(req,res,next){});
    try {
      module.exports=layer.match(process.env.REQUEST_PATH)?layer.params.id:"miss";
    } catch(error) {
      module.exports=error instanceof URIError && error.status===400 && error.statusCode===400
        ?error.message:"unexpected";
    }
  `;
  const good="/items/a%2Fb%20%C3%A9",bad="/items/%C0%AF";
  const result=analyze(source,{envComplete:true,env:{
    REQUEST_PATH:{select:{condition:{ref:"valid"},then:good,else:bad}}
  },stdout:"pipe",stderr:"pipe"},{valid:{symbolic:"boolean"}});
  expect(result.diagnostic).toBeUndefined();
  const flag=(result.initial.value.global.hostSlots!["node.environment"] as any).values.get("valid");
  for(const valid of [false,true]) {
    const expected=native(source,{REQUEST_PATH:valid?good:bad});
    expect(expected).toBe(valid?"a/b é":"Failed to decode param '%C0%AF'");
    const facts=assume([],flag,valid);
    expect(resolveBoolean(strictEquality(result.completion!,ESString(expected),facts),facts)).toBe(true);
  }
});

test("debug converts underscored options with its actual replacement callback",()=>{
  installDebug();
  const source=`
    const debug=require("debug");
    module.exports=debug.inspectOpts.showHidden===true && debug.inspectOpts.colors===false;
  `;
  const env={DEBUG_SHOW_HIDDEN:"enabled",DEBUG_COLORS:"no"};
  expect(native(source,env)).toBe(true);
  const result=analyze(source,{envComplete:true,env,stdout:"pipe",stderr:"pipe"});
  expect(result.diagnostic).toBeUndefined();
  expect(result.completion).toMatchObject({value:true});
});

test("the same underscored option can enable or disable inspect output settings",()=>{
  installDebug();
  const source='module.exports=require("debug").inspectOpts.showHidden;';
  const result=analyze(source,{envComplete:true,env:{
    DEBUG_SHOW_HIDDEN:{select:{condition:{ref:"show"},then:"enabled",else:"off"}}
  },stdout:"pipe",stderr:"pipe"},{show:{symbolic:"boolean"}});
  expect(result.diagnostic).toBeUndefined();
  const flag=(result.initial.value.global.hostSlots!["node.environment"] as any).values.get("show");
  const output=result.completion as TESBoolean;
  expect(resolveBoolean(output,[])).toBeUndefined();
  for(const show of [false,true]) {
    const expected=native(source,{DEBUG_SHOW_HIDDEN:show?"enabled":"off"});
    expect(expected).toBe(show);
    expect(resolveBoolean(output,assume([],flag,show))).toBe(show);
  }
});

test("the unchanged path compiler distinguishes a captured route and an unrelated path",()=>{
  installExpressLayer();
  const source=`
    const compile=require("path-to-regexp");
    const keys=[];
    const pattern=compile("/items/:id",keys,{});
    const match=pattern.exec(process.env.REQUEST_PATH);
    module.exports=keys.length===1 && keys[0].name==="id" &&
      (match===null?"miss":match[1]);
  `;
  const result=analyze(source,{envComplete:true,env:{
    REQUEST_PATH:{select:{condition:{ref:"item"},then:"/ITEMS/42",else:"/elsewhere"}}
  }},{item:{symbolic:"boolean"}});
  expect(result.diagnostic).toBeUndefined();
  const flag=(result.initial.value.global.hostSlots!["node.environment"] as any).values.get("item");
  for(const item of [false,true]) {
    const observed=native(source,{REQUEST_PATH:item?"/ITEMS/42":"/elsewhere"});
    expect(observed).toBe(item?"42":"miss");
    const facts=assume([],flag,item);
    expect(resolveBoolean(strictEquality(result.completion!,ESString(observed),facts),facts)).toBe(true);
  }
});

test("an unchanged Express Layer matches a literal route and clears state after a miss",()=>{
  installExpressLayer();
  const source=`
    const Layer=require("express/lib/router/layer");
    const layer=new Layer("/health",{},function check(){});
    const hit=layer.match("/HEALTH/") && layer.path==="/HEALTH/" && layer.name==="check";
    module.exports=hit && !layer.match("/elsewhere") &&
      layer.params===undefined && layer.path===undefined;
  `;
  expect(native(source)).toBe(true);
  const result=analyze(source,{envComplete:true,env:{},stdout:"pipe",stderr:"pipe"});
  expect(result.diagnostic).toBeUndefined();
  expect(result.completion).toMatchObject({value:true});
});

test("the original Layer only invokes a handler for the selected literal route",()=>{
  installExpressLayer();
  const source=`
    const Layer=require("express/lib/router/layer");
    let trace="";
    const layer=new Layer("/health",{},function check(req,res,next){
      trace+=req.path;
    });
    const path=process.env.REQUEST_PATH;
    if(layer.match(path)) layer.handle_request({path:layer.path},{},function next(){trace+="next";});
    module.exports=trace;
  `;
  const result=analyze(source,{envComplete:true,stdout:"pipe",stderr:"pipe",env:{
    REQUEST_PATH:{select:{condition:{ref:"hit"},then:"/HEALTH",else:"/other"}}
  }},{hit:{symbolic:"boolean"}});
  expect(result.diagnostic).toBeUndefined();
  const flag=(result.initial.value.global.hostSlots!["node.environment"] as any).values.get("hit");
  for(const hit of [false,true]) {
    const expected=native(source,{REQUEST_PATH:hit?"/HEALTH":"/other"});
    expect(expected).toBe(hit?"/HEALTH":"");
    const facts=assume([],flag,hit);
    expect(resolveBoolean(strictEquality(result.completion!,ESString(expected),facts),facts)).toBe(true);
  }
});

function cliHistory(fixture:string,maxEvents:number):ReturnType<typeof runFile>["current"] {
  const cli=spawnSync(process.env.PROPHET_NODE_BINARY || process.execPath,
    [resolve("bin/prophet.js"),"--environment",fixture,"--max-events",String(maxEvents),"--",join(directory,"entry.cjs")],
    {encoding:"utf8",timeout:30000,maxBuffer:32*1024*1024,env:{...process.env,NODE_OPTIONS:"",NODE_PATH:""}});
  expect(cli.error).toBeUndefined();
  expect(cli.status).toBe(0);
  expect(cli.stderr).toBe("");
  const graph=JSON.parse(cli.stdout);
  expect(Object.keys(graph).sort()).toEqual(["nodes","roots"]);
  return decodeGraph(graph).current;
}

test("two HTTP arrivals through Express Layer preserve per-request effects and earlier state",()=>{
  installExpressLayer();
  const source=`
    const Layer=require("express/lib/router/layer");
    let visits=0;
    const item=new Layer("/health/:id",{},function check(req,res,next){
      visits++;
      res.end(process.env.PUBLIC_LABEL+visits+":"+item.params.id);
    });
    const server=require("http").createServer(function serve(req,res){
      let matched;
      try { matched=item.match(req.url); }
      catch(error) {
        if(error instanceof URIError && error.status===400) return res.end("invalid");
        throw error;
      }
      if(matched)item.handle_request(req,res,function next(){res.end("error");});
      else res.end("miss");
    });
  `;
  const env={PUBLIC_LABEL:"hit"};
  const hit="/HEALTH/a%2Fb", miss="/other", invalid="/health/%C0%AF";
  const choices=[hit,miss,invalid];
  const fixture=join(directory,"env.json");
  writeFileSync(fixture,JSON.stringify({version:1,process:{envComplete:true,env,stdout:"pipe",stderr:"pipe"},
    http:{requests:{method:"GET",url:{select:{condition:{symbolic:"boolean"},then:hit,else:{select:{condition:{symbolic:"boolean"},then:miss,else:invalid}}}}}}}));
  writeFileSync(join(directory,"entry.cjs"),source+'server.listen(8080);');
  const result=runFile({script:"entry.cjs",args:[],runtime:"node@24.21.0",maxSteps:100000,maxEvents:2,environment:fixture},directory);
  expect(result.diagnostic).toBeUndefined();
  expect(result.status).toBe("evaluated");
  const cliCurrent=cliHistory(fixture,2);
  function observedHistories(current:typeof result.current) {
    const histories=new Set<string>();
    const startups=new Set<string>();
    for(const path of effectPaths(current.value.effects)) {
      const calls=path.events.filter(e=>e.kind==="call").map(e=>e.call);
      const sequence:string[]=[], bodies:string[]=[], urls:string[]=[];
      const listening=calls.some(c=>c.operation==="http.server.listening");
      const failed=calls.some(c=>c.operation==="http.server.error");
      expect(listening).toBe(!failed);
      let visits=0;
      for(const call of calls) {
        if(call.operation==="http.server.request") {
          expect(listening).toBe(true);
          sequence.push("request");
          const input=getProperties(call.args[1] as WithProperties,current).url;
          const url=choices.filter(name=>
            resolveBoolean(strictEquality(input,ESString(name),path.knowledge),path.knowledge)===true);
          expect(url).toHaveLength(1);
          urls.push(url[0]);
        }
        if(call.operation==="process.env.get" && (call.args[0] as TESString).value==="PUBLIC_LABEL") {
          expect(call.origin.sourceFile).toBe(join(directory,"entry.cjs"));
          sequence.push("read");
        }
        if(call.operation==="http.response.end") {
          sequence.push("end");
          const url=urls[bodies.length];
          const expectedBody=url===hit?"hit"+(++visits)+":a/b":url===miss?"miss":"invalid";
          expect(resolveBoolean(strictEquality(call.args[0],ESString(expectedBody),path.knowledge),path.knowledge)).toBe(true);
          bodies.push(expectedBody);
        }
      }
      expect(sequence).toEqual(bodies.reduce<string[]>((events,body)=>events.concat(
        body.startsWith("hit")?["request","read","end"]:["request","end"]),[]));
      if(!urls.length) startups.add(failed?"bind error":"waiting");
      histories.add(bodies.join(","));
    }
    expect(startups).toEqual(new Set(["waiting","bind error"]));
    return histories;
  }
  const expected=new Set<string>([""]);
  for(const first of choices) for(const second of choices) {
    // No bind or transport. Emit parsed requests on the native server and
    // compare the guest's end calls, never delivery to a client.
    const observed=native(source+`
      const bodies=[];
      const response={end:function end(body){bodies.push(body);}};
      server.emit("request",{url:"${first}"},response);
      server.emit("request",{url:"${second}"},response);
      module.exports=bodies;
    `,env);
    let nativeVisits=0;
    expect(observed).toEqual([first,second].map(url=>
      url===hit?"hit"+(++nativeVisits)+":a/b":url===miss?"miss":"invalid"));
    expected.add(observed[0]);
    expected.add(observed.join(","));
  }
  expect(expected.size).toBe(13);
  expect(observedHistories(result.current)).toEqual(expected);
  expect(observedHistories(cliCurrent)).toEqual(expected);
},40000);

function installExpressRoute() {
  installExpressLayer();
  for(const name of ["array-flatten","methods"]) {
    copySync(resolve("node_modules",name),join(directory,"node_modules",name));
  }
  const files:Record<string,string>={
    "array-flatten/package.json":"5c5e0e10cfa23f163d1fe68aa57a881d09cac39d720e1361c697b86c4d33e0f5",
    "array-flatten/array-flatten.js":"766ca145b6d25e3d60f352a716e8fa1876bcdf362c0767c360cf24f335bc281e",
    "methods/package.json":"1aea21641646c87a589208a9363141cd2acd503db45c635f8217613c45837c09",
    "methods/index.js":"670576bfe96eb9e4fecd1e8c19f491a68b9bfd7da0e7564cd0a3c2ebd3839180",
    "express/lib/router/route.js":"86db123570815a63dc23aa88d73e1b3dce908692ac2e3cf20fa350d69de63337"
  };
  for(const file of Object.keys(files)) {
    expect(createHash("sha256").update(readFileSync(join(directory,"node_modules",file))).digest("hex")).toBe(files[file]);
  }
}

test("Express Route installs methods from the pinned HTTP catalog",()=>{
  installExpressRoute();
  const source=`
    const Route=require("express/lib/router/route");
    const route=new Route("/items");
    module.exports=typeof route.get==="function" && typeof route.query==="function" &&
      typeof route["m-search"]==="function" && route.unknown===undefined &&
      require("http").METHODS===require("node:http").METHODS;
  `;
  expect(native(source)).toBe(true);
  const result=analyze(source,{envComplete:true,env:{},stdout:"pipe",stderr:"pipe"});
  expect(result.diagnostic).toBeUndefined();
  expect(result.completion).toMatchObject({value:true});
});

test("Express Route registers a handler and distinguishes methods",()=>{
  installExpressRoute();
  const source=`
    const Route=require("express/lib/router/route");
    const route=new Route("/items");
    route.get(function list(){});
    module.exports=route._handles_method(process.env.METHOD);
  `;
  expect(native(source,{METHOD:"HEAD"})).toBe(true);
  expect(native(source,{METHOD:"POST"})).toBe(false);
  const result=analyze(source,{envComplete:true,env:{
    METHOD:{select:{condition:{ref:"head"},then:"HEAD",else:"POST"}}
  },stdout:"pipe",stderr:"pipe"},{head:{symbolic:"boolean"}});
  expect(result.diagnostic).toBeUndefined();
  const flag=(result.initial.value.global.hostSlots!["node.environment"] as any).values.get("head");
  for(const head of [false,true]) {
    expect(resolveBoolean(result.completion as TESBoolean,assume([],flag,head))).toBe(head);
  }
});

function installExpressRouter() {
  installExpressRoute();
  for(const name of ["utils-merge","depd","parseurl","setprototypeof"]) {
    copySync(resolve("node_modules",name),join(directory,"node_modules",name));
  }
  const checks:Record<string,string>={
    "utils-merge/package.json": "6238e6d7e2fddd3e4826014b4e69cb20d332b472999728a7157db454c69121b8",
    "utils-merge/index.js": "ec62860d6445addffd574f640451ea92e0558b6df793b2e0f1c7175fc2ff6366",
    "depd/package.json": "5a3659bcc2e47b25ebf9f23f38eb9452a58920bfe4b59410bfa6fe84639a3b99",
    "depd/index.js": "4d587a5662e20a7bb9bfe6555afe5987e1b80303a819b447394f37a93297ee91",
    "depd/lib/browser/index.js": "10b4d4a4e9d14e9e6a5ab7ced64405ef90e6bec94d479a8e223cbba88828ad79",
    "parseurl/package.json": "98c7b953c844cac7c0be2d5abc6559c6fd3a6075fd159b04c0f1bf46145bfed2",
    "parseurl/index.js": "811223d4a19492ccc642384dc84f0af4ad935557dfe8f63750d7ffd673e40f17",
    "setprototypeof/package.json": "5b39ddf23d2c12a751cb4af2ce12dd5c87314350be7526fff69b4a3ff2a2d538",
    "setprototypeof/index.js": "3e3495ca7ae72a7f0ca459f47dd3d97ae3a48fa4b1a669a31672be778cc97a5f",
    "setprototypeof/test/index.js": "44bed5fcccb6c8f6cd92ff4bc034005b9d46ba560c572979944772555d4f2585",
    "express/lib/router/index.js": "19c5ca9b025396612dbe464d07fbe7104ff9170c4d6a1c7e5507df4dbbf4d5cb"
  };
  for(const file of Object.keys(checks)) {
    expect(createHash("sha256").update(readFileSync(join(directory,"node_modules",file))).digest("hex")).toBe(checks[file]);
  }
}

test("Express Router imports with the native prototype helper and initializes depd",()=>{
  installExpressRouter();
  const source=`
    const Router=require("express/lib/router");
    module.exports=typeof Router==="function" && typeof Router.handle==="function" &&
      typeof Router.get==="function" && typeof Router.all==="function" &&
      typeof Object.setPrototypeOf==="function" && require("setprototypeof")===Object.setPrototypeOf;
  `;
  expect(native(source)).toBe(true);
  const processInput={envComplete:true,env:{},stdout:"pipe",stderr:"pipe"};
  const result=analyze(source,processInput);
  expect(result.diagnostic).toBeUndefined();
  expect(result.completion).toMatchObject({value:true});
  const origin=join(directory,"node_modules/depd/index.js");
  const histories=effectPaths(result.current.value.effects);
  expect(histories.length).toBeGreaterThan(0);
  for (const path of histories) {
    const calls=path.events.filter(e=>e.kind==="call" && e.call.origin.sourceFile===origin).map(e=>e.call);
    expect(calls.filter(c=>c.operation==="Error.captureStackTrace")).toHaveLength(1);
    expect(calls.filter(c=>c.operation==="process.env.get").map(c=>(c.args[0] as TESString).value))
      .toEqual(["NO_DEPRECATION","TRACE_DEPRECATION"]);
  }

  const factory=`
    const Router=require("express/lib/router");
    const router=Router({strict:true});
    const other=Router();
    function handler(req,res){}
    const route=router.route("/items");
    const same=route.get(handler)===route;
    const layer=router.stack[0];
    module.exports=router.strict && router.handle===Router.handle && same &&
      router.stack.length===1 && other.stack.length===0 && layer.route.path==="/items" &&
      layer.route.stack[0].handle===handler && layer.route._handles_method("HEAD") &&
      !layer.route._handles_method("POST");
  `;
  expect(native(factory)).toBe(true);
  const created=analyze(factory,processInput);
  expect(created.diagnostic).toBeUndefined();
  expect(created.completion).toMatchObject({value:true});

  const dispatch=`
    const Router=require("express/lib/router");
    const router=Router();
    const req={method:"HEAD",url:"/items?limit=1"};
    const res={};
    let trace="";
    router.route("/items").get(function(request,response){
      if(request===req && response===res && request.route.path==="/items")trace+="hit";
    });
    router(req,res,function(){trace+="next";});
    module.exports=trace==="hit" && req.originalUrl==="/items?limit=1";
  `;
  expect(native(dispatch)).toBe(true);
  const delivered=analyze(dispatch,processInput);
  expect(delivered.diagnostic).toBeUndefined();
  expect(delivered.completion).toMatchObject({value:true});

  // A fresh module calls depd like the Router. Verify the selected caller
  // and the warning dictionary without overriding any builtin.
  writeFileSync(join(directory,"consumer.cjs"),`
    const warn=require("depd")("consumer");
    module.exports=warn._file===__filename && warn._namespace==="consumer" &&
      !warn._ignored && !warn._traced && !("toString" in warn._warned) &&
      Object.keys(warn._warned).length===0;
  `);
  const probe='module.exports=require("./consumer.cjs");';
  expect(native(probe)).toBe(true);
  const reached=analyze(probe,{envComplete:true,env:{},stdout:"pipe",stderr:"pipe"});
  expect(reached.diagnostic).toBeUndefined();
  expect(reached.completion).toMatchObject({value:true});
});

test("Express Route.dispatch falls back from HEAD to GET and skips GET handlers for POST",()=>{
  installExpressRoute();
  const source=`
    const Route=require("express/lib/router/route");
    const route=new Route("/items");
    let trace="";
    route.get(function first(req,res,next){
      trace+=process.env.FIRST;
      next();
      trace+=":return";
    },function second(req,res,next){
      trace+=process.env.SECOND;
      next();
    });
    const req={method:process.env.METHOD};
    route.dispatch(req,{},function done(error){
      trace+=error?":error":":done";
    });
    module.exports=req.route===route && trace;
  `;
  const env={FIRST:"first",SECOND:":second"};
  const result=analyze(source,{envComplete:true,env:{...env,
    METHOD:{select:{condition:{ref:"head"},then:"HEAD",else:"POST"}}
  },stdout:"pipe",stderr:"pipe"},{head:{symbolic:"boolean"}});
  expect(result.diagnostic).toBeUndefined();
  const flag=(result.initial.value.global.hostSlots!["node.environment"] as any).values.get("head");
  const paths=effectPaths(result.current.value.effects);
  expect(paths).toHaveLength(2);
  for(const head of [false,true]) {
    const observed=native(source,{...env,METHOD:head?"HEAD":"POST"});
    expect(observed).toBe(head?"first:second:done:return":":done");
    const matching=paths.filter(path=>resolveBoolean(flag,path.knowledge)===head);
    expect(matching).toHaveLength(1);
    const path=matching[0];
    expect(resolveBoolean(strictEquality(result.completion!,ESString(observed),path.knowledge),path.knowledge)).toBe(true);
    const reads=path.events.filter(e=>e.kind==="call" && e.call.operation==="process.env.get" &&
      e.call.origin.sourceFile===join(directory,"entry.cjs"));
    expect(reads.map(e=>(e.call.args[0] as TESString).value)).toEqual(head?["METHOD","FIRST","SECOND"]:["METHOD"]);
  }
});

test("Express Route.dispatch forwards thrown errors and resumes ordinary handlers after recovery",()=>{
  installExpressRoute();
  const source=`
    const Route=require("express/lib/router/route");
    const route=new Route("/items");
    let trace="";
    route.get(function first(req,res,next){
      trace+="first";
      if(process.env.FAIL==="yes") throw new Error("selected");
      next();
    },function ordinary(req,res,next){
      trace+=":ordinary";
      next();
    },function recover(error,req,res,next){
      trace+=":recover:"+error.message;
      next();
    },function last(req,res,next){
      trace+=":last";
      next();
    });
    route.dispatch({method:"GET"},{},function done(error){
      trace+=error?":unexpected":":done";
    });
    module.exports=trace;
  `;
  const result=analyze(source,{envComplete:true,env:{
    FAIL:{select:{condition:{ref:"fail"},then:"yes",else:"no"}}
  },stdout:"pipe",stderr:"pipe"},{fail:{symbolic:"boolean"}});
  expect(result.diagnostic).toBeUndefined();
  const flag=(result.initial.value.global.hostSlots!["node.environment"] as any).values.get("fail");
  for(const fail of [false,true]) {
    const observed=native(source,{FAIL:fail?"yes":"no"});
    expect(observed).toBe(fail?"first:recover:selected:last:done":"first:ordinary:last:done");
    const facts=assume([],flag,fail);
    expect(resolveBoolean(strictEquality(result.completion!,ESString(observed),facts),facts)).toBe(true);
  }
});

test("explicit HEAD dispatch overrides GET fallback and forwards an unhandled next error",()=>{
  installExpressRoute();
  const source=`
    const Route=require("express/lib/router/route");
    const route=new Route("/items");
    let trace="";
    route.get(function list(req,res,next){trace+="get";next();});
    route.head(function headers(req,res,next){
      trace+="head";
      next(new Error("headers"));
    },function skipped(req,res,next){trace+=":unexpected";next();});
    route.dispatch({method:process.env.METHOD},{},function done(error){
      trace+=error?":done:"+error.message:":done";
    });
    module.exports=trace;
  `;
  const result=analyze(source,{envComplete:true,env:{
    METHOD:{select:{condition:{ref:"head"},then:"HEAD",else:"GET"}}
  },stdout:"pipe",stderr:"pipe"},{head:{symbolic:"boolean"}});
  expect(result.diagnostic).toBeUndefined();
  const flag=(result.initial.value.global.hostSlots!["node.environment"] as any).values.get("head");
  for(const head of [false,true]) {
    const observed=native(source,{METHOD:head?"HEAD":"GET"});
    expect(observed).toBe(head?"head:done:headers":"get:done");
    const facts=assume([],flag,head);
    expect(resolveBoolean(strictEquality(result.completion!,ESString(observed),facts),facts)).toBe(true);
  }
});

test("Node stack hooks are writable and isolated across launches",()=>{
  const source=`
    const capture=Error.captureStackTrace, prepare=Error.prepareStackTrace;
    const correct=Error.stackTraceLimit===10 && capture.name==="captureStackTrace" &&
      capture.length===2 && TypeError.captureStackTrace===capture &&
      prepare.name==="ErrorPrepareStackTrace" && prepare.length===2;
    Error.stackTraceLimit=1;
    Error.prepareStackTrace=()=>7;
    Error.captureStackTrace=()=>9;
    module.exports=correct && Error.captureStackTrace()===9 &&
      Error.prepareStackTrace()===7 && Error.stackTraceLimit===1;
  `;
  expect(native(source)).toBe(true);
  for(let i=0;i<2;i++)expect(analyze(source).completion).toMatchObject({value:true});
});

for(const input of ["","false","42","null","'abc'"])test("stack capture rejects primitive "+input,()=>{
  const source=`
    try { Error.captureStackTrace(${input}); }
    catch(error) { module.exports=error instanceof TypeError && error.message==="invalid_argument"; }
  `;
  expect(native(source)).toBe(true);
  expect(analyze(source).completion).toMatchObject({value:true});
});

test("an unsupported stack capture leaves the primitive rejection branch intact",()=>{
  const source=`
    const target=process.env.CAPTURE==="yes"?{}:null;
    try { Error.captureStackTrace(target); module.exports="captured"; }
    catch(error) { module.exports=error.name; }
  `;
  expect(native(source,{CAPTURE:"yes"})).toBe("captured");
  expect(native(source,{CAPTURE:"no"})).toBe("TypeError");
  const result=analyze(source,{env:{CAPTURE:{select:{condition:{ref:"flag"},then:"yes",else:"no"}}}},
    {flag:{symbolic:"boolean"}});
  expect(result.diagnostic).toMatch(/Error.captureStackTrace/);
  const done=result.completion;
  if(!done||!isForkedCompletion(done))throw Error("expected separate stack outcomes");
  expect(done.consequent[0]).toMatchObject({type:"ExecutionBoundary",kind:"unsupported"});
  expect(done.alternate[0]).toMatchObject({value:"TypeError"});
});

const captureZero='Error.stackTraceLimit=0;const target={};';
for (const [title, body] of [
  ["uses the current hook once and caches its returned object", `
    let count=0;
    Error.prepareStackTrace=function(){throw "too early";};
    const result=Error.captureStackTrace(target);
    const alias=target;
    Error.stackTraceLimit=10;
    Error.prepareStackTrace=function(object,frames){
      count++;
      return {ok:this===Error && object===target && Array.isArray(frames) && frames.length===0};
    };
    const hidden=target.hasOwnProperty("stack") && "stack" in target &&
      Object.keys(target).length===0 && !("stack" in {...target}) && count===0;
    const first=alias.stack;
    Error.prepareStackTrace=function(){throw "late";};
    module.exports=result===undefined && hidden && first.ok && target.stack===first && count===1;
  `],
  ["retries after a hook throws", `
    let count=0,caught=false;
    Error.captureStackTrace(target);
    Error.prepareStackTrace=function(){count++;if(count===1)throw "first";return 7;};
    try {target.stack;} catch(e){caught=e==="first";}
    module.exports=caught && target.stack===7 && target.stack===7 && count===2;
  `],
  ["caches undefined separately from a deferred read", `
    let count=0;
    Error.captureStackTrace(target);
    Error.prepareStackTrace=function(){count++;};
    module.exports=target.stack===undefined && target.stack===undefined && count===1;
  `],
  ["preserves non-enumerability when assigned and allows deletion", `
    Error.captureStackTrace(target);
    Error.prepareStackTrace=function(){throw "unexpected";};
    target.stack=undefined;
    const hidden=Object.keys(target).length===0 && target.stack===undefined;
    target.stack=9;
    module.exports=hidden && target.stack===9 && delete target.stack && !("stack" in target);
  `],
  ["keeps distinct captured targets and frame arrays", `
    const other={};
    Error.captureStackTrace(target);
    Error.captureStackTrace(other);
    Error.prepareStackTrace=function(object,frames){return frames;};
    const a=target.stack,b=other.stack;
    a.push(3);
    module.exports=a!==b && target.stack[0]===3 && other.stack.length===0;
  `]
])test("zero-frame capture "+title,()=>{
  const source=captureZero+body;
  expect(native(source)).toBe(true);
  const result=analyze(source);
  expect(result.diagnostic).toBeUndefined();
  expect(result.completion).toMatchObject({value:true});
});

const stackChoice={env:{SELECT:{select:{condition:{ref:"flag"},then:"yes",else:"no"}}}};
for(const operation of ["target.stack=9;", "target.stack;", "Error.captureStackTrace(target);"]) {
  test("zero-frame capture preserves conditional storage for "+operation,()=>{
    const source=captureZero+`
      let calls=0;
      const selected=process.env.SELECT==="yes";
      Error.prepareStackTrace=function(){calls++;return 4;};
      ${operation.startsWith("Error")?"":"Error.captureStackTrace(target);"}
      if(selected){${operation}}
      Error.prepareStackTrace=function(){calls++;return 5;};
      module.exports=""+target.stack+":"+calls;
    `;
    const result=analyze(source,stackChoice,{flag:{symbolic:"boolean"}});
    expect(result.diagnostic).toBeUndefined();
    const flag=(result.initial.value.global.hostSlots!["node.environment"] as any).values.get("flag");
    const outputs=new Set();
    for(const selected of [true,false]){
      const expected=native(source,{SELECT:selected?"yes":"no"});
      outputs.add(expected);
      expect(resolveBoolean(strictEquality(result.completion!,ESString(expected),[]),[])).toBeUndefined();
      const facts=assume([],flag,selected);
      expect(resolveBoolean(strictEquality(result.completion!,ESString(expected),facts),facts)).toBe(true);
    }
    expect(outputs.size).toBe(2);
  });
}

for (const [body, reason] of [
  ["Error.captureStackTrace(target);target.stack;", "Error.prepareStackTrace"],
  ["Error.prepareStackTrace=null;Error.captureStackTrace(target);target.stack;", "prepareStackTrace"],
  ["Error.captureStackTrace(target);Error.prepareStackTrace=()=>target.stack;target.stack;", "recursive"],
  ["Error.captureStackTrace(target);Error.prepareStackTrace=()=>{target.stack=2;};target.stack;", "formatting"],
  ["Error.captureStackTrace(target);Error.prepareStackTrace=()=>{delete target.stack;};target.stack;", "formatting"],
  ["target.stack=0;Error.captureStackTrace(target);", "Error.captureStackTrace"],
  ["function Child(){}Child.prototype=target;Error.captureStackTrace(new Child());", "Error.captureStackTrace"],
  ["function Child(){}Child.prototype=target;Error.captureStackTrace(target);new Child().stack;", "inherited"],
  ["function Child(){}Child.prototype=target;Error.captureStackTrace(target);new Child().stack=1;", "inherited"],
  ["Error.captureStackTrace(target);Object.defineProperty(target,'stack',{value:2});", "redefinition"],
  ["Error.stackTraceLimit=2;Error.captureStackTrace(target);", "Error.captureStackTrace"]
])test("zero-frame capture stops explicitly for "+body,()=>{
  const result=analyze(captureZero+body);
  expect(result.completion).toMatchObject({type:"ExecutionBoundary",kind:"unsupported"});
  expect(result.diagnostic).toContain(reason);
});

test("zero-frame capture retains the known sibling of an unsupported limit",()=>{
  const source=captureZero+`
    Error.stackTraceLimit=process.env.SELECT==="yes"?2:0;
    Error.prepareStackTrace=()=>42;
    Error.captureStackTrace(target);
    module.exports=target.stack;
  `;
  const result=analyze(source,stackChoice,{flag:{symbolic:"boolean"}});
  const done=result.completion;
  if(!done||!isForkedCompletion(done))throw Error("expected guarded unsupported limit");
  expect(done.consequent[0]).toMatchObject({type:"ExecutionBoundary",kind:"unsupported"});
  expect(done.alternate[0]).toMatchObject({value:42});
});

test("zero-frame capture crosses the CLI as a deferred slot and a cached identity",()=>{
  const source=captureZero+`
    Error.captureStackTrace(target);
    Error.prepareStackTrace=(object,frames)=>frames;
    module.exports=target.stack;
  `;
  writeFileSync(join(directory,"entry.cjs"),source);
  const cli=spawnSync(process.env.PROPHET_NODE_BINARY || process.execPath,
    [resolve("bin/prophet.js"),"--",join(directory,"entry.cjs")],
    {encoding:"utf8",timeout:30000,maxBuffer:32*1024*1024,env:{...process.env,NODE_OPTIONS:"",NODE_PATH:""}});
  expect(cli.stderr).toBe("");
  expect(cli.status).toBe(0);
  const {current,completion}=decodeGraph(JSON.parse(cli.stdout));
  const captured=effectPaths(current.value.effects)[0].events.find(e=>
    e.kind==="return" && e.call.operation==="Error.captureStackTrace")!;
  const target=captured.call.args[0];
  expect(captured.heap!.get(target)!.properties.stack).toEqual({type:"stack-accessor",frameCount:0});
  expect(current.value.heap.get(target).properties.stack.cached).toBe(completion);
  expect(completion).toMatchObject({type:"array",properties:{length:{value:0}}});
});

test("zero-frame capture retries only the throwing symbolic branch",()=>{
  const source=captureZero+`
    Error.captureStackTrace(target);
    let calls=0;
    const selected=process.env.SELECT==="yes";
    Error.prepareStackTrace=function(){calls++;if(selected)throw "boom";return "ok";};
    let first;
    try {first=target.stack;} catch(e){first=e;}
    Error.prepareStackTrace=function(){calls++;return "retry";};
    module.exports=first+":"+target.stack+":"+calls;
  `;
  const result=analyze(source,stackChoice,{flag:{symbolic:"boolean"}});
  expect(result.diagnostic).toBeUndefined();
  const flag=(result.initial.value.global.hostSlots!["node.environment"] as any).values.get("flag");
  for(const selected of [true,false]){
    const expected=native(source,{SELECT:selected?"yes":"no"});
    expect(expected).toBe(selected?"boom:retry:2":"ok:ok:1");
    const facts=assume([],flag,selected);
    expect(resolveBoolean(strictEquality(result.completion!,ESString(expected),facts),facts)).toBe(true);
  }
});

for(const [name,body] of [
  ["uses the live global formatter and receiver", `
    Error.prepareStackTrace=()=>1;
    Error.captureStackTrace(target);
    const replacement={prepareStackTrace:function(object,frames){
      return this===replacement && object===target && frames.length===0 ? 9 : -1;
    }};
    Error=replacement;
    const first=target.stack;
    globalThis.Error={prepareStackTrace:()=>7};
    module.exports=first===9 && target.stack===9;
  `],
  ["retains the intrinsic capture limit after global replacement", `
    const capture=Error.captureStackTrace;
    globalThis.Error={stackTraceLimit:4,prepareStackTrace:(_,frames)=>frames.length};
    capture(target);
    module.exports=target.stack===0;
  `],
  ["ignores a lexical shadow of the global Error", `
    Error.prepareStackTrace=()=>1;
    Error.captureStackTrace(target);
    function read(Error){return target.stack;}
    module.exports=read({prepareStackTrace:()=>9})===1;
  `],
  ["rechecks the global formatter after a throw", `
    Error.captureStackTrace(target);
    Error.prepareStackTrace=function(){
      globalThis.Error={prepareStackTrace:()=>9};
      throw "retry";
    };
    let caught=false;
    try{target.stack;}catch(e){caught=e==="retry";}
    module.exports=caught && target.stack===9;
  `]
]) test("zero-frame capture "+name,()=>{
  const source=captureZero+body;
  expect(native(source)).toBe(true);
  const result=analyze(source);
  expect(result.diagnostic).toBeUndefined();
  expect(result.completion).toMatchObject({value:true});
});

for(const mutation of ["target.stack=0","target.x=1","Object.prototype.stack=0","globalThis.Error=null","globalThis.Error={}"]) {
  test("zero-frame capture keeps the supported sibling of "+mutation,()=>{
    const source=captureZero+`
      Error.prepareStackTrace=()=>7;
      const capture=Error.captureStackTrace;
      if(process.env.SELECT==="yes"){${mutation};}
      capture(target);
      module.exports=target.stack===7;
    `;
    expect(native(source,{SELECT:"no"})).toBe(true);
    const result=analyze(source,stackChoice,{flag:{symbolic:"boolean"}});
    const done=result.completion;
    if(!done||!isForkedCompletion(done))throw Error("expected guarded unsupported replacement");
    expect(done.consequent[0]).toMatchObject({type:"ExecutionBoundary",kind:"unsupported"});
    expect(done.alternate[0]).toMatchObject({value:true});
  });
}

test("zero-frame capture selects the formatter on the current global object",()=>{
  const source=captureZero+`
    Error.prepareStackTrace=()=>1;
    Error.captureStackTrace(target);
    if(process.env.SELECT==="yes")globalThis.Error={prepareStackTrace:()=>9};
    module.exports=""+target.stack;
  `;
  const result=analyze(source,stackChoice,{flag:{symbolic:"boolean"}});
  expect(result.diagnostic).toBeUndefined();
  const flag=(result.initial.value.global.hostSlots!["node.environment"] as any).values.get("flag");
  for(const selected of [true,false]){
    const expected=native(source,{SELECT:selected?"yes":"no"});
    expect(expected).toBe(selected?"9":"1");
    expect(resolveBoolean(strictEquality(result.completion!,ESString(expected),[]),[])).toBeUndefined();
    const facts=assume([],flag,selected);
    expect(resolveBoolean(strictEquality(result.completion!,ESString(expected),facts),facts)).toBe(true);
  }
});

test("zero-frame capture isolates recursive formatting from a successful hook",()=>{
  const source=captureZero+`
    const other={};
    Error.captureStackTrace(target);
    Error.captureStackTrace(other);
    Error.prepareStackTrace=function(){
      if (process.env.SELECT==="yes") return other.stack;
      return 7;
    };
    module.exports=target.stack;
  `;
  const result=analyze(source,stackChoice,{flag:{symbolic:"boolean"}});
  const done=result.completion;
  if(!done||!isForkedCompletion(done))throw Error("expected guarded recursive formatting");
  expect(done.consequent[0]).toMatchObject({type:"ExecutionBoundary",kind:"unsupported",
    message:expect.stringMatching(/recursive/)});
  expect(done.consequent[1].value.formattingStack).toBeDefined();
  expect(done.alternate[0]).toMatchObject({value:7});
  expect(done.alternate[1].value.formattingStack).toBeUndefined();
});

for(const fullRouter of [false,true])test(fullRouter ?
  "one parsed HTTP arrival selects a handler through Express Router" :
  "one parsed HTTP arrival dispatches through Express Route with HEAD fallback or POST miss",()=>{
  if(fullRouter)installExpressRouter();else installExpressRoute();
  const source=(request:string)=>fullRouter?`
    const http=require("http");
    const Router=require("express/lib/router");
    const router=Router();
    router.get("/items",function items(req,res){
      res.end(req.route.path==="/items"?process.env.PUBLIC_LABEL:"wrong route");
    });
    router.post("/items",function submit(req,res){res.end("posted");});
    const server=http.createServer(function serve(req,res){
      router(${request},res,function done(error){res.end(error?"error":"miss");});
    });
  `:`
    const http=require("http");
    const Route=require("express/lib/router/route");
    const route=new Route("/items");
    route.get(function items(req,res,next){
      res.end(req.route===route?process.env.PUBLIC_LABEL:"wrong route");
    });
    const server=http.createServer(function serve(req,res){
      route.dispatch(${request},res,function done(error){
        res.end(error?"error":"miss");
      });
    });
  `;
  const env={PUBLIC_LABEL:"items"};
  const fixture=join(directory,"env.json"), entry=join(directory,"entry.cjs");
  writeFileSync(fixture,JSON.stringify({version:1,process:{envComplete:true,env,stdout:"pipe",stderr:"pipe"},
    http:{requests:{url:"/items",method:{select:{condition:{symbolic:"boolean"},then:"HEAD",else:"POST"}}}}}));
  function run(request:string) {
    writeFileSync(entry,source(request)+"server.listen(8080);");
    return runFile({script:"entry.cjs",args:[],runtime:"node@24.21.0",maxSteps:100000,maxEvents:1,environment:fixture},directory);
  }
  const projected="{method:req.method,url:req.url}";
  const methods=["HEAD","POST"];
  const expected=new Map<string,string[]>();
  for(const method of methods) {
    // Native emit has no bind or transport. Compare calls to end, not bytes
    // received by a client (in particular, HEAD suppresses the body).
    const emit=`
      const request=new http.IncomingMessage();
      request.method="${method}";
      request.url="/items";
      const log=[];
      process.env=new Proxy(process.env,{get(target,key){
        if(key==="PUBLIC_LABEL")log.push("read");
        return target[key];
      }});
      server.emit("request",request,{end(body){log.push(body);}});
      module.exports=log;
    `;
    const observed=native(source(projected)+emit,env);
    expect(observed).toEqual(method==="HEAD"?["read","items"]:[fullRouter?"posted":"miss"]);
    expect(native(source("req")+emit,env)).toEqual(observed);
    expected.set(method,observed);
  }
  const result=run("req");
  expect(result.diagnostic).toBeUndefined();
  expect(result.status).toBe("evaluated");
  for(const current of [result.current,cliHistory(fixture,1)]) {
    const histories=new Set<string>();
    for(const path of effectPaths(current.value.effects)) {
      const calls=path.events.filter(e=>e.kind==="call").map(e=>e.call);
      const listening=calls.some(c=>c.operation==="http.server.listening");
      expect(listening).toBe(!calls.some(c=>c.operation==="http.server.error"));
      const events=calls.filter(c=>c.operation==="http.server.request"||c.operation==="http.response.end"||
        c.operation==="process.env.get"&&(c.args[0] as TESString).value==="PUBLIC_LABEL");
      if(!events.length) {
        histories.add(listening?"waiting":"bind error");
        continue;
      }
      expect(listening).toBe(true);
      expect(events[0].operation).toBe("http.server.request");
      expect(calls.findIndex(c=>c.operation==="http.server.listening")).toBeLessThan(calls.indexOf(events[0]));
      const method=getProperties(events[0].args[1] as WithProperties,current).method;
      const choices=methods.filter(m=>resolveBoolean(strictEquality(method,ESString(m),path.knowledge),path.knowledge)===true);
      expect(choices).toHaveLength(1);
      const observed=expected.get(choices[0])!;
      expect(events.slice(1).map(c=>c.operation)).toEqual(observed.map(s=>s==="read"?"process.env.get":"http.response.end"));
      for(const call of events.slice(1))expect(call.origin.sourceFile).toBe(entry);
      const end=events[events.length-1];
      expect(end.receiver).toBe(events[0].args[2]);
      expect(resolveBoolean(strictEquality(end.args[0],ESString(observed[observed.length-1]),path.knowledge),path.knowledge)).toBe(true);
      histories.add(choices[0]);
    }
    expect(histories).toEqual(new Set(["waiting","bind error",...methods]));
  }
},40000);

const captureOne = "Error.stackTraceLimit=1;const t={};Error.captureStackTrace(t);Error.prepareStackTrace=(_,s)=>s;";

test("bounded stack capture snapshots native source positions before returning to a different caller", () => {
  const source = `Error.stackTraceLimit=3;
    function getStack(object) { Error.captureStackTrace(object); }
    function outer(object) { getStack(object); }
    function factory() { return outer; }
    const t={}; factory()(t);
    Error.stackTraceLimit=1;
    let count=0;
    Error.prepareStackTrace=function(o,s) { count++; return s; };
    function later() { return t.stack; }
    const s=later();
    function describe(site) {
      return site.getFileName()+":"+site.getLineNumber()+":"+site.getColumnNumber()+":"+site.isEval();
    }
    module.exports=s.length+":"+describe(s[0])+":"+describe(s[1])+":"+describe(s[2])+":"+
      (s[2].getFunctionName()===null && s===t.stack && count===1);
  `;
  const file=join(directory,"entry.cjs");
  const expected=native(source);
  expect(expected).toBe("3:"+file+":2:39:false:"+file+":3:30:false:"+file+":5:26:false:true");
  const result=analyze(source);
  expect(result.diagnostic).toBeUndefined();
  expect(result.completion).toMatchObject({value:expected});
});

test("escaped CommonJS calls return file-specific sites with shared methods", () => {
  writeFileSync(join(directory,"child.cjs"),"module.exports=function take(t){ Error.captureStackTrace(t); };");
  const source=`const take=require('./child.cjs');
    const t={}; Error.stackTraceLimit=2; take(t);
    Error.prepareStackTrace=(_,s)=>s;
    const a=t.stack[0],b=t.stack[1],file=a.getFileName;
    module.exports=a!==b && file===b.getFileName && file.call(b)===__filename &&
      a.getFileName()===__dirname+"/child.cjs" && a.getLineNumber()===1 && b.getLineNumber()===2 &&
      a.getLineNumber.call(b)===2 && b.getFunctionName()===null &&
      ("getFileName" in a) && !a.hasOwnProperty("getFileName") && Object.keys(a).length===0 &&
      file.name==="getFileName" && file.length===0;
  `;
  expect(native(source)).toBe(true);
  const result=analyze(source);
  expect(result.diagnostic).toBeUndefined();
  expect(result.completion).toMatchObject({value:true});
});

test("a throwing formatter retries with fresh sites using the original snapshot", () => {
  const source=captureOne+`
    let failed;
    Error.prepareStackTrace=(_,s)=>{ failed=s; throw 1; };
    try { t.stack; } catch (e) {}
    const other={}; Error.captureStackTrace(other);
    Error.prepareStackTrace=(_,s)=>s;
    const a=t.stack,b=other.stack;
    module.exports=a!==failed && a[0]!==failed[0] && a[0]!==b[0] &&
      a[0].getLineNumber===b[0].getLineNumber && a[0].getLineNumber===failed[0].getLineNumber &&
      a[0].getLineNumber()===1 && b[0].getLineNumber()===5 && t.stack===a;
  `;
  expect(native(source)).toBe(true);
  const result=analyze(source);
  expect(result.diagnostic).toBeUndefined();
  expect(result.completion).toMatchObject({value:true});
});

test("positive conditional stack limits keep their own capture-time site lists", () => {
  const source=`const t={};
    Error.stackTraceLimit=process.env.SELECT==="yes"?1:2;
    function f(){ Error.captureStackTrace(t); }
    f();
    Error.prepareStackTrace=(_,s)=>s;
    module.exports=""+t.stack.length+":"+t.stack[t.stack.length-1].getLineNumber();`;
  const result=analyze(source,stackChoice,{flag:{symbolic:"boolean"}});
  expect(result.diagnostic).toBeUndefined();
  const flag=(result.initial.value.global.hostSlots!["node.environment"] as any).values.get("flag");
  for(const selected of [true,false]){
    const expected=native(source,{SELECT:selected?"yes":"no"});
    expect(expected).toBe(selected?"1:3":"2:4");
    const facts=assume([],flag,selected);
    expect(resolveBoolean(strictEquality(result.completion!,ESString(expected),facts),facts)).toBe(true);
  }
});

test("an unknown loader tail stops only the requesting sibling", () => {
  const source=`const t={}; Error.stackTraceLimit=process.env.SELECT==="yes"?2:1;
    Error.captureStackTrace(t);
    Error.prepareStackTrace=(_,s)=>s[0].getLineNumber();
    module.exports=t.stack;`;
  const result=analyze(source,stackChoice,{flag:{symbolic:"boolean"}});
  const done=result.completion;
  if(!done||!isForkedCompletion(done)) throw Error("expected conditional limit");
  expect(done.consequent[0]).toMatchObject({type:"ExecutionBoundary",kind:"unsupported"});
  expect(done.alternate[0]).toMatchObject({value:native(source,{SELECT:"no"})});
});

for(const body of [
  "const fn=s.getFileName;fn();",
  "s.getFileName.call({});",
  "s.getFileName=3;",
  "s.getFileName.extra;",
  "s.getFileName.name='forged';",
  "s.getThis();",
  "s.isNative();"
]) test("CallSite metadata and receiver boundary for "+body, () => {
  const result=analyze(captureOne+"const s=t.stack[0];"+body);
  expect(result.completion).toMatchObject({type:"ExecutionBoundary",kind:"unsupported"});
});

for(const body of [
  "function f(){Error.captureStackTrace(t);} f(); t.stack[0].getFunctionName();",
  "Error.stackTraceLimit=2;function f(){Error.captureStackTrace(t);} f.call(null);",
  "Error.captureStackTrace(t,Error.captureStackTrace);",
  "Error['captureStackTrace'](t);",
  "Error.captureStackTrace.call(Error,t);",
  "Error.stackTraceLimit=33;Error.captureStackTrace(t);",
  "Error.stackTraceLimit=0.5;Error.captureStackTrace(t);",
  "Error.stackTraceLimit=-1;Error.captureStackTrace(t);"
])test("bounded stack leaves uncertain frame information unsupported for "+body,()=>{
  const result=analyze("Error.stackTraceLimit=1;const t={};Error.prepareStackTrace=(_,s)=>s;"+body);
  expect(result.completion).toMatchObject({type:"ExecutionBoundary",kind:"unsupported"});
});

test("bounded stack accepts a full 32-site prefix, including a recursive caller",()=>{
  const source=`Error.stackTraceLimit=32;
    Error.prepareStackTrace=(_,s)=>s;
    const t={};
    function visit(n){
      if(n) return visit(n-1);
      Error.captureStackTrace(t);
    }
    visit(30);
    const s=t.stack;
    module.exports=s.length===32 && s[0].getLineNumber()===6 &&
      s[1].getLineNumber()===5 && s[30].getLineNumber()===5 &&
      s[31].getLineNumber()===8 && s[31].getFunctionName()===null;
  `;
  expect(native(source)).toBe(true);
  const result=analyze(source);
  expect(result.diagnostic).toBeUndefined();
  expect(result.completion).toMatchObject({value:true});
});

test("bounded stack graph keeps original frame coordinates through lazy formatting and assignment",()=>{
  const source=captureOne+`
    const frames=t.stack;
    t.stack=17;
    module.exports=frames[0];`;
  writeFileSync(join(directory,"entry.cjs"),source);
  const cli=spawnSync(process.env.PROPHET_NODE_BINARY || process.execPath,
    [resolve("bin/prophet.js"),"--",join(directory,"entry.cjs")],
    {encoding:"utf8",timeout:30000,maxBuffer:32*1024*1024,env:{...process.env,NODE_OPTIONS:"",NODE_PATH:""}});
  expect(cli.stderr).toBe("");
  expect(cli.status).toBe(0);
  const {current,completion}=decodeGraph(JSON.parse(cli.stdout));
  const captured=effectPaths(current.value.effects)[0].events.find(e=>
    e.kind==="return" && e.call.operation==="Error.captureStackTrace")!;
  const target=captured.call.args[0];
  const deferred=captured.heap!.get(target)!.properties.stack as any;
  expect(deferred).toEqual({type:"stack-accessor",frameCount:1,sites:[{
    file:join(directory,"entry.cjs"),line:1,column:captureOne.indexOf("captureStackTrace")+1,wrapper:true
  }]});
  expect(completion.hostSlots["node.callSite"]).toBe(deferred.sites[0]);
  const assigned=current.value.heap.get(target).properties.stack;
  expect(assigned.sites).toBe(deferred.sites);
  expect(assigned.cached).toMatchObject({value:17});
});

test("bounded stack preserves a supported method receiver beside an unknown one",()=>{
  const source=captureOne+`
    const site=t.stack[0];
    const receiver=process.env.SELECT==="yes"?{}:site;
    module.exports=site.getLineNumber.call(receiver);`;
  const result=analyze(source,stackChoice,{flag:{symbolic:"boolean"}});
  const done=result.completion;
  if(!done||!isForkedCompletion(done)) throw Error("expected split receiver");
  expect(done.consequent[0]).toMatchObject({type:"ExecutionBoundary",kind:"unsupported"});
  expect(done.alternate[0]).toMatchObject({value:native(source,{SELECT:"no"})});
});

test("bounded stack methods stay read-only through a derived receiver",()=>{
  const source='"use strict";'+captureOne+`
    const site=t.stack[0];
    function Child(){}
    Child.prototype=site;
    const child=new Child();
    try { child.getFileName=3; } catch(e) {
      module.exports=e instanceof TypeError && child.getFileName===site.getFileName;
    }`;
  expect(native(source)).toBe(true);
  const result=analyze(source);
  expect(result.diagnostic).toBeUndefined();
  expect(result.completion).toMatchObject({value:true});
});

const nestedTrace = `
  function capture() {
    const t={};
    Error.captureStackTrace(t);
    return t;
  }
  function factory(){return capture();}
  module.exports=factory();
`;

test("a fresh nested CommonJS capture keeps seven opaque loader frames through delayed formatting",()=>{
  writeFileSync(join(directory,"nested.cjs"),nestedTrace);
  const source=`
    const target=require("./nested.cjs");
    Error.prepareStackTrace=(_,sites)=>sites;
    const frames=target.stack;
    const tail=frames.slice(3);
    module.exports=frames.length===10 && frames[2].getFileName()===__dirname+"/nested.cjs" &&
      frames[2].getFunctionName()===null && tail.length===7 &&
      tail[0]!==tail[1] && tail[6]===frames[9] && tail[0].getFileName===frames[0].getFileName &&
      target.stack===frames;
  `;
  expect(native(source)).toBe(true);
  const result=analyze(source);
  expect(result.diagnostic).toBeUndefined();
  expect(result.completion).toMatchObject({value:true});
});

test("an opaque loader site has identity but no invented source location",()=>{
  writeFileSync(join(directory,"nested.cjs"),nestedTrace);
  const source=`
    const target=require("./nested.cjs");
    Error.prepareStackTrace=(_,sites)=>sites;
    const frames=target.stack;
    module.exports=process.env.SELECT==="yes"?frames[3].getFileName():frames[2].getLineNumber();
  `;
  const result=analyze(source,stackChoice,{flag:{symbolic:"boolean"}});
  const done=result.completion;
  if(!done||!isForkedCompletion(done))throw Error("expected opaque frame branch");
  expect(done.consequent[0]).toMatchObject({type:"ExecutionBoundary",kind:"unsupported",message:expect.stringContaining("opaque")});
  expect(done.alternate[0]).toMatchObject({value:native(source,{SELECT:"no"})});
});

test("a required module cannot claim an eighth loader frame",()=>{
  writeFileSync(join(directory,"nested.cjs"),nestedTrace);
  const result=analyze('Error.stackTraceLimit=11;module.exports=require("./nested.cjs");');
  expect(result.diagnostic).toMatch(/exceeds known synchronous/);
});

test("a function exported from a nested module cannot borrow its old loader frames",()=>{
  writeFileSync(join(directory,"nested.cjs"),'module.exports=function f(){const t={}; Error.captureStackTrace(t);return t;};');
  expect(analyze('const f=require("./nested.cjs");module.exports=f();').diagnostic).toMatch(/exceeds known synchronous/);
});

test("only GET then POST reads a label through the same Express Router",()=>{
  installExpressRouter();
  const source=`
    const Router=require("express/lib/router");
    const router=Router();
    let ready=false;
    router.get("/ticket",function open(req,res){
      ready=true;
      res.end("open");
    });
    router.post("/ticket",function submit(req,res){
      if(!ready)return res.end("closed");
      ready=false;
      res.end(process.env.TICKET_LABEL);
    });
    const server=require("http").createServer(function serve(req,res){
      router(req,res,function done(){res.end("miss");});
    });
  `;
  const env={TICKET_LABEL:"issued"};
  const fixture=join(directory,"env.json"), entry=join(directory,"entry.cjs");
  const methods=["GET","POST"];
  const expected=new Set(["bind error","waiting"]);
  for(const first of methods)for(const second of methods){
    const trace=native(source+`
      const log=[];
      process.env=new Proxy(process.env,{get(target,key){
        if(key==="TICKET_LABEL")log.push("read");
        return target[key];
      }});
      function emit(method){
        log.push(method);
        const req=new (require("http").IncomingMessage)();
        req.url="/ticket";req.method=method;
        server.emit("request",req,{end(body){log.push(body);}});
      }
      emit("${first}");emit("${second}");
      module.exports=log;
    `,env);
    expect(trace).toEqual([first,first==="GET"?"open":"closed",second,
      ...(second==="GET"?["open"]:first==="GET"?["read","issued"]:["closed"])]);
    expected.add(trace.slice(0,2).join(","));
    expected.add(trace.join(","));
  }
  expect(expected.size).toBe(8);
  writeFileSync(fixture,JSON.stringify({version:1,process:{envComplete:true,env,stdout:"pipe",stderr:"pipe"},
    http:{requests:{url:"/ticket",method:{select:{condition:{symbolic:"boolean"},then:"GET",else:"POST"}}}}}));
  writeFileSync(entry,source+"server.listen(8080);");
  const current=cliHistory(fixture,2);
  const actual=new Set<string>();
  for(const path of effectPaths(current.value.effects)){
    const trace:string[]=[];
    const requests=new Set();
    let waiting=false,failed=false,response:unknown;
    for(const event of path.events){
      if(event.kind!=="call")continue;
      const call=event.call;
      if(call.operation==="http.server.listening")waiting=true;
      if(call.operation==="http.server.error")failed=true;
      if(call.operation==="http.server.request"){
        expect(waiting).toBe(true);
        expect(response).toBeUndefined();
        expect(requests.has(call.args[1])).toBe(false);
        requests.add(call.args[1]);
        response=call.args[2];
        const input=getProperties(call.args[1] as WithProperties,current).method;
        const selected=methods.filter(m=>resolveBoolean(strictEquality(input,ESString(m),path.knowledge),path.knowledge)===true);
        expect(selected).toHaveLength(1);
        trace.push(selected[0]);
      }
      if(call.operation==="process.env.get" && (call.args[0] as TESString).value==="TICKET_LABEL"){
        expect(call.origin.sourceFile).toBe(entry);
        trace.push("read");
      }
      if(call.operation==="http.response.end"){
        expect(call.receiver).toBe(response);
        response=undefined;
        const body=["open","closed","issued"].filter(v=>
          resolveBoolean(strictEquality(call.args[0],ESString(v),path.knowledge),path.knowledge)===true);
        expect(body).toHaveLength(1);
        trace.push(body[0]);
      }
    }
    expect(response).toBeUndefined();
    expect(waiting).toBe(!failed);
    actual.add(trace.length?trace.join(","):failed?"bind error":"waiting");
  }
  expect(actual).toEqual(expected);
},40000);

test("util.inspect.custom preserves the Node symbol identity and shared Symbol prototype",()=>{
  const source=`
    const key=require("util").inspect.custom;
    module.exports=typeof key==="symbol" && key===require("node:util").inspect.custom &&
      key!==Symbol.iterator && key!==Symbol.toStringTag &&
      key.toString===Symbol.prototype.toString && key.toString()==="Symbol(nodejs.util.inspect.custom)";
  `;
  expect(native(source)).toBe(true);
  expect(native('module.exports=require("util").inspect.custom===Symbol.for("nodejs.util.inspect.custom")')).toBe(true);
  expect(analyze(source).completion).toMatchObject({value:true});
});

for(const extra of ["inspect.custom=1","inspect.custom.description",
  "inspect.custom.toString=1","({})[inspect.custom]","inspect({})"]){
  test("custom inspection stays bounded for "+extra,()=>{
    const result=analyze('const inspect=require("util").inspect;'+extra);
    expect(result.status).toBe("analysis-stop");
  });
}
