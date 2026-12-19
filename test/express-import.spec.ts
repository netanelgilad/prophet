import { execFileSync, spawnSync } from "child_process";
import { createHash } from "crypto";
import { mkdtempSync, readdirSync, readFileSync, realpathSync, writeFileSync } from "fs";
import { copySync, removeSync } from "fs-extra";
import { tmpdir } from "os";
import { join, relative, resolve } from "path";
import { effectPaths, isExecutionBoundary, isForkedCompletion } from "../src";
import { Any } from "../src/types";
import { TExecutionContext } from "../src/execution-context/ExecutionContext";
import { runFile } from "../src/cli/runtime";
import { resolveBoolean } from "../src/symbolic";
import { decodeGraph } from "./decode-cli-graph";
import { assertPinnedNode } from "./commonjs/oracle";

// Express 4.22.1's complete installed dependency tree, including nested
// versions. Pin relative names and exact bytes before either runtime starts.
let directory: string;
const files = new Map<string,string>();
const parsers = ["json", "raw", "text", "urlencoded"];
const entry = "entry.cjs";

beforeAll(()=>{
  assertPinnedNode();
  directory=realpathSync(mkdtempSync(join(tmpdir(),"prophet-express-")));
  const roots=`
    accepts array-flatten async-function async-generator-function body-parser bytes
    call-bind-apply-helpers call-bound content-disposition content-type cookie cookie-signature
    debug depd destroy dunder-proto ee-first encodeurl es-define-property es-errors es-object-atoms
    escape-html etag express finalhandler forwarded fresh function-bind generator-function
    get-intrinsic get-proto gopd has-symbols hasown http-errors iconv-lite ipaddr.js math-intrinsics
    media-typer merge-descriptors methods mime mime-db negotiator object-inspect on-finished parseurl
    path-to-regexp proxy-addr qs range-parser raw-body safer-buffer send serve-static setprototypeof
    side-channel side-channel-list side-channel-map side-channel-weakmap statuses toidentifier type-is
    unpipe utils-merge vary
  `.trim().split(/\s+/);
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
  expect(files.size).toBe(689);
  expect(tree.digest("hex")).toBe("f6884d6c5c8aa0023a886daf9a58ca265bf907968e888af83931229926b9512a");
});

afterAll(()=>{if(directory)removeSync(directory);});

// Native Node requires the same CommonJS file the VM starts as main. Both
// use a fresh cache, pipe output and a closed environment. No app is created.
function native(env:Record<string,string>={}) {
  return JSON.parse(execFileSync(process.env.PROPHET_NODE_BINARY || process.execPath,
    ["--no-global-search-paths","-e",`
      const value=require("./entry.cjs");
      const cached=require.cache[require.resolve("body-parser")];
      if(!cached)process.stdout.write(JSON.stringify({value,cached:false}));
      else {
        const body=cached.exports;
        const names=Object.keys(body);
        const descriptors=names.every(name=>{
          const d=Object.getOwnPropertyDescriptor(body,name);
          return d.configurable && d.enumerable && typeof d.get==="function" && !d.set;
        });
        const loaded=names.filter(name=>require.cache[require.resolve("body-parser/lib/types/"+name)]);
        const same=value===body ? "body" : loaded.length===1 ? value===body[loaded[0]]
          : loaded.length===names.length && names.every(name=>value[name]===body[name]);
        process.stdout.write(JSON.stringify({type:typeof value,arity:value.length,
          bodyType:typeof body,names,descriptors,loaded,same}));
      }
    `],{env,cwd:directory,encoding:"utf8",timeout:10000}));
}

function analyze(env:object={}) {
  const environment=join(directory,"env.json");
  writeFileSync(environment,JSON.stringify({version:1,values:{},
    process:{env,envComplete:true,stdout:"pipe",stderr:"pipe"}}));
  return runFile({script:entry,args:[],runtime:"node@24.21.0",maxSteps:100000,maxEvents:0,environment},directory);
}

const bodySources=["node_modules/body-parser/package.json","node_modules/body-parser/index.js",
  "node_modules/depd/package.json","node_modules/depd/index.js"];
const startup=["process.cwd","Error.captureStackTrace","process.env.get","process.env.get","Error.captureStackTrace"];
const powBoundary="Unmodeled host property 'pow': Math API";

function checkSources(sources:Map<string,{sha256:string}>,expected:string[]) {
  expect(Array.from(sources.keys()).map(file=>relative(directory,file))).toEqual([entry,...expected]);
  for(const path of expected)expect(sources.get(join(directory,path))!.sha256).toBe(files.get(path));
}

