import { createCommonJSLoader, createFileSystemModel, fileSystemDirectory, fileSystemFile,
  createHTTPModel, createPosixPathModel, evaluateCode, nodeInitialExecutionContext } from "../src";
import { ExecutionContext, setVariablesInScope } from "../src/execution-context/ExecutionContext";
import { createProcessModel } from "../src/node/process";
import { createLegacyURLModel } from "../src/node/url";
import { createOpaqueBuiltinModule } from "../src/node/opaque";
import { ESObject } from "../src/Object";
import { ESString } from "../src/string/String";
import { spawnSync } from "child_process";
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, statSync, realpathSync, writeFileSync } from "fs";
import { copySync, removeSync } from "fs-extra";
import { tmpdir } from "os";
import { join } from "path";
import { executionBoundaries, hasExecutionBoundary, isForkedCompletion } from "../src/execution-context/Completion";
import { getProperties } from "../src/execution-context/Heap";
import { isThrownValue, Undefined, WithProperties } from "../src/types";
import { effectPaths } from "../src/effects";
import { assertPinnedNode } from "./commonjs/oracle";

const packages = [["sirv-3.0.2", "sirv"], ["mrmime-2.0.1", "mrmime"],
  ["totalist-3.0.1", "totalist"], ["polka-url-1.0.0-next.29", "@polka/url"]];
let directory: string;
beforeEach(() => {
  directory = realpathSync(mkdtempSync(join(tmpdir(), "prophet-sirv-custom-ignore-")));
  for (const [fixture, name] of packages) copySync(join(__dirname, "fixtures", fixture, "package"), join(directory, "node_modules", name));
  mkdirSync(join(directory, "site"));
  
});
afterEach(() => removeSync(directory));

import {ESBoolean} from "../src/boolean/ESBoolean";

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
for(const scenario of [{url:'/PRIVATE',status:404,body:''},{url:'/public',status:200,body:'fallback\n'}])test('unchanged sirv custom ignore '+scenario.url,()=>{
 writeFileSync(join(directory,'site/index.html'),'fallback\n');assertPinnedNode();
 const native=spawnSync(process.env.PROPHET_NODE_BINARY||process.execPath,['--no-global-search-paths','-e',`const {Writable}=require('node:stream');let body='';const headers={};const response=new Writable({write(chunk,encoding,done){body+=chunk;done();}});response.statusCode=200;response.getHeader=name=>headers[name.toLowerCase()];response.setHeader=(name,value)=>{headers[name.toLowerCase()]=String(value);};response.writeHead=(code,values)=>{response.statusCode=code;for(const name in values)response.setHeader(name,values[name]);};response.on('finish',()=>process.stdout.write(JSON.stringify({status:response.statusCode,body,type:headers['content-type']||null,length:headers['content-length']||null})));require('sirv')('./site',{single:true,ignores:['^/private(?:/|$)']})({method:'GET',url:${JSON.stringify(scenario.url)},headers:{}},response);`],{cwd:directory,encoding:'utf8',timeout:10000,env:{...process.env,NODE_OPTIONS:'',NODE_PATH:''}});
 expect(native.error).toBeUndefined();expect(native.status).toBe(0);expect(native.stderr).toBe('');expect(JSON.parse(native.stdout)).toEqual({status:scenario.status,body:scenario.body,type:scenario.status===200?'text/html;charset=utf-8':null,length:scenario.status===200?'9':null});
 const {factory,loaded,http,fs}=prepare();const [setup,started]=evaluateCode(`const handler=factory('./site',{single:true,ignores:['^/private(?:/|$)']});const server=http.createServer(handler);server.listen(0);`,setVariablesInScope(loaded,{factory,http:http.module}));completed(setup);expect(setup).toBe(Undefined);
 const setupPaths=effectPaths(started.value.effects,started.value.knowledge);expect(setupPaths).toHaveLength(1);expect(setupPaths[0].events.filter(event=>event.kind==='call'&&event.call.operation.startsWith('fs.')).map(event=>event.call.operation)).toEqual(['fs.readdirSync','fs.statSync','fs.Stats.isDirectory']);expect(fs.createdReadStreams).toHaveLength(0);
 const records=Array.from(started.value.environments.values());const headerRecord=records.find(record=>record.has('ctype'));
 expect(headerRecord!.get('ctype')!.value).toMatchObject({value:'text/html;charset=utf-8'});
 const cache=records.find(record=>record.has('FILES'));const cached=getProperties(cache!.get('FILES')!.value as WithProperties,started);
 expect(Object.keys(cached)).toEqual(['/index.html']);const entry=getProperties(cached['/index.html'] as WithProperties,started);
 expect(entry.abs).toMatchObject({value:'/app/site/index.html'});expect(getProperties(entry.headers as WithProperties,started)['Content-Type']).toMatchObject({value:'text/html;charset=utf-8'});
 const server=started.value.scope.server;const [listened,ready]=http.completeListen(server,started);completed(listened);expect(listened).toBe(server);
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
