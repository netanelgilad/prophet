import { execFileSync, spawnSync } from "child_process";
import { createHash } from "crypto";
import { mkdtempSync, readdirSync, readFileSync, realpathSync, writeFileSync } from "fs";
import { copySync, removeSync } from "fs-extra";
import { tmpdir } from "os";
import { join, relative, resolve } from "path";
import { effectPaths, effectContext, isForkedCompletion } from "../src";
import { Any, WithProperties, isThrownValue } from "../src/types";
import { getProperties } from "../src/execution-context/Heap";
import { TExecutionContext } from "../src/execution-context/ExecutionContext";
import { runFile } from "../src/cli/runtime";
import { choiceOf, resolveBoolean } from "../src/symbolic";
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
      if(cached && typeof value==="boolean")process.stdout.write(JSON.stringify({value,cached:true}));
      else if(!cached)process.stdout.write(JSON.stringify({value,cached:false}));
      else {
        const errors=require.cache[require.resolve("http-errors")];
        const classes=errors && Object.keys(errors.exports).filter(k=>/^[45][0-9][0-9]$/.test(k));
        const hierarchy=errors && Object.getPrototypeOf(errors.exports.HttpError.prototype)===Error.prototype &&
          classes.every(k=>Object.getPrototypeOf(errors.exports[k].prototype)===errors.exports.HttpError.prototype);
        const descriptor=value.request && Object.getOwnPropertyDescriptor(value.request,"protocol");
        const protocol=descriptor && Object.getPrototypeOf(value.request)===require("http").IncomingMessage.prototype &&
          descriptor.enumerable && descriptor.configurable && typeof descriptor.get==="function" && !descriptor.set;
        const body=cached.exports;
        const names=Object.keys(body);
        const descriptors=names.every(name=>{
          const d=Object.getOwnPropertyDescriptor(body,name);
          return d.configurable && d.enumerable && typeof d.get==="function" && !d.set;
        });
        const loaded=names.filter(name=>require.cache[require.resolve("body-parser/lib/types/"+name)]);
        const same=value===body ? "body" : loaded.length===1 ? value===body[loaded[0]]
          : loaded.length===names.length && names.every(name=>value[name]===body[name]);
        process.stdout.write(JSON.stringify({type:typeof value,arity:value.length,exportName:loaded.length===1?value.name:undefined,
          protocol,bodyType:typeof body,names,descriptors,loaded,same,hierarchy,classes:classes && classes.length}));
      }
    `],{env,cwd:directory,encoding:"utf8",timeout:10000}));
}

function analyze(env:object={}) {
  const environment=join(directory,"env.json");
  writeFileSync(environment,JSON.stringify({version:1,values:{},
    process:{env,envComplete:true,stdout:"pipe",stderr:"pipe"}}));
  return runFile({script:entry,args:[],runtime:"node@24.21.0",maxSteps:300000,maxEvents:0,environment},directory);
}

const bodySources=["node_modules/body-parser/package.json","node_modules/body-parser/index.js",
  "node_modules/depd/package.json","node_modules/depd/index.js"];
const startup=["process.cwd","Error.captureStackTrace","process.env.get","process.env.get","Error.captureStackTrace"];
const deprecationChecks=["Error.captureStackTrace","process.env.get","process.env.get"];
const debugStartup=["process.env.keys","process.env.get","process.env.get","process.env.delete","tty.isatty"];
// One abstract base class and the 41 concrete status constructors.
const errorStartup=[...deprecationChecks,...Array(42).fill("util.inherits")];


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

function checkParser(value:Any|undefined,parser:string) {
  expect(value).toMatchObject({type:"function",properties:{name:{value:parser},length:{value:1}}});
}

function transport(diagnostic?:string) {
  // The 1,069 MIME reads retain successive heap snapshots (~120 MiB in this fixture).
  const cli=spawnSync(process.env.PROPHET_NODE_BINARY || process.execPath,
    [resolve("bin/prophet.js"),"--environment","env.json","--max-steps","300000","--max-events","0","--",entry],
    {cwd:directory,encoding:"utf8",timeout:180000,maxBuffer:192*1024*1024,env:{...process.env,NODE_OPTIONS:"",NODE_PATH:""}});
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

for(const parser of parsers)test("reading body-parser."+parser+" returns the selected parser after MIME setup",()=>{
  writeFileSync(join(directory,entry),'module.exports=require("body-parser").'+parser+';');
  expect(native()).toMatchObject({type:"function",exportName:parser,arity:1,loaded:[parser],descriptors:true,same:true,hierarchy:true,classes:41});
  const result=analyze();
  expect(result.status).toBe("evaluated");
  checkParser(result.completion,parser);
  const readsFirst=parser==="raw"||parser==="text";
  const read=["debug/package.json","debug/src/index.js","debug/src/node.js","debug/src/debug.js",
    "debug/node_modules/ms/package.json","debug/node_modules/ms/index.js","body-parser/lib/read.js"];
  const errors=["http-errors/package.json","http-errors/index.js","setprototypeof/package.json","setprototypeof/index.js",
    "statuses/package.json","statuses/index.js","statuses/codes.json","http-errors/node_modules/inherits/package.json",
    "http-errors/node_modules/inherits/inherits.js","toidentifier/package.json","toidentifier/index.js"];
  const sources=["body-parser/lib/types/"+parser+".js","bytes/package.json","bytes/index.js",
    ...(parser==="raw"?[]:["content-type/package.json","content-type/index.js"]),
    ...(readsFirst?read.concat(errors):errors.concat(read)), "destroy/package.json","destroy/index.js",
    "raw-body/package.json","raw-body/index.js","iconv-lite/package.json","iconv-lite/lib/index.js",
    "safer-buffer/package.json","safer-buffer/safer.js","iconv-lite/lib/bom-handling.js",
    "iconv-lite/lib/streams.js","iconv-lite/lib/extend-node.js","unpipe/package.json","unpipe/index.js",
    "on-finished/package.json","on-finished/index.js","ee-first/package.json","ee-first/index.js",
    "type-is/package.json","type-is/index.js","media-typer/package.json","media-typer/index.js",
    "type-is/node_modules/mime-types/package.json","type-is/node_modules/mime-types/index.js",
    "mime-db/package.json","mime-db/index.js","mime-db/db.json"];
  checkSources(result.input.sources,[...bodySources,...sources.map(file=>"node_modules/"+file)]);
  expect(callsIn(result.current).map(c=>c.operation)).toEqual([...startup,
    ...(readsFirst?debugStartup.concat(errorStartup):errorStartup.concat(debugStartup)),
    ...(parser==="urlencoded"?deprecationChecks:[])]);
},60000);

test("conditional lazy access preserves the callable sibling in the CLI graph",()=>{
  writeFileSync(join(directory,entry),`
    const body=require("body-parser");
    module.exports=process.env.LOAD==="yes"?body.json:body;
  `);
  expect(native({LOAD:"no"})).toMatchObject({same:"body",loaded:[]});
  expect(native({LOAD:"yes"})).toMatchObject({same:true,loaded:["json"]});
  const result=analyze({LOAD:{select:{condition:{symbolic:"boolean"},then:"yes",else:"no"}}});
  expect(result.status).toBe("evaluated");
  for(const {completion,current} of [result,transport()]) {
    const choice=completion && choiceOf(completion);
    if(!choice)throw Error("Expected parser and body exports");
    expect(resolveBoolean(choice.condition,current.value.knowledge)).toBeUndefined();
    const paths=effectPaths(current.value.effects,current.value.knowledge);
    expect(paths).toHaveLength(2);
    expect(paths.map(path=>resolveBoolean(choice.condition,path.knowledge))).toEqual([true,false]);
    for(const path of paths) {
      const active=resolveBoolean(choice.condition,path.knowledge);
      const calls=path.events.filter(e=>e.kind==="call").map(e=>e.call);
      expect(calls.map(c=>c.operation)).toEqual([...startup,"process.env.get",...(active?errorStartup.concat(debugStartup):[])]);
      expect(calls[startup.length].args[0]).toMatchObject({value:"LOAD"});
      if(active)checkParser(choice.consequent,"json");
      else checkBody(choice.alternate,current);
    }
  }
},90000);

test("Express exports the application factory after loading both HTTP prototypes",()=>{
  writeFileSync(join(directory,entry),'module.exports=require("express");');
  expect(native()).toEqual({type:"function",arity:0,protocol:true,bodyType:"function",names:parsers,
    descriptors:true,loaded:parsers,same:true,hierarchy:true,classes:41});
  const result=analyze();
  expect(result.status).toBe("evaluated");
  expect(result.diagnostic).toBeUndefined();
  const cli=transport();
  for(const done of [result.completion,cli.completion]){
    expect(done).toMatchObject({type:"function",properties:{name:{value:"createApplication"},length:{value:0}}});
  }
  const reached=["express/package.json","express/index.js","express/lib/express.js",
    "body-parser/package.json","body-parser/index.js","depd/package.json","depd/index.js",
    "merge-descriptors/package.json","merge-descriptors/index.js","express/lib/application.js",
    "finalhandler/package.json","finalhandler/index.js","debug/package.json","debug/src/index.js",
    "debug/src/node.js","debug/src/debug.js","debug/node_modules/ms/package.json","debug/node_modules/ms/index.js",
    "encodeurl/package.json","encodeurl/index.js","escape-html/package.json","escape-html/index.js",
    "on-finished/package.json","on-finished/index.js","ee-first/package.json","ee-first/index.js",
    "parseurl/package.json","parseurl/index.js","statuses/package.json","statuses/index.js","statuses/codes.json",
    "unpipe/package.json","unpipe/index.js","express/lib/router/index.js","express/lib/router/route.js",
    "array-flatten/package.json","array-flatten/array-flatten.js","express/lib/router/layer.js",
    "path-to-regexp/package.json","path-to-regexp/index.js","methods/package.json","methods/index.js",
    "utils-merge/package.json","utils-merge/index.js","setprototypeof/package.json","setprototypeof/index.js",
    "express/lib/middleware/init.js","express/lib/middleware/query.js","express/node_modules/qs/package.json",
    "express/node_modules/qs/lib/index.js","express/node_modules/qs/lib/stringify.js","side-channel/package.json",
    "side-channel/index.js","es-errors/package.json","es-errors/type.js","object-inspect/package.json",
    "object-inspect/index.js","object-inspect/util.inspect.js",
    "side-channel-list/package.json","side-channel-list/index.js","side-channel-map/package.json",
    "side-channel-map/index.js","get-intrinsic/package.json","get-intrinsic/index.js",
    "es-object-atoms/package.json","es-object-atoms/index.js","es-errors/index.js",
    "es-errors/eval.js","es-errors/range.js","es-errors/ref.js",
    "es-errors/syntax.js","es-errors/uri.js","math-intrinsics/package.json",
    "math-intrinsics/abs.js","math-intrinsics/floor.js","math-intrinsics/max.js",
    "math-intrinsics/min.js","math-intrinsics/pow.js","math-intrinsics/round.js",
    "math-intrinsics/sign.js","math-intrinsics/isNaN.js","gopd/package.json",
    "gopd/index.js","gopd/gOPD.js",
    "es-define-property/package.json","es-define-property/index.js",
    "has-symbols/package.json","has-symbols/index.js",
    "has-symbols/shams.js","get-proto/package.json",
    "get-proto/index.js","get-proto/Reflect.getPrototypeOf.js",
    "get-proto/Object.getPrototypeOf.js","dunder-proto/package.json",
    "dunder-proto/get.js","call-bind-apply-helpers/package.json",
    "call-bind-apply-helpers/index.js","function-bind/package.json",
    "function-bind/index.js","function-bind/implementation.js",
    "call-bind-apply-helpers/functionCall.js","call-bind-apply-helpers/actualApply.js",
    "call-bind-apply-helpers/functionApply.js","call-bind-apply-helpers/reflectApply.js",
    "async-function/package.json","async-function/require.mjs","async-function/index.js",
    "generator-function/package.json","generator-function/require.mjs","generator-function/index.js",
    "async-generator-function/package.json","async-generator-function/require.mjs","async-generator-function/index.js",
    "hasown/package.json","hasown/index.js","call-bound/package.json","call-bound/index.js",
    "side-channel-weakmap/package.json","side-channel-weakmap/index.js",
    "express/node_modules/qs/lib/utils.js","express/node_modules/qs/lib/formats.js",
    "express/node_modules/qs/lib/parse.js","express/lib/view.js","express/lib/utils.js",
    "express/node_modules/safe-buffer/package.json","express/node_modules/safe-buffer/index.js",
    "content-disposition/package.json","content-disposition/index.js",
    "content-disposition/node_modules/safe-buffer/package.json","content-disposition/node_modules/safe-buffer/index.js",
    "content-type/package.json","content-type/index.js",
    "send/package.json","send/index.js",
    "http-errors/package.json","http-errors/index.js",
    "http-errors/node_modules/inherits/package.json","http-errors/node_modules/inherits/inherits.js",
    "toidentifier/package.json","toidentifier/index.js",
    "destroy/package.json","destroy/index.js",
    "etag/package.json","etag/index.js","fresh/package.json","fresh/index.js",
    "mime/package.json","mime/mime.js","mime/types.json","send/node_modules/ms/package.json",
    "send/node_modules/ms/index.js","range-parser/package.json","range-parser/index.js",
    "proxy-addr/package.json","proxy-addr/index.js",
    "forwarded/package.json","forwarded/index.js",
    "ipaddr.js/package.json","ipaddr.js/lib/ipaddr.js",
    "express/lib/request.js","accepts/package.json",
    "accepts/index.js","negotiator/package.json",
    "negotiator/index.js","negotiator/lib/charset.js",
    "negotiator/lib/encoding.js","negotiator/lib/language.js",
    "negotiator/lib/mediaType.js","accepts/node_modules/mime-types/package.json",
    "accepts/node_modules/mime-types/index.js","mime-db/package.json",
    "mime-db/index.js","mime-db/db.json",
    "type-is/package.json","type-is/index.js",
    "media-typer/package.json","media-typer/index.js",
    "type-is/node_modules/mime-types/package.json","type-is/node_modules/mime-types/index.js",
    "express/lib/response.js","cookie-signature/package.json","cookie-signature/index.js",
    "cookie/package.json","cookie/index.js","vary/package.json","vary/index.js",
    "body-parser/lib/types/json.js",
    "bytes/package.json",
    "bytes/index.js",
    "body-parser/lib/read.js",
    "raw-body/package.json",
    "raw-body/index.js",
    "iconv-lite/package.json",
    "iconv-lite/lib/index.js",
    "safer-buffer/package.json",
    "safer-buffer/safer.js",
    "iconv-lite/lib/bom-handling.js",
    "iconv-lite/lib/streams.js",
    "iconv-lite/lib/extend-node.js",
    "body-parser/lib/types/raw.js",
    "serve-static/package.json",
    "serve-static/index.js",
    "body-parser/lib/types/text.js",
    "body-parser/lib/types/urlencoded.js"].map(file=>"node_modules/"+file);
  checkSources(result.input.sources,reached);
  checkSources(cli.program.sources,reached);
  for(const ctx of [result.current,cli.current]) {
    expect(callsIn(ctx).map(c=>c.operation)).toEqual([...startup,...debugStartup,
      "tty.isatty","tty.isatty","tty.isatty",...deprecationChecks,"tty.isatty","tty.isatty",
      ...deprecationChecks,...errorStartup,"tty.isatty",...deprecationChecks,
      ...Array(1069).fill("process.env.get"),"util.inherits",
      ...Array(8).fill("Error.captureStackTrace"),...deprecationChecks,
      "Error.captureStackTrace",...deprecationChecks,...Array(4).fill("Error.captureStackTrace"),...deprecationChecks,
      "Error.captureStackTrace",...Array(4).fill("tty.isatty"),...deprecationChecks]);
    const mimeReads=callsIn(ctx).slice(70,1139);
    expect(mimeReads.every(call=>(call.args[0] as {value?:string}).value==="DEBUG_MIME")).toBe(true);
  }
},300000);

test("a skipped Express import has no package effects alongside the exported factory",()=>{
  writeFileSync(join(directory,entry),
    'module.exports=process.env.LOAD==="yes"?require("express"):false;');
  expect(native({LOAD:"no"})).toEqual({value:false,cached:false});
  expect(native({LOAD:"yes"})).toMatchObject({type:"function",same:true});
  const result=analyze({LOAD:{select:{condition:{symbolic:"boolean"},then:"yes",else:"no"}}});
  expect(result.status).toBe("evaluated");
  expect(result.diagnostic).toBeUndefined();
  for(const {completion,current} of [result,transport()]){
    const output=completion && choiceOf(completion);
    if(!output)throw Error("Expected a conditional export");
    const paths=effectPaths(current.value.effects,current.value.knowledge);
    expect(paths.length).toBe(2);
    const observed=paths.map(path=>{
      const first=path.events[1];
      if(!first || first.kind!=="return")throw Error("Expected a returned LOAD choice");
      expect(first.call.operation).toBe("process.env.get");
      expect(first.call.args[0]).toMatchObject({value:"LOAD"});
      const input=choiceOf(first.value);
      if(!input)throw Error("Expected symbolic LOAD");
      const load=resolveBoolean(input.condition,path.knowledge);
      const branch=resolveBoolean(output.condition,path.knowledge);
      expect(load).toBeDefined();
      expect(branch).toBeDefined();
      const active=((load?input.consequent:input.alternate) as {value?:string}).value==="yes";
      const value=branch?output.consequent:output.alternate;
      const calls=path.events.filter(e=>e.kind==="call");
      if(active){
        expect(value).toMatchObject({type:"function",properties:{name:{value:"createApplication"}}});
        expect(calls.length).toBe(1171);
        expect(calls.filter(e=>e.call.operation==="Error.captureStackTrace").length).toBe(24);
      }else{
        expect(value).toMatchObject({value:false});
        expect(path.events.length).toBe(2);
      }
      return active;
    });
    expect(observed.sort()).toEqual([false,true]);
  }
},300000);

test("safer-buffer copies the safe factories and shares the native prototype",()=>{
  writeFileSync(join(directory,entry),`
    const safer=require("safer-buffer"),safe=safer.Buffer;
    module.exports=safe!==Buffer && safe.prototype===Buffer.prototype &&
      safe.from===Buffer.from && safe.alloc===Buffer.alloc && safe.from!==Uint8Array.from &&
      !("allocUnsafe" in safe) && !("allocUnsafeSlow" in safe) && !("SlowBuffer" in safer) &&
      safer.constants===require("buffer").constants;
  `);
  expect(native()).toEqual({value:true,cached:false});
  const result=analyze();
  expect(result.status).toBe("evaluated");
  for(const {completion} of [result,transport()])expect(completion).toMatchObject({value:true});
  checkSources(result.input.sources,["node_modules/safer-buffer/package.json","node_modules/safer-buffer/safer.js"]);
},30000);

test("unchanged JSON middleware skips already processed and empty requests",()=>{
  writeFileSync(join(directory,entry),`
    const json=require('body-parser').json;
    let rejected=false;
    try{json({verify:42});}catch(e){rejected=e instanceof TypeError;}
    const parse=json();
    let calls=0;
    const already=process.env.DONE==="yes";
    const req={_body:already,headers:{}};
    const result=parse(req,{},function(error){if(error===undefined)calls++;});
    module.exports=rejected && calls===1 && result===undefined && req._body===already &&
      (already ? req.body===undefined : typeof req.body==="object" && Object.keys(req.body).length===0);
  `);
  for(const DONE of ["yes","no"])expect(native({DONE})).toEqual({value:true,cached:true});
  const result=analyze({DONE:{select:{condition:{symbolic:"boolean"},then:"yes",else:"no"}}});
  expect(result.diagnostic).toBeUndefined();
  for(const {completion} of [result,transport()])expect(completion).toMatchObject({value:true});
},90000);

test("JSON middleware reports an unsupported charset only for matching content",()=>{
  writeFileSync(join(directory,entry),`
    const parse=require("body-parser").json();
    const match=process.env.MATCH==="yes";
    const mime=match?"application/json":"text/plain";
    const req={headers:{"content-length":"1","content-type":mime+"; charset=iso-8859-1"}};
    let count=0, observed;
    const result=parse(req,{},function(err){count++;observed=err;});
    module.exports=result===undefined && count===1 && !req._body &&
      (match ? observed.status===415 && observed.type==="charset.unsupported" &&
         observed.charset==="iso-8859-1" : observed===undefined);
  `);
  for(const MATCH of ["yes","no"])expect(native({MATCH})).toEqual({value:true,cached:true});
  const result=analyze({MATCH:{select:{condition:{symbolic:"boolean"},then:"yes",else:"no"}}});
  expect(result.diagnostic).toBeUndefined();
  for(const {completion} of [result,transport()])expect(completion).toMatchObject({value:true});
},90000);

test("constructor choices across three unchanged synchronous wrappers",()=>{
  writeFileSync(join(directory,entry),`
    const get = selected => selected === "async" ? require("async-function") :
      selected === "generator" ? require("generator-function") : require("async-generator-function");
    const selected = process.env.KIND;
    const actual = get(selected)();
    const expected = selected === "async" ? (async function(){}).constructor :
      selected === "generator" ? (function*(){}).constructor : (async function*(){}).constructor;
    module.exports = actual === expected && actual === get(selected)() && actual !== Function;
  `);
  for (const KIND of ["async","generator","both"]) expect(native({KIND})).toEqual({value:true,cached:false});
  const result=analyze({KIND:{select:{condition:{symbolic:"boolean"},then:"async",else:
    {select:{condition:{symbolic:"boolean"},then:"generator",else:"both"}}}}});
  expect(result.diagnostic).toBeUndefined();
  for (const {completion} of [result,transport()]) expect(completion).toMatchObject({value:true});
},30000);

test("get-intrinsic resolves the same constructor choices and caches them",()=>{
  writeFileSync(join(directory,entry),`
    const get = require("get-intrinsic");
    const selected = process.env.KIND;
    const name = selected === "async" ? "%AsyncFunction%" :
      selected === "generator" ? "%GeneratorFunction%" : "%AsyncGeneratorFunction%";
    const actual = get(name);
    const expected = selected === "async" ? (async function(){}).constructor :
      selected === "generator" ? (function*(){}).constructor : (async function*(){}).constructor;
    module.exports = actual === expected && actual === get(name) && actual !== Function;
  `);
  for (const KIND of ["async","generator","both"]) expect(native({KIND})).toEqual({value:true,cached:false});
  const result=analyze({KIND:{select:{condition:{symbolic:"boolean"},then:"async",else:
    {select:{condition:{symbolic:"boolean"},then:"generator",else:"both"}}}}});
  expect(result.diagnostic).toBeUndefined();
  for (const {completion} of [result,transport()]) expect(completion).toMatchObject({value:true});
},30000);

test("a side-channel-map operation sequence preserves aliases and conditional removal",()=>{
  writeFileSync(join(directory,entry),`
    const make=require("side-channel-map");
    const channel=make(), key={}, other={};
    const remove=process.env.REMOVE==="yes";
    const empty=!channel.has(key) && channel.get(key)===undefined;
    channel.set(key,17);
    channel.set(other,23);
    const alias=channel;
    const before=alias.get(key);
    if(remove)alias.delete(key);
    const found=channel.has(key);
    const after=channel.get(key);
    const rest=channel.delete(other) && !channel.has(other);
    module.exports = empty && before===17 && rest &&
      (remove ? !found && after===undefined : found && after===17);
  `);
  for(const REMOVE of ["yes","no"])expect(native({REMOVE})).toEqual({value:true,cached:false});
  const result=analyze({REMOVE:{select:{condition:{symbolic:"boolean"},then:"yes",else:"no"}}});
  expect(result.diagnostic).toBeUndefined();
  for(const {completion} of [result,transport()]) expect(completion).toMatchObject({value:true});
},30000);

test("only a surviving side-channel entry causes the caller to read TICKET_LABEL",()=>{
  writeFileSync(join(directory,entry),`
    const channel=require("side-channel-map")();
    const key={};
    channel.set(key,true);
    if (process.env.REMOVE==="yes") channel.delete(key);
    module.exports=channel.has(key)?process.env.TICKET_LABEL:"removed";
  `);
  for (const REMOVE of ["yes","no"]) {
    expect(native({REMOVE,TICKET_LABEL:"issued"})).toEqual({
      value:REMOVE==="yes"?"removed":"issued",cached:false
    });
  }
  const result=analyze({TICKET_LABEL:"issued",REMOVE:{select:{condition:{symbolic:"boolean"},then:"yes",else:"no"}}});
  expect(result.diagnostic).toBeUndefined();
  for(const {completion,current} of [result,transport()]){
    const choice=completion && choiceOf(completion);
    if(!choice)throw Error("Expected conditional side-channel membership");
    expect(resolveBoolean(choice.condition,current.value.knowledge)).toBeUndefined();
    const paths=effectPaths(current.value.effects,current.value.knowledge);
    expect(paths).toHaveLength(2);
    const labels=paths.map(path=>{
      const active=resolveBoolean(choice.condition,path.knowledge);
      expect(active).toBeDefined();
      const label=active?choice.consequent:choice.alternate;
      const reads=path.events.filter(e=>e.kind==="call").map(e=>e.call)
        .filter(call=>call.operation==="process.env.get").map(call=>call.args[0]);
      const issued=(label as {value?:string}).value==="issued";
      expect(reads).toMatchObject(issued?[{value:"REMOVE"},{value:"TICKET_LABEL"}]:[{value:"REMOVE"}]);
      return (label as {value?:string}).value;
    });
    expect(labels.sort()).toEqual(["issued","removed"]);
  }
},30000);

for (const pkg of ["side-channel-weakmap","side-channel"]) {
  test(pkg+" distinguishes object and primitive keys across conditional deletion",()=>{
    writeFileSync(join(directory,entry),`
      const make=require("${pkg}");
      const channel=make(), a={}, b={}, name="token";
      channel.set(a,11);
      channel.set(name,22);
      const byObject=process.env.KEY==="object";
      const selected=byObject?a:name;
      const before=channel.get(selected);
      const removed=channel.delete(selected);
      const left=byObject?name:a;
      module.exports=removed && !channel.has(b) && !channel.has(selected) &&
        channel.get(selected)===undefined && channel.has(left) &&
        (byObject?before===11 && channel.get(left)===22:before===22 && channel.get(left)===11);
    `);
    for(const KEY of ["object","string"])expect(native({KEY})).toEqual({value:true,cached:false});
    const result=analyze({KEY:{select:{condition:{symbolic:"boolean"},then:"object",else:"string"}}});
    expect(result.diagnostic).toBeUndefined();
    for(const {completion} of [result,transport()]) expect(completion).toMatchObject({value:true});
  },30000);
}

test("nested qs serializes a date or a string under one key",()=>{
  writeFileSync(join(directory,entry),`
    const qs=require("./node_modules/express/node_modules/qs");
    const date=process.env.TYPE==="date";
    const query=date?qs.stringify({q:new Date(0)}):qs.stringify({q:"a /&"});
    module.exports=date?query==="q=1970-01-01T00%3A00%3A00.000Z":query==="q=a%20%2F%26";
  `);
  for(const TYPE of ["date","string"])expect(native({TYPE})).toEqual({value:true,cached:false});
  const result=analyze({TYPE:{select:{condition:{symbolic:"boolean"},then:"date",else:"string"}}});
  expect(result.diagnostic).toBeUndefined();
  for(const {completion,current} of [result,transport()]){
    if(!completion || completion.type!=="boolean")throw Error("Expected a boolean result");
    expect(resolveBoolean(completion,current.value.knowledge)).toBe(true);
  }
},30000);

test("nested qs marks only the chosen object and percent-encodes the selected text",()=>{
  writeFileSync(join(directory,entry),`
    const utils=require("./node_modules/express/node_modules/qs/lib/utils");
    const a={}, b={}, left=process.env.KEY==="left";
    const selected=left?a:b, other=left?b:a;
    const encoded=left?utils.encode("a /&"):utils.encode("b?=+");
    module.exports=!utils.isOverflow(selected) && utils.markOverflow(selected,8)===selected &&
      utils.isOverflow(selected) && !utils.isOverflow(other) &&
      (left?utils.isOverflow(a) && encoded==="a%20%2F%26":utils.isOverflow(b) && encoded==="b%3F%3D%2B");
  `);
  for(const KEY of ["left","right"])expect(native({KEY})).toEqual({value:true,cached:false});
  const result=analyze({KEY:{select:{condition:{symbolic:"boolean"},then:"left",else:"right"}}});
  expect(result.diagnostic).toBeUndefined();
  for(const {completion,current} of [result,transport()]){
    if(!completion || completion.type!=="boolean")throw Error("Expected a boolean proof");
    expect(resolveBoolean(completion,current.value.knowledge)).toBe(true);
  }
},30000);

for(const swapped of [false,true])test("nested qs encodes a merged string with swapped expectations "+swapped,()=>{
  const a="a%20%2F%26", b="b%3F%3D%2B";
  writeFileSync(join(directory,entry),`
    const utils=require("./node_modules/express/node_modules/qs/lib/utils");
    const left=process.env.KEY==="left";
    const encoded=utils.encode(left?"a /&":"b?=+");
    module.exports=left?encoded==="${swapped?b:a}":encoded==="${swapped?a:b}";
  `);
  for(const KEY of ["left","right"])expect(native({KEY})).toEqual({value:!swapped,cached:false});
  const result=analyze({KEY:{select:{condition:{symbolic:"boolean"},then:"left",else:"right"}}});
  expect(result.diagnostic).toBeUndefined();
  for(const {completion,current} of [result,transport()]){
    if(!completion || completion.type!=="boolean")throw Error("Expected a boolean result");
    expect(resolveBoolean(completion,current.value.knowledge)).toBe(!swapped);
  }
},30000);

test("nested qs percent-encodes multibyte text and surrogate pairs",()=>{
  writeFileSync(join(directory,entry),`
    const qs=require("./node_modules/express/node_modules/qs");
    const pair=process.env.TEXT==="pair";
    const query=pair?qs.stringify({q:"🚀"}):qs.stringify({q:"é€"});
    module.exports=pair?query==="q=%F0%9F%9A%80":query==="q=%C3%A9%E2%82%AC";
  `);
  for(const TEXT of ["pair","bmp"])expect(native({TEXT})).toEqual({value:true,cached:false});
  const result=analyze({TEXT:{select:{condition:{symbolic:"boolean"},then:"pair",else:"bmp"}}});
  expect(result.diagnostic).toBeUndefined();
  for(const {completion,current} of [result,transport()]){
    if(!completion || completion.type!=="boolean")throw Error("Expected a boolean result");
    expect(resolveBoolean(completion,current.value.knowledge)).toBe(true);
  }
},30000);

for(const swapped of [false,true])test("nested qs preserves a different encoder loop count, swapped "+swapped,()=>{
  const [pairText,bmpText]=swapped?["q=%C3%A9%E2%82%AC","q=%F0%9F%9A%80"]:["q=%F0%9F%9A%80","q=%C3%A9%E2%82%AC"];
  writeFileSync(join(directory,entry),`
    const qs=require("./node_modules/express/node_modules/qs");
    const pair=process.env.TEXT==="pair";
    const query=qs.stringify({q:pair?"🚀":"é€"});
    module.exports=pair?query==="${pairText}":query==="${bmpText}";
  `);
  for(const TEXT of ["pair","bmp"])expect(native({TEXT})).toEqual({value:!swapped,cached:false});
  const result=analyze({TEXT:{select:{condition:{symbolic:"boolean"},then:"pair",else:"bmp"}}});
  expect(result.diagnostic).toBeUndefined();
  for(const {completion,current} of [result,transport()]){
    if(!completion || completion.type!=="boolean")throw Error("Expected a boolean result");
    expect(resolveBoolean(completion,current.value.knowledge)).toBe(!swapped);
  }
},30000);

test("nested safe-buffer copies export the same builtin despite distinct sources",()=>{
  writeFileSync(join(directory,entry),`
    const first=require("./node_modules/express/node_modules/safe-buffer");
    const second=require("./node_modules/content-disposition/node_modules/safe-buffer");
    module.exports=first===require("node:buffer") && second===first && second.Buffer===Buffer;
  `);
  expect(native()).toEqual({value:true,cached:false});
  const result=analyze();
  expect(result.diagnostic).toBeUndefined();
  for(const {completion} of [result,transport()])expect((completion as any).value).toBe(true);
},30000);

for(const [name,field,openURL,closedURL] of [
  ["flat","ticket","/t?ticket=open","/t?ticket=closed"],
  ["nested","ticket.state","/t?ticket%5Bstate%5D=open","/t?ticket[state]=closed"],
  ["duplicate","ticket[1]","/t?ticket=closed&ticket=open","/t?ticket=open&ticket=closed"]
])test("Express query middleware gates the caller's label read on a "+name+" query",()=>{
  writeFileSync(join(directory,entry),`
    const query=require("express/lib/middleware/query")();
    const req={url:process.env.URL};
    let result="missing";
    query(req,{},function(){
      result=req.query.${field}==="open"?process.env.TICKET_LABEL:"closed";
    });
    module.exports=result;
  `);
  for(const [URL,value] of [[openURL,"issued"],[closedURL,"closed"]]){
    expect(native({URL,TICKET_LABEL:"issued"})).toEqual({value,cached:false});
  }
  const result=analyze({URL:{select:{condition:{symbolic:"boolean"},then:openURL,else:closedURL}},TICKET_LABEL:"issued"});
  expect(result.status).toBe("evaluated");
  expect(result.diagnostic).toBeUndefined();
  for(const {completion,current} of [result,transport()]){
    const output=completion && choiceOf(completion);
    if(!output)throw Error("Expected conditional caller output");
    expect(resolveBoolean(output.condition,current.value.knowledge)).toBeUndefined();
    const paths=effectPaths(current.value.effects,current.value.knowledge);
    const urls=paths.map(path=>{
      const reads=path.events.filter(e=>e.kind==="return" && e.call.operation==="process.env.get");
      const first=reads[0];
      if(!first || first.kind!=="return")throw Error("Expected URL read");
      const input=choiceOf(first.value);
      if(!input)throw Error("Expected symbolic URL");
      const selected=resolveBoolean(input.condition,path.knowledge);
      const selectedOutput=resolveBoolean(output.condition,path.knowledge);
      expect(selected).toBeDefined();
      expect(selectedOutput).toBeDefined();
      const url=((selected?input.consequent:input.alternate) as {value?:string}).value;
      const open=url===openURL;
      expect(reads.map(e=>(e.call.args[0] as {value?:string}).value))
        .toEqual(open?["URL","TICKET_LABEL"]:["URL"]);
      expect((selectedOutput?output.consequent:output.alternate) as {value?:string}).toMatchObject({value:open?"issued":"closed"});
      return url;
    });
    expect(urls.sort()).toEqual([closedURL,openURL].sort());
  }
},30000);

test("a repeated query key gates a later HTTPS invocation in the caller",()=>{
  const open="/t?ticket=closed&ticket=open",closed="/t?ticket=open&ticket=closed";
  const endpoints=["https://first.invalid/info","https://second.invalid/info"];
  writeFileSync(join(directory,entry),`
    const query=require("express/lib/middleware/query")();
    const req={url:process.env.URL};
    query(req,{},function next(){
      if(req.query.ticket[1]==="open")require("node:https").get(process.env.ENDPOINT);
      module.exports="done";
    });
  `);
  // Only observe the public call boundary in Node. Never start a real request.
  for(const URL of [open,closed])for(const ENDPOINT of endpoints){
    const observed=execFileSync(process.env.PROPHET_NODE_BINARY || process.execPath,
      ["--no-global-search-paths","-e",`
        const calls=[];
        require("node:https").get=url=>{calls.push(url);};
        require("./entry.cjs");
        process.stdout.write(JSON.stringify(calls));
      `],{cwd:directory,env:{URL,ENDPOINT},encoding:"utf8",timeout:10000});
    expect(JSON.parse(observed)).toEqual(URL===open?[ENDPOINT]:[]);
  }
  const result=analyze({
    URL:{select:{condition:{symbolic:"boolean"},then:open,else:closed}},
    ENDPOINT:{select:{condition:{symbolic:"boolean"},then:endpoints[0],else:endpoints[1]}}
  });
  const diagnostic="Unimplemented host operation 'https.get'";
  expect(result.diagnostic).toBe(diagnostic);
  for(const {completion} of [result,transport(diagnostic)]){
    if(!isForkedCompletion(completion))throw Error("Expected a conditional client invocation");
    const [[stop,active],[done,skipped]]=[completion.consequent,completion.alternate];
    expect(stop).toMatchObject({kind:"unsupported",message:diagnostic});
    expect(done).toMatchObject({value:"done"});
    for(const [ctx,called] of [[active,true],[skipped,false]] as [TExecutionContext,boolean][]){
      const paths=effectPaths(ctx.value.effects,ctx.value.knowledge);
      expect(paths).toHaveLength(1);
      const {events,knowledge}=paths[0];
      const reads=events.filter(e=>e.kind==="return" && e.call.operation==="process.env.get");
      expect(reads.map(e=>(e.call.args[0] as {value?:string}).value)).toEqual(called?["URL","ENDPOINT"]:["URL"]);
      const input=reads[0].kind==="return" && choiceOf(reads[0].value);
      if(!input)throw Error("Expected the URL selector");
      expect(resolveBoolean(input.condition,knowledge)).toBe(called);
      const requests=events.filter(e=>e.call.operation==="https.get");
      expect(requests.map(e=>e.kind)).toEqual(called?["call"]:[]);
      if(called){
        const last=events[events.length-1];
        expect(last.call.operation).toBe("https.get");
        expect(last.call.origin.sourceFile).toBe(join(directory,entry));
        if(reads[1].kind!=="return")throw Error("Expected endpoint read");
        expect(last.call.args[0]).toBe(reads[1].value);
        const url=choiceOf(last.call.args[0]);
        if(!url)throw Error("Expected both destinations");
        expect(resolveBoolean(url.condition,knowledge)).toBeUndefined();
        expect([url.consequent,url.alternate].map(v=>(v as {value?:string}).value)).toEqual(endpoints);
      }
    }
  }
},30000);

test("inherited Express secure and protocol getters condition a caller read",()=>{
  writeFileSync(join(directory,entry),`
    const req=Object.create(require("express/lib/request"));
    Object.defineProperty(req,"connection",{value:{encrypted:process.env.TLS==="yes"}});
    req.app={get:function(key){return function(){return false}}};
    module.exports=req.secure?process.env.LABEL:"plain";
  `);
  for(const TLS of ["yes","no"])expect(native({TLS,LABEL:"encrypted"})).toEqual({
    value:TLS==="yes"?"encrypted":"plain",cached:false
  });
  const result=analyze({TLS:{select:{condition:{symbolic:"boolean"},then:"yes",else:"no"}},LABEL:"encrypted"});
  expect(result.diagnostic).toBeUndefined();
  expect(result.status).toBe("evaluated");
  for(const {completion,current} of [result,transport()]){
    const output=completion && choiceOf(completion);
    if(!output)throw Error("Expected conditional secure result");
    expect(resolveBoolean(output.condition,current.value.knowledge)).toBeUndefined();
    const paths=effectPaths(current.value.effects,current.value.knowledge);
    const inputs=paths.map(path=>{
      const reads=path.events.filter(e=>e.kind==="return" && e.call.operation==="process.env.get" &&
        ["TLS","LABEL"].includes((e.call.args[0] as {value:string}).value));
      const first=reads[0];
      if(!first || first.kind!=="return")throw Error("Expected TLS read");
      const input=choiceOf(first.value);
      if(!input)throw Error("Expected conditional TLS input");
      const selected=resolveBoolean(input.condition,path.knowledge);
      const branch=resolveBoolean(output.condition,path.knowledge);
      expect(selected).toBeDefined();
      expect(branch).toBeDefined();
      const tls=(selected?input.consequent:input.alternate) as {value:string};
      const secure=tls.value==="yes";
      expect(reads.map(e=>(e.call.args[0] as {value:string}).value)).toEqual(secure?["TLS","LABEL"]:["TLS"]);
      expect(branch?output.consequent:output.alternate).toMatchObject({value:secure?"encrypted":"plain"});
      return tls.value;
    });
    expect(inputs.sort()).toEqual(["no","yes"]);
  }
},90000);

test("Express factory links the app, retains a mount listener and registers GET without dispatch",()=>{
  writeFileSync(join(directory,entry),`
    const app=require("express")();
    let hits=0;
    function ticket(req,res){hits++;res.end("ticket");}
    const result=app.get("/ticket",ticket);
    const layers=app._router.stack;
    const route=layers[layers.length-1].route;
    module.exports=result===app && hits===0 && route.path==="/ticket" &&
      route.methods.get===true && route.stack[0].handle===ticket ? app : false;
  `);
  const observed=execFileSync(process.env.PROPHET_NODE_BINARY||process.execPath,
    ["--no-global-search-paths","-e",`
      const app=require("./entry.cjs");
      const d=Object.getOwnPropertyDescriptor(app.settings,"@@symbol:trust_proxy_default");
      process.stdout.write(JSON.stringify([typeof app,app.get("env"),app.get("trust proxy"),
        app.on===require("node:events").prototype.on,app.request.app===app,app.response.app===app,
        d.value,d.configurable,d.writable,d.enumerable,app.listenerCount("mount"),
        app._router.stack.map(layer=>layer.name)]));
    `],{cwd:directory,env:{},encoding:"utf8",timeout:10000});
  expect(JSON.parse(observed)).toEqual(["function","development",false,true,true,true,true,true,false,false,1,
    ["query","expressInit","bound dispatch"]]);
  const result=analyze();
  expect(result.status).toBe("evaluated");
  expect(result.diagnostic).toBeUndefined();
  for(const {completion,current} of [result,transport()]){
    if(!completion||completion.type!=="function")throw Error("Expected the application function");
    const fields=getProperties(completion as WithProperties,current);
    const readObject=(value:Any)=>getProperties(value as WithProperties,current);
    expect(readObject(fields.request).app===completion).toBe(true);
    expect(readObject(fields.response).app===completion).toBe(true);
    expect(readObject(fields.locals).settings===fields.settings).toBe(true);
    const settings=readObject(fields.settings);
    expect(settings.env).toMatchObject({value:"development"});
    expect(settings["trust proxy"]).toMatchObject({value:false});
    expect(settings["@@symbol:trust_proxy_default"]).toMatchObject({value:true});
    expect(fields.mountpath).toMatchObject({value:"/"});
    const layers=readObject(readObject(fields._router).stack);
    expect(layers.length).toMatchObject({value:3});
    expect(["0","1","2"].map(i=>(readObject(layers[i]).name as {value?:string}).value))
      .toEqual(["query","expressInit","bound dispatch"]);
    const route=readObject(readObject(layers["2"]).route);
    expect(route.path).toMatchObject({value:"/ticket"});
    const handler=readObject(readObject(route.stack)["0"]);
    expect(handler.method).toMatchObject({value:"get"});
    expect(handler.handle).toMatchObject({type:"function",properties:{name:{value:"ticket"}}});
    const application=join(directory,"node_modules/express/lib/application.js");
    const calls=callsIn(current);
    expect(calls.length).toBe(1174);
    const [read,listen,views,cwd]=calls.slice(-4);
    expect(read.operation).toBe("process.env.get");
    expect(read.origin.sourceFile).toBe(application);
    expect(read.args[0]).toMatchObject({value:"NODE_ENV"});
    expect(listen.operation).toBe("events.on");
    expect(listen.origin.sourceFile).toBe(application);
    expect(listen.receiver===completion).toBe(true);
    expect(listen.args[0]).toMatchObject({value:"mount"});
    expect(listen.args[1]).toMatchObject({type:"function",properties:{name:{value:"onmount"}}});
    expect(views.operation).toBe("path.posix.resolve");
    expect(views.args[0]).toMatchObject({value:"views"});
    expect(cwd.operation).toBe("process.cwd");
    expect(fields._eventsCount).toMatchObject({value:1});
    const listeners=readObject(fields._events);
    expect(Object.keys(listeners)).toEqual(["mount"]);
    expect(listeners.mount===listen.args[1]).toBe(true);
    const events=effectPaths(current.value.effects,current.value.knowledge)[0].events;
    expect(events.some(e=>e.call.operation==="events.emit")).toBe(false);
    const registration=events.filter(e=>e.call===listen);
    expect(registration.map(e=>e.kind)).toEqual(["call","return"]);
    expect(getProperties(completion as WithProperties,effectContext(registration[0],current))._eventsCount).toMatchObject({value:0});
    expect(getProperties(completion as WithProperties,effectContext(registration[1],current))._eventsCount).toMatchObject({value:1});
  }
},300000);

test("direct Express application call passes a parsed ticket to the registered GET handler",()=>{
  writeFileSync(join(directory,entry),`
    const app=require("express")();
    let hits=0,finished=0,body="",headers="",linked=false;
    const req={method:"GET",url:process.env.URL,headers:{}};
    const res={
      setHeader:function(name,value){headers+=name+"="+value;},
      end:function(value){body=value;}
    };
    app.get("/ticket",function ticket(request,response){
      hits++;
      linked=request===req && response===res && request.res===response && response.req===request &&
        Object.getPrototypeOf(request)===app.request && Object.getPrototypeOf(response)===app.response;
      response.end(request.query.ticket==="open"?process.env.LABEL:"closed");
    });
    app(req,res,function(err){finished++;if(err)throw err;});
    module.exports=hits===1 && finished===0 && linked && headers==="X-Powered-By=Express"?body:"wrong";
  `);
  const open="/ticket?ticket=open",closed="/ticket?ticket=shut";
  for(const URL of [open,closed]){
    const observed=execFileSync(process.env.PROPHET_NODE_BINARY||process.execPath,
      ["--no-global-search-paths","-e",`
        const net=require("node:net");
        net.Server.prototype.listen=net.Socket.prototype.connect=()=>{throw Error("Unexpected network")};
        process.stdout.write(JSON.stringify(require("./entry.cjs")));
      `],{cwd:directory,env:{URL,LABEL:"issued"},encoding:"utf8",timeout:10000});
    expect(JSON.parse(observed)).toBe(URL===open?"issued":"closed");
  }
  const result=analyze({URL:{select:{condition:{symbolic:"boolean"},then:open,else:closed}},LABEL:"issued"});
  expect(result.diagnostic).toBeUndefined();
  expect(result.status).toBe("evaluated");
  for(const {completion,current} of [result,transport()]){
    const output=completion && choiceOf(completion);
    if(!output)throw Error("Expected a conditional response");
    expect(resolveBoolean(output.condition,current.value.knowledge)).toBeUndefined();
    const paths=effectPaths(current.value.effects,current.value.knowledge);
    expect(paths.length).toBe(2);
    const inputs=paths.map(path=>{
      // The factory and registration contribute 1174 call/return pairs.
      const tail=path.events.slice(2348);
      const first=tail[1];
      if(!first||first.kind!=="return")throw Error("Expected the URL read");
      expect(first.call.args[0]).toMatchObject({value:"URL"});
      const input=choiceOf(first.value);
      if(!input)throw Error("Expected the original URL choice");
      const selected=resolveBoolean(input.condition,path.knowledge);
      const branch=resolveBoolean(output.condition,path.knowledge);
      expect(selected).toBeDefined();
      expect(branch).toBeDefined();
      const url=((selected?input.consequent:input.alternate) as {value?:string}).value;
      const issued=url===open;
      const ops=["process.env.get","url.Url",...(issued?["process.env.get"]:[])];
      expect(tail.map(e=>e.call.operation)).toEqual(ops.reduce<string[]>((a,op)=>a.concat(op,op),[]));
      for(let i=0;i<tail.length;i+=2){
        expect(tail[i].kind).toBe("call");
        expect(tail[i+1].kind).toBe("return");
        expect(tail[i].call===tail[i+1].call).toBe(true);
      }
      if(issued){
        expect(tail[4].call.args[0]).toMatchObject({value:"LABEL"});
        expect(tail[4].call.origin.sourceFile).toBe(join(directory,entry));
      }
      expect(branch?output.consequent:output.alternate).toMatchObject({value:issued?"issued":"closed"});
      return url;
    });
    expect(inputs.sort()).toEqual([open,closed].sort());
  }
},300000);

test("Express listen retains the waiting server and unhandled bind failure before any request",()=>{
  writeFileSync(join(directory,entry),`
    const app=require("express")();
    app.get("/ticket",function ticket(req,res){res.end(process.env.LABEL);});
    module.exports=app.listen(0);
  `);
  // Inspect Node's listener identity and forwarded arguments without binding.
  const observed=execFileSync(process.env.PROPHET_NODE_BINARY||process.execPath,
    ["--no-global-search-paths","-e",`
      const http=require("node:http"),net=require("node:net");
      let receiver,ports;
      net.Server.prototype.listen=function(){throw Error("Unexpected bind");};
      http.Server.prototype.listen=function(){receiver=this;ports=Array.from(arguments);return this;};
      const server=require("./entry.cjs");
      const listeners=server.listeners("request");
      process.stdout.write(JSON.stringify([receiver===server,ports,listeners.length,typeof listeners[0].get]));
    `],{cwd:directory,env:{},encoding:"utf8",timeout:10000});
  expect(JSON.parse(observed)).toEqual([true,[0],1,"function"]);
  const result=analyze();
  expect(result.diagnostic).toBeUndefined();
  expect(result.status).toBe("evaluated");
  for(const {completion} of [result,transport()]){
    if(!isForkedCompletion(completion))throw Error("Expected both bind outcomes");
    const [[server,waiting],[error,failed]]= [completion.consequent,completion.alternate];
    if(!server||isThrownValue(server)||!error||!isThrownValue(error))throw Error("Expected a listening server or error");
    for(const current of [waiting,failed]){
      const success=current===waiting;
      expect(resolveBoolean(completion.condition,current.value.knowledge)).toBe(success);
      const calls=callsIn(current);
      expect(calls.length).toBe(1179);
      const [create,listen,bind,notify,outcome]=calls.slice(-5);
      expect([create,listen,bind,notify,outcome].map(call=>call.operation)).toEqual([
        "http.createServer","http.server.listen","http.server.bind","http.server.notify",
        success?"http.server.listening":"http.server.error"]);
      expect(create.origin.sourceFile).toBe(join(directory,"node_modules/express/lib/application.js"));
      expect(create.args[0]).toMatchObject({type:"function"});
      expect(listen.args).toMatchObject([{value:0}]);
      expect(listen.receiver===server).toBe(true);
      expect(getProperties(server as WithProperties,current).listening).toMatchObject({value:success});
      expect(calls.some(call=>call.operation==="http.server.request"||
        call.operation==="process.env.get"&&(call.args[0] as {value?:string}).value==="LABEL")).toBe(false);
      const events=effectPaths(current.value.effects,current.value.knowledge)[0].events;
      expect(events.slice(-2).map(e=>e.kind)).toEqual(success?["return","return"]:["throw","throw"]);
    }
  }
},300000);