function callsIn(ctx:TExecutionContext) {
  const paths=effectPaths(ctx.value.effects,ctx.value.knowledge);
  expect(paths).toHaveLength(1);
  return paths[0].events.filter(e=>e.kind==="call").map(e=>e.call);
}

function checkBody(value:Any|undefined,ctx:TExecutionContext) {
  expect(value).toMatchObject({type:"function"});
  const stored=ctx.value.heap!.get(value!)!;
  expect(stored.properties.length).toMatchObject({value:1});
  expect(Array.from(stored.attributes!.keys())).toEqual(parsers);
  const getters=parsers.map(name=>{
    expect(stored.attributes!.get(name)).toMatchObject({enumerable:{value:true},configurable:{value:true}});
    const slot=stored.properties[name] as {type:string;get:Any};
    expect(slot).toMatchObject({type:"function-getter",get:{type:"function"}});
    return slot.get;
  });
  expect(new Set(getters).size).toBe(4);
}

function checkLazyStop(value:Any|undefined,parser:string) {
  if(!isExecutionBoundary(value))throw Error("Expected a stop inside the selected parser");
  expect(value.kind).toBe("unsupported");
  expect(value.message).toBe(powBoundary);
  // CommonJS wrapping adds one line to the original bytes/index.js:33.
  expect(value.frames[0]).toMatchObject({sourceFile:join(directory,"node_modules/bytes/index.js"),
    node:{type:"CallExpression",loc:{start:{line:34}},arguments:[{value:1024},{value:4}]}});
  const frames=value.frames.map(f=>f.sourceFile);
  for(const path of ["node_modules/body-parser/lib/types/"+parser+".js","node_modules/body-parser/index.js",entry]) {
    expect(frames).toContain(join(directory,path));
  }
}

function transport(diagnostic?:string) {
  const cli=spawnSync(process.env.PROPHET_NODE_BINARY || process.execPath,
    [resolve("bin/prophet.js"),"--environment","env.json","--max-steps","100000","--max-events","0","--",entry],
    {cwd:directory,encoding:"utf8",timeout:30000,maxBuffer:32*1024*1024,env:{...process.env,NODE_OPTIONS:"",NODE_PATH:""}});
  expect(cli.error).toBeUndefined();
  expect(cli.status).toBe(diagnostic?2:0);
  expect(cli.stderr).toBe(diagnostic?"prophet: "+diagnostic+"\n":"");
  const graph=JSON.parse(cli.stdout);
  expect(Object.keys(graph).sort()).toEqual(["nodes","roots"]);
  return decodeGraph(graph);
}

test("body-parser exports four lazy getters without loading a parser",()=>{
  writeFileSync(join(directory,entry),'module.exports=require("body-parser");');
  expect(native()).toEqual({type:"function",arity:1,bodyType:"function",names:parsers,
    descriptors:true,loaded:[],same:"body"});
  const result=analyze();
  expect(result.status).toBe("evaluated");
  expect(result.diagnostic).toBeUndefined();
  const cli=transport();
  for(const {completion,current} of [result,cli]) {
    checkBody(completion,current);
    const calls=callsIn(current);
    expect(calls.map(c=>c.operation)).toEqual(startup);
    for(const call of calls.slice(1))expect(call.origin.sourceFile).toBe(join(directory,"node_modules/depd/index.js"));
    expect(calls[2].args[0]).toMatchObject({value:"NO_DEPRECATION"});
    expect(calls[3].args[0]).toMatchObject({value:"TRACE_DEPRECATION"});
  }
  checkSources(result.input.sources,bodySources);
  checkSources(cli.program.sources,bodySources);
},30000);

for(const parser of parsers)test("reading body-parser."+parser+" loads only its selected parser before bytes",()=>{
  writeFileSync(join(directory,entry),'module.exports=require("body-parser").'+parser+';');
  expect(native()).toMatchObject({type:"function",loaded:[parser],descriptors:true,same:true});
  const result=analyze();
  expect(result.status).toBe("analysis-stop");
  checkLazyStop(result.completion,parser);
  checkSources(result.input.sources,[...bodySources,"node_modules/body-parser/lib/types/"+parser+".js",
    "node_modules/bytes/package.json","node_modules/bytes/index.js"]);
  expect(callsIn(result.current).map(c=>c.operation)).toEqual(startup);
});

