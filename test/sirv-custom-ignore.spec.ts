import { createCommonJSLoader, createFileSystemModel, fileSystemDirectory, fileSystemFile,
  createHTTPModel, createPosixPathModel, evaluateCode, nodeInitialExecutionContext } from "../src";
import { TExecutionContext, ExecutionContext, setVariablesInScope } from "../src/execution-context/ExecutionContext";
import { createProcessModel } from "../src/node/process";
import { createLegacyURLModel } from "../src/node/url";
import { createOpaqueBuiltinModule } from "../src/node/opaque";
import { ESObject } from "../src/Object";
import { ESString, TESString } from "../src/string/String";
import { spawnSync } from "child_process";
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, statSync, realpathSync, writeFileSync } from "fs";
import { copySync, removeSync } from "fs-extra";
import { tmpdir } from "os";
import { join } from "path";
import { CompletionBranch, isExecutionBoundary, executionBoundaries, hasExecutionBoundary, isForkedCompletion } from "../src/execution-context/Completion";
import { getProperties, ownPropertyPresence } from "../src/execution-context/Heap";
import { Any, ESNumber, isThrownValue, Undefined, WithProperties } from "../src/types";
import { effectPaths } from "../src/effects";
import { assertPinnedNode } from "./commonjs/oracle";

import { ESBoolean } from "../src/boolean/ESBoolean";
import { compareNumbers, resolveBoolean, selectValue } from "../src/symbolic";
import { assumeInContext } from "../src/execution-context/branches";
import { withValue } from "../src/conversion/toString";

const packages = [["sirv-3.0.2", "sirv"], ["mrmime-2.0.1", "mrmime"],
  ["totalist-3.0.1", "totalist"], ["polka-url-1.0.0-next.29", "@polka/url"]];
let directory: string;
beforeEach(() => {
  directory = realpathSync(mkdtempSync(join(tmpdir(), "prophet-sirv-custom-ignore-")));
  for (const [fixture, name] of packages) copySync(join(__dirname, "fixtures", fixture, "package"), join(directory, "node_modules", name));
  mkdirSync(join(directory, "site"));
  
});
afterEach(() => removeSync(directory));


