import { execFileSync, spawnSync } from "child_process";
import { createHash } from "crypto";
import { mkdtempSync, readdirSync, readFileSync, realpathSync, writeFileSync } from "fs";
import { copySync, removeSync } from "fs-extra";
import { tmpdir } from "os";
import { join, relative, resolve } from "path";
import { effectPaths, isExecutionBoundary, isForkedCompletion } from "../src";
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
        const same=value===body ? "body" : names.every(name=>value[name]===body[name]);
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

for(const name of ["body-parser","express"])test(name+" first stops at the lazy json getter on callable exports",()=>{
  const full=name==="express";
  writeFileSync(join(directory,entry),'module.exports=require("'+name+'");');
  expect(native()).toEqual({type:"function",arity:full?0:1,bodyType:"function",names:parsers,
    descriptors:true,loaded:full?parsers:[],same:full?true:"body"});

  const result=analyze();
  expect(result.status).toBe("analysis-stop");
  const done=result.completion;
  if(!isExecutionBoundary(done))throw Error("Expected an explicit import boundary");
  expect(done.kind).toBe("unsupported");
  expect(done.message).toBe("Object.defineProperty requires an ordinary data target");
  // Source frames include the loader's extra CommonJS wrapper line.
  const frames=done.frames.filter(frame=>frame.node.type==="CallExpression");
  expect(frames.map(f=>[relative(directory,f.sourceFile!),f.node.loc!.start.line-1])).toEqual([
    ["node_modules/body-parser/index.js",45],
    ...(full?[["node_modules/express/lib/express.js",15],["node_modules/express/index.js",11]]:[]),
    [entry,1]
  ]);
  expect(frames[0].node).toMatchObject({arguments:[{name:"exports"},{value:"json"},{type:"ObjectExpression"}]});
  const sources=Array.from(result.input.sources.keys()).map(file=>relative(directory,file));
  expect(sources).toEqual([entry,...(full?["node_modules/express/package.json","node_modules/express/index.js",
    "node_modules/express/lib/express.js"]:[]),"node_modules/body-parser/package.json","node_modules/body-parser/index.js",
    "node_modules/depd/package.json","node_modules/depd/index.js"]);
  for(const path of sources.slice(1))expect(result.input.sources.get(join(directory,path))!.sha256).toBe(files.get(path));

  const paths=effectPaths(result.current.value.effects);
  expect(paths).toHaveLength(1);
  const calls=paths[0].events.filter(e=>e.kind==="call").map(e=>e.call);
  expect(calls.map(call=>call.operation)).toEqual(["process.cwd","Error.captureStackTrace",
    "process.env.get","process.env.get","Error.captureStackTrace"]);
  for(const call of calls.slice(1))expect(call.origin.sourceFile).toBe(join(directory,"node_modules/depd/index.js"));
  expect(calls[2].args[0]).toMatchObject({value:"NO_DEPRECATION"});
  expect(calls[3].args[0]).toMatchObject({value:"TRACE_DEPRECATION"});

  if(full) {
    const cli=spawnSync(process.env.PROPHET_NODE_BINARY || process.execPath,
      [resolve("bin/prophet.js"),"--environment","env.json","--max-steps","100000","--max-events","0","--",entry],
      {cwd:directory,encoding:"utf8",timeout:30000,maxBuffer:32*1024*1024,env:{...process.env,NODE_OPTIONS:"",NODE_PATH:""}});
    expect(cli.error).toBeUndefined();
    expect(cli.status).toBe(2);
    expect(cli.stderr).toContain(done.message);
    const graph=JSON.parse(cli.stdout);
    expect(Object.keys(graph).sort()).toEqual(["nodes","roots"]);
    const transported=decodeGraph(graph);
    expect(transported.completion).toMatchObject({type:"ExecutionBoundary",kind:done.kind,message:done.message});
    expect(transported.completion.frames[0]).toMatchObject({
      sourceFile:frames[0].sourceFile,node:{type:"CallExpression",loc:{start:{line:46}}}
    });
    const recorded=effectPaths(transported.current.value.effects);
    expect(recorded).toHaveLength(1);
    expect(recorded[0].events.filter(e=>e.kind==="call").map(e=>e.call.operation)).toEqual(calls.map(c=>c.operation));
  }
},30000);

test("conditional Express import retains the skipped sibling without depd effects",()=>{
  writeFileSync(join(directory,entry),'module.exports=process.env.LOAD==="yes"?require("express"):false;');
  expect(native({LOAD:"no"})).toEqual({value:false,cached:false});
  expect(native({LOAD:"yes"})).toMatchObject({type:"function",loaded:parsers});
  const {completion}=analyze({LOAD:{select:{condition:{symbolic:"boolean"},then:"yes",else:"no"}}});
  if(!isForkedCompletion(completion))throw Error("Expected an import frontier and a skipped path");
  for(const [done,ctx] of [completion.consequent,completion.alternate]) {
    const active=resolveBoolean(completion.condition,ctx.value.knowledge);
    expect(active).toBeDefined();
    const paths=effectPaths(ctx.value.effects,ctx.value.knowledge);
    expect(paths).toHaveLength(1);
    const calls=paths[0].events.filter(e=>e.kind==="call").map(e=>e.call);
    expect(calls[0].operation).toBe("process.env.get");
    expect(calls[0].args[0]).toMatchObject({value:"LOAD"});
    if(active) {
      expect(done).toMatchObject({type:"ExecutionBoundary",kind:"unsupported",
        message:"Object.defineProperty requires an ordinary data target"});
      expect(calls.filter(c=>c.operation==="Error.captureStackTrace")).toHaveLength(2);
    } else {
      expect(done).toMatchObject({value:false});
      expect(calls).toHaveLength(1);
    }
  }
});