test("conditional lazy access preserves the callable sibling in the CLI graph",()=>{
  writeFileSync(join(directory,entry),`
    const body=require("body-parser");
    module.exports=process.env.LOAD==="yes"?body.json:body;
  `);
  expect(native({LOAD:"no"})).toMatchObject({same:"body",loaded:[]});
  expect(native({LOAD:"yes"})).toMatchObject({same:true,loaded:["json"]});
  const result=analyze({LOAD:{select:{condition:{symbolic:"boolean"},then:"yes",else:"no"}}});
  expect(result.status).toBe("analysis-stop");
  for(const {completion} of [result,transport(powBoundary)]) {
    if(!isForkedCompletion(completion))throw Error("Expected both a parser stop and the skipped sibling");
    expect(completion.state).toBe("partial");
    expect(resolveBoolean(completion.condition,completion.base.value.knowledge)).toBeUndefined();
    for(const branch of [completion.consequent,completion.alternate]) {
      const [done,ctx]=branch;
      const active=resolveBoolean(completion.condition,ctx.value.knowledge);
      expect(active).toBe(branch===completion.consequent);
      const calls=callsIn(ctx);
      expect(calls.map(c=>c.operation)).toEqual([...startup,"process.env.get"]);
      expect(calls[startup.length].args[0]).toMatchObject({value:"LOAD"});
      if(active)checkLazyStop(done,"json");
      else checkBody(done,ctx);
    }
  }
},30000);

test("Express passes body-parser and reaches the on-finished async_hooks import",()=>{
  writeFileSync(join(directory,entry),'module.exports=require("express");');
  expect(native()).toEqual({type:"function",arity:0,bodyType:"function",names:parsers,
    descriptors:true,loaded:parsers,same:true});
  const result=analyze();
  expect(result.status).toBe("analysis-stop");
  expect(result.diagnostic).toBe("CommonJS builtin loading is not yet supported: no model registered for 'async_hooks'");
  const cli=transport(result.diagnostic);
  for(const done of [result.completion,cli.completion]){
    expect(done).toMatchObject({type:"ExecutionBoundary",kind:"unsupported",message:result.diagnostic});
  }
  const reached=["express/package.json","express/index.js","express/lib/express.js",
    "body-parser/package.json","body-parser/index.js","depd/package.json","depd/index.js",
    "merge-descriptors/package.json","merge-descriptors/index.js","express/lib/application.js",
    "finalhandler/package.json","finalhandler/index.js","debug/package.json","debug/src/index.js",
    "debug/src/node.js","debug/src/debug.js","debug/node_modules/ms/package.json","debug/node_modules/ms/index.js",
    "encodeurl/package.json","encodeurl/index.js","escape-html/package.json","escape-html/index.js",
    "on-finished/package.json","on-finished/index.js"].map(file=>"node_modules/"+file);
  checkSources(result.input.sources,reached);
  checkSources(cli.program.sources,reached);
  for(const ctx of [result.current,cli.current]) {
    expect(callsIn(ctx).map(c=>c.operation)).toEqual([...startup,"process.env.keys","process.env.get",
      "process.env.get","process.env.delete","tty.isatty"]);
  }
},30000);

test("a skipped Express import completes alongside an unmodeled builtin",()=>{
  writeFileSync(join(directory,entry),
    'module.exports=process.env.LOAD==="yes"?require("express"):false;');
  expect(native({LOAD:"no"})).toEqual({value:false,cached:false});
  expect(native({LOAD:"yes"})).toMatchObject({type:"function",same:true});
  const result=analyze({LOAD:{select:{condition:{symbolic:"boolean"},then:"yes",else:"no"}}});
  expect(result.status).toBe("analysis-stop");
  const diagnostic="CommonJS builtin loading is not yet supported: no model registered for 'async_hooks'";
  for(const {completion} of [result,transport(diagnostic)]){
    if(!isForkedCompletion(completion))throw Error("Expected both import paths");
    expect(completion.state).toBe("partial");
    expect(resolveBoolean(completion.condition,completion.base.value.knowledge)).toBeUndefined();
    const [stop,active]=completion.consequent;
    const [value,skipped]=completion.alternate;
    expect(stop).toMatchObject({type:"ExecutionBoundary",kind:"unsupported",message:diagnostic});
    expect(value).toMatchObject({value:false});
    expect(resolveBoolean(completion.condition,active.value.knowledge)).toBe(true);
    expect(resolveBoolean(completion.condition,skipped.value.knowledge)).toBe(false);
    expect(callsIn(skipped).map(c=>c.operation)).toEqual(["process.env.get"]);
    expect(callsIn(skipped)[0].args[0]).toMatchObject({value:"LOAD"});
    expect(callsIn(active).filter(c=>c.operation==="Error.captureStackTrace")).toHaveLength(2);
  }
},30000);