function prepare() {
  const http = createHTTPModel();
  const processModel = createProcessModel({ cwd: "/app" });
  const path = createPosixPathModel({ process: processModel.process });
  const fs = createFileSystemModel({ root: fileSystemDirectory({ app: fileSystemDirectory({
    site: fileSystemDirectory({ "index.html": fileSystemFile("fallback\n", { mtimeMs: 1759500000000 }) })
  }) }) });
  const files: Record<string, string> = {};
  function collect(source: string, target: string) {
    for (const name of readdirSync(source)) {
      if (statSync(join(source, name)).isDirectory()) collect(join(source, name), target + "/" + name);
      else files[target + "/" + name] = readFileSync(join(source, name), "utf8");
    }
  }
  collect(join(directory, "node_modules"), "/app/node_modules");
  files["/app/entry.cjs"] = "module.exports = require('sirv');";
  const initial = ExecutionContext({ ...nodeInitialExecutionContext.value,
    global: ESObject({ ...nodeInitialExecutionContext.value.global.properties, process: processModel.process }, "unmodeled") });
  const loader = createCommonJSLoader(files, { builtins: {
    http: http.module, events: http.eventsModule, fs: fs.module, path: path.module,
    "path/posix": path.module, process: processModel.process, url: createLegacyURLModel().module,
    https: createOpaqueBuiltinModule("https"), querystring: createOpaqueBuiltinModule("querystring"),
    stream: createOpaqueBuiltinModule("stream") } });
  const [factory, loaded] = loader.load("/app/entry.cjs", initial);
  return {factory,loaded,http,fs};
}
function completed(value:any){expect(hasExecutionBoundary(value)).toBe(false);expect(isThrownValue(value)).toBe(false);expect(isForkedCompletion(value)).toBe(false);}
const scenarios = [{url:'/PRIVATE',status:404,body:''},{url:'/public',status:200,body:'fallback\n'}];
// Real fixture files and the pinned native handler with a Writable adapter.
// Observe only shared stream and response operations. An implicit HTTP writeHead
// isn't a Writable event and is checked separately on the VM trace.
function replay(scenario: typeof scenarios[number]) {
  writeFileSync(join(directory,'site/index.html'),'fallback\n');
  assertPinnedNode();
  const native = spawnSync(process.env.PROPHET_NODE_BINARY || process.execPath, ['--no-global-search-paths','-e',`
    const {Writable} = require('node:stream');
    const fs = require('node:fs');
    const calls = [], headers = {};
    const create = fs.createReadStream;
    fs.createReadStream = function(file,opts) {
      calls.push('fs.createReadStream');
      return create(file,opts);
    };
    let body = '';
    const response = new Writable({
      write(chunk,encoding,done) { calls.push('http.response.write'); body += chunk; done(); }
    });
    response.end = function(...args) {
      calls.push('http.response.end');
      return Writable.prototype.end.apply(this,args);
    };
    response.statusCode = 200;
    response.getHeader = name => headers[name.toLowerCase()];
    response.setHeader = (name,value) => { headers[name.toLowerCase()] = String(value); };
    response.writeHead = (code,values) => {
      response.statusCode = code;
      for(const name in values) response.setHeader(name,values[name]);
    };
    const request = {method:'GET',url:${JSON.stringify(scenario.url)},headers:{}};
    response.on('finish',()=> {
      calls.push('http.response.finish');
      process.stdout.write(JSON.stringify({status:response.statusCode,body,calls,
        pathname:request._parsedUrl.pathname,
        type:headers['content-type']||null,length:headers['content-length']||null}));
    });
    require('sirv')('./site',{single:true,ignores:['^/private(?:/|$)']})(request,response);
  `], {cwd:directory,encoding:'utf8',timeout:10000,env:{...process.env,NODE_OPTIONS:'',NODE_PATH:''}});
  expect(native.error).toBeUndefined();
  expect(native.status).toBe(0);
  expect(native.stderr).toBe('');
  const observed = JSON.parse(native.stdout);
  expect(observed).toEqual({status:scenario.status,body:scenario.body,pathname:scenario.url,
    type:scenario.status===200?'text/html;charset=utf-8':null,length:scenario.status===200?'9':null,
    calls:scenario.status===200 ? ['fs.createReadStream','http.response.write','http.response.end','http.response.finish']
      : ['http.response.end','http.response.finish']});
  return observed;
}
function listeningServer() {
 const {factory,loaded,http,fs}=prepare();const [setup,started]=evaluateCode(`const handler=factory('./site',{single:true,ignores:['^/private(?:/|$)']});const server=http.createServer(handler);server.listen(0);`,setVariablesInScope(loaded,{factory,http:http.module}));completed(setup);expect(setup).toBe(Undefined);
 const setupPaths=effectPaths(started.value.effects,started.value.knowledge);expect(setupPaths).toHaveLength(1);expect(setupPaths[0].events.filter(event=>event.kind==='call'&&event.call.operation.startsWith('fs.')).map(event=>event.call.operation)).toEqual(['fs.readdirSync','fs.statSync','fs.Stats.isDirectory']);expect(fs.createdReadStreams).toHaveLength(0);
 const records=Array.from(started.value.environments.values());const headerRecord=records.find(record=>record.has('ctype'));
 expect(headerRecord!.get('ctype')!.value).toMatchObject({value:'text/html;charset=utf-8'});
 const cache=records.find(record=>record.has('FILES'));const cached=getProperties(cache!.get('FILES')!.value as WithProperties,started);
 expect(Object.keys(cached)).toEqual(['/index.html']);const entry=getProperties(cached['/index.html'] as WithProperties,started);
 expect(entry.abs).toMatchObject({value:'/app/site/index.html'});expect(getProperties(entry.headers as WithProperties,started)['Content-Type']).toMatchObject({value:'text/html;charset=utf-8'});
 const server=started.value.scope.server;const [listened,ready]=http.completeListen(server,started);completed(listened);expect(listened).toBe(server);
 return {server,http,fs,ready};
}
for(const scenario of scenarios)test('unchanged sirv custom ignore '+scenario.url,()=>{
 replay(scenario);
 const {server,http,fs,ready}=listeningServer();
 const request=http.deliverRequest(server,{method:ESString('GET'),url:ESString(scenario.url)},ready);completed(request.result[0]);expect(executionBoundaries(request.result[0])).toEqual([]);
 let after=request.result[1];expect(fs.createdReadStreams).toHaveLength(scenario.status===200?1:0);
 if(scenario.status===200){expect(getProperties(fs.createdReadStreams[0],after).path).toMatchObject({value:'/app/site/index.html'});const stream=fs.deliverReadStream(fs.createdReadStreams[0],after);completed(stream[0]);after=stream[1];}
 const responseDone=http.completeResponse(request.response,after);completed(responseDone[0]);const response=http.inspectResponse(request.response,responseDone[1]);expect(response.statusCode).toMatchObject({value:scenario.status});expect(response.body).toMatchObject({value:scenario.body});
 const responseHeaders=getProperties(response.headers as WithProperties,responseDone[1]);if(scenario.status===200){expect(responseHeaders['content-type']).toMatchObject({value:'text/html;charset=utf-8'});expect(responseHeaders['content-length']).toMatchObject({value:'9'});}
 const calls=effectPaths(responseDone[1].value.effects,responseDone[1].value.knowledge)[0].events.filter(event=>event.kind==='call'&&event.call.operation==='fs.createReadStream');expect(calls).toHaveLength(scenario.status===200?1:0);if(calls.length)expect(calls[0].call.args[0]).toMatchObject({value:'/app/site/index.html'});
});
test('unchanged sirv malformed custom-ignore setup preserves symbolic success/error alternatives',()=>{
 writeFileSync(join(directory,'site/index.html'),'fallback\n');assertPinnedNode();
 const native=spawnSync(process.env.PROPHET_NODE_BINARY||process.execPath,['--no-global-search-paths','-e',`try{require('sirv')('./site',{single:true,ignores:['[']});process.stdout.write('wrong');}catch(error){process.stdout.write(error.name);}`],{cwd:directory,encoding:'utf8',timeout:10000,env:{...process.env,NODE_OPTIONS:'',NODE_PATH:''}});expect(native.status).toBe(0);expect(native.stdout).toBe('SyntaxError');
 const {factory,loaded,fs}=prepare();const [done,context]=evaluateCode(`let created=false,caught='';try{const handler=factory('./site',{single:true,ignores:[flag?'^/private(?:/|$)':'[']});created=typeof handler==='function';}catch(error){caught=error.name;}const proof=flag?(created&&caught===''):(!created&&caught==='SyntaxError');const uncertain=created;`,setVariablesInScope(loaded,{factory,flag:ESBoolean()}));completed(done);expect(done).toBe(Undefined);expect(context.value.scope.proof).toMatchObject({value:true});expect(context.value.scope.uncertain).toMatchObject({value:undefined});expect(fs.createdReadStreams).toHaveLength(0);
 const paths=effectPaths(context.value.effects,context.value.knowledge);expect(paths.map(path=>path.events.filter(event=>event.kind==='call'&&event.call.operation==='fs.readdirSync').length).sort()).toEqual([0,1]);
});

