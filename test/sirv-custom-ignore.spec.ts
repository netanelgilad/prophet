import { createCommonJSLoader, createFileSystemModel, fileSystemDirectory, fileSystemFile,
  createHTTPModel, createPosixPathModel, evaluateCode, nodeInitialExecutionContext } from "../src";
import { ExecutionContext, setVariablesInScope } from "../src/execution-context/ExecutionContext";
import { createProcessModel } from "../src/node/process";
import { createLegacyURLModel } from "../src/node/url";
import { createOpaqueBuiltinModule } from "../src/node/opaque";
import { ESObject } from "../src/Object";
import { spawnSync } from "child_process";
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, statSync, realpathSync, writeFileSync } from "fs";
import { copySync, removeSync } from "fs-extra";
import { tmpdir } from "os";
import { join } from "path";
import { hasExecutionBoundary, isForkedCompletion } from "../src/execution-context/Completion";
import { getArrayElements } from "../src/execution-context/Heap";
import { isThrownValue, Undefined } from "../src/types";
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
import {analysisFailureContext} from "../src/execution-context/analysis-failure";
import {resolveBoolean} from "../src/symbolic";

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
for(const scenario of [{url:'/PRIVATE',status:404,body:''},{url:'/public',status:200,body:'fallback\n'}])test('unchanged sirv custom ignore reaches HTML compound-assignment frontier '+scenario.url,()=>{
 writeFileSync(join(directory,'site/index.html'),'fallback\n');assertPinnedNode();
 const native=spawnSync(process.env.PROPHET_NODE_BINARY||process.execPath,['--no-global-search-paths','-e',`const {Writable}=require('node:stream');let body='';const headers={};const response=new Writable({write(chunk,encoding,done){body+=chunk;done();}});response.statusCode=200;response.getHeader=name=>headers[name.toLowerCase()];response.setHeader=(name,value)=>{headers[name.toLowerCase()]=String(value);};response.writeHead=(code,values)=>{response.statusCode=code;for(const name in values)response.setHeader(name,values[name]);};response.on('finish',()=>process.stdout.write(JSON.stringify({status:response.statusCode,body})));require('sirv')('./site',{single:true,ignores:['^/private(?:/|$)']})({method:'GET',url:${JSON.stringify(scenario.url)},headers:{}},response);`],{cwd:directory,encoding:'utf8',timeout:10000,env:{...process.env,NODE_OPTIONS:'',NODE_PATH:''}});
 expect(native.error).toBeUndefined();expect(native.status).toBe(0);expect(native.stderr).toBe('');expect(JSON.parse(native.stdout)).toEqual({status:scenario.status,body:scenario.body});
 const {factory,loaded,http,fs}=prepare();
 let failure:any;try{evaluateCode(`const handler=factory('./site',{single:true,ignores:['^/private(?:/|$)']});const server=http.createServer(handler);server.listen(0);`,setVariablesInScope(loaded,{factory,http:http.module}));}catch(error){failure=error;}
 expect(failure).toBeDefined();expect(failure.message).toMatch(/Compound assignment is not yet supported/);
 const reached=analysisFailureContext(failure)!;expect(reached).toBeDefined();expect(reached.value.scope.ctype).toMatchObject({value:'text/html'});
 const factoryActivation=Array.from(reached.value.environments.values()).find(record=>record.has('ignores')&&record.has('isSPA'))!;
 const ignores=getArrayElements(factoryActivation.get('ignores')!.value as any,reached)!;expect(ignores).toHaveLength(3);
 expect((ignores[2] as any).regexpData).toEqual({originalSource:'^/private(?:/|$)',originalFlags:'i'});
 const paths=effectPaths(reached.value.effects,reached.value.knowledge);expect(paths).toHaveLength(1);expect(paths[0].events.filter(event=>event.kind==='call'&&event.call.operation.startsWith('fs.')).map(event=>event.call.operation)).toEqual(['fs.readdirSync','fs.statSync','fs.Stats.isDirectory']);
 expect(paths[0].events.filter(event=>event.kind==='call'&&event.call.operation.startsWith('http.'))).toHaveLength(0);expect(fs.createdReadStreams).toHaveLength(0);
 // Desired listen/request/stream/response completion remains pending P059's
 // shared compound assignment support. Native paths and filenames stay intact.

});
test('unchanged sirv malformed setup throws while original symbolic domain reaches valid-branch frontier',()=>{
 writeFileSync(join(directory,'site/index.html'),'fallback\n');assertPinnedNode();
 const native=spawnSync(process.env.PROPHET_NODE_BINARY||process.execPath,['--no-global-search-paths','-e',`try{require('sirv')('./site',{single:true,ignores:['[']});process.stdout.write('wrong');}catch(error){process.stdout.write(error.name);}`],{cwd:directory,encoding:'utf8',timeout:10000,env:{...process.env,NODE_OPTIONS:'',NODE_PATH:''}});expect(native.status).toBe(0);expect(native.stdout).toBe('SyntaxError');
 const {factory,loaded,fs}=prepare();const flag=ESBoolean();
 const source=`let created=false,caught='';try{const handler=factory('./site',{single:true,ignores:[flag?'^/private(?:/|$)':'[']});created=typeof handler==='function';}catch(error){caught=error.name;}const proof=flag?(created&&caught===''):(!created&&caught==='SyntaxError');const uncertain=created;`;
 let failure:any;try{evaluateCode(source,setVariablesInScope(loaded,{factory,flag}));}catch(error){failure=error;}
 expect(failure).toBeDefined();expect(failure.message).toMatch(/Compound assignment is not yet supported/);const reached=analysisFailureContext(failure)!;expect(resolveBoolean(flag,reached.value.knowledge)).toBe(true);expect(fs.createdReadStreams).toHaveLength(0);
 // The legacy += stop retains ONE frontier, not a completed symbolic join.
 // Independently replay the malformed witness within the original Boolean domain.
 const [done,context]=evaluateCode(source,setVariablesInScope(loaded,{factory,flag:ESBoolean(false)}));completed(done);expect(done).toBe(Undefined);expect(context.value.scope.proof).toMatchObject({value:true});expect(context.value.scope.caught).toMatchObject({value:'SyntaxError'});
 expect(effectPaths(context.value.effects,context.value.knowledge)[0].events.filter(event=>event.kind==='call'&&event.call.operation.startsWith('fs.'))).toHaveLength(0);
});