function leaves(result: CompletionBranch): CompletionBranch[] {
  const [done] = result;
  return isForkedCompletion(done) ? leaves(done.consequent).concat(leaves(done.alternate)) : [result];
}

for (const open of [false, true]) test("one sirv request preserves ignore and fallback outcomes" +
    (open ? " beside an independent open URL" : " through a normal join"), () => {
  const native = scenarios.map(replay);
  const {server,http,fs,ready} = listeningServer();
  const ignored = ESBoolean(), fallback = ESBoolean();
  const raw = ESString();
  const long = compareNumbers(raw.properties.length,ESNumber(1),'>');
  const url = selectValue(ignored, ESString('/PRIVATE'),
    open ? selectValue(fallback, ESString('/public'), raw) : ESString('/public')) as TESString;
  const {request,response,result} = http.deliverRequest(server,{method: ESString('GET'), url},ready);
  const outcomes: TExecutionContext[] = [];
  if (!open) {
    completed(result[0]);
    expect(result[0]).toBe(Undefined);
    expect(resolveBoolean(ignored,result[1].value.knowledge)).toBeUndefined();
    expect(effectPaths(result[1].value.effects,result[1].value.knowledge)).toHaveLength(2);
    outcomes.push(assumeInContext(result[1],ignored,true),assumeInContext(result[1],ignored,false));
  } else {
    expect(hasExecutionBoundary(result[0])).toBe(true);
    const stoppedLengths = [];
    for (const [done,context] of leaves(result)) {
      const {knowledge,effects} = context.value;
      const isPrivate = resolveBoolean(ignored,knowledge), isPublic = resolveBoolean(fallback,knowledge);
      if (isExecutionBoundary(done)) {
        expect([isPrivate,isPublic]).toEqual([false,false]);
        expect(done.kind).toBe('unsupported');
        expect(done.message).toMatch(/^String.indexOf open symbolic/);
        const isLong = resolveBoolean(long,knowledge);
        stoppedLengths.push(isLong);
        // Long open URLs stop while looking for '#'. Short ones cache the
        // parse, then stop at the percent probe in the handler itself.
        const parsed = getProperties(request,context)._parsedUrl;
        expect(resolveBoolean(ownPropertyPresence(request,"_parsedUrl",context),knowledge)).toBe(!isLong);
        if (isLong) expect(parsed).toBeUndefined();
        else {
          const pathname = getProperties(parsed as WithProperties,context).pathname;
          expect(withValue(pathname,context,(v,c)=>[v,c])[0]).toBe(raw);
        }
        const paths = effectPaths(effects,knowledge);
        expect(paths).toHaveLength(1);
        const calls = paths[0].events.filter(e=>e.kind==='call').map(e=>e.call.operation);
        expect(calls.slice(calls.indexOf('http.server.request'))).toEqual(['http.server.request']);
      } else {
        expect(done).toBe(Undefined);
        expect(isPrivate || (isPrivate===false && isPublic)).toBe(true);
        outcomes.push(context);
      }
    }
    expect(stoppedLengths.sort()).toEqual([false,true]);
  }
  expect(outcomes.map(c=>resolveBoolean(ignored,c.value.knowledge)).sort()).toEqual([false,true]);
  for (let after of outcomes) {
    const index = resolveBoolean(ignored,after.value.knowledge) ? 0 : 1;
    const selected = (value: Any) => withValue(value,after,(v,c)=>[v,c])[0];
    const parsed = selected(getProperties(request,after)._parsedUrl);
    expect(selected(getProperties(parsed as WithProperties,after).pathname)).toMatchObject({value:native[index].pathname});
    const paths = effectPaths(after.value.effects,after.value.knowledge);
    expect(paths).toHaveLength(1);
    const streams = paths[0].events.filter(event=>event.kind==='return'&&event.call.operation==='fs.createReadStream');
    expect(streams).toHaveLength(index);
    for (const event of streams) {
      if (event.kind !== 'return') throw new Error('expected stream');
      expect(event.call.args[0]).toMatchObject({value:'/app/site/index.html'});
      expect(getProperties(event.value as WithProperties,after).path).toMatchObject({value:'/app/site/index.html'});
      const stream = fs.deliverReadStream(event.value,after);
      completed(stream[0]);
      after = stream[1];
    }
    const finished = http.completeResponse(response,after);
    completed(finished[0]);
    after = finished[1];
    const inspected = http.inspectResponse(response,after);
    const headers = getProperties(selected(inspected.headers) as WithProperties,after);
    expect(selected(inspected.statusCode)).toMatchObject({value:native[index].status});
    expect(selected(inspected.body)).toMatchObject({value:native[index].body});
    for (const [name,value] of [['content-type',native[index].type],['content-length',native[index].length]]) {
      if (value===null) expect(headers[name]).toBeUndefined();
      else expect(selected(headers[name])).toMatchObject({value});
    }
    const timeline = effectPaths(after.value.effects,after.value.knowledge);
    expect(timeline).toHaveLength(1);
    const calls = timeline[0].events.filter(e=>e.kind==='call').map(e=>e.call.operation);
    const observed = ['fs.createReadStream','http.response.write','http.response.end','http.response.finish'];
    expect(calls.filter(operation=>observed.includes(operation))).toEqual(native[index].calls);
    expect(calls.slice(calls.indexOf('http.server.request'))).toEqual(index===0
      ? ['http.server.request','http.response.end','http.response.writeHead','http.response.finish']
      : ['http.server.request','http.response.getHeader','http.response.getHeader',
        'http.response.getHeader','http.response.getHeader','http.response.writeHead',
        'fs.createReadStream','fs.createReadStream.pipe','fs.pipe.data','http.response.write',
        'fs.pipe.end','http.response.end','http.response.finish']);
  }
});
