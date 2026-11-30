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
import { isThrownValue, WithProperties } from "../src/types";
import { effectPaths } from "../src/effects";
import { assertPinnedNode } from "./commonjs/oracle";

const packages = [["sirv-3.0.2", "sirv"], ["mrmime-2.0.1", "mrmime"],
  ["totalist-3.0.1", "totalist"], ["polka-url-1.0.0-next.29", "@polka/url"]];
let directory: string;
beforeEach(() => {
  directory = realpathSync(mkdtempSync(join(tmpdir(), "prophet-sirv-decode-uri-")));
  for (const [fixture, name] of packages) copySync(join(__dirname, "fixtures", fixture, "package"), join(directory, "node_modules", name));
  mkdirSync(join(directory, "site"));
  
});
afterEach(() => removeSync(directory));

// Complete package sources stay unchanged. The positive decoded hits distinguish
// actual decodeURI execution from sirv swallowing a missing-global ReferenceError.
for (const scenario of [
  { name: "ASCII encoded hit", url: "/%61.txt", file: "a.txt" },
  { name: "dev Unicode completes", url: "/%c3%a9.txt", file: "é.txt" },
  { name: "cached Unicode completes", url: "/%c3%a9.txt", file: "é.txt" },
  { name: "cached decomposed filename completes", url: "/%c3%a9.txt", file: "e\u0301.txt" },
  { name: "encoded slash keeps escape spelling", url: "/a%2fb.txt", file: "a%2fb.txt" },
  { name: "malformed escape retains original pathname", url: "/%GG.txt", file: "%GG.txt" },
  { name: "encoded percent decodes once", url: "/%2561.txt", file: "%61.txt" }
]) test(`unchanged sirv URI decoding ${scenario.name}`, () => {
  const expected="selected file\n";
  writeFileSync(join(directory, "site", scenario.file), expected);
  assertPinnedNode();
  // Native reference uses a Writable response adapter, real file streaming and
  // unchanged package code; no network or transport behavior is asserted.
  const native = spawnSync(process.env.PROPHET_NODE_BINARY || process.execPath,
    ["--no-global-search-paths", "-e", `const {Writable} = require('node:stream');
      const headers = {}; let body = ''; let status;
      const response = new Writable({write(chunk, encoding, done) { body += chunk; done(); }});
      response.getHeader = name => headers[name.toLowerCase()];
      response.setHeader = (name, value) => { headers[name.toLowerCase()] = String(value); };
      response.writeHead = (code, values) => { status = code;
        for (const name in values) response.setHeader(name, values[name]); };
      response.on('finish', () => process.stdout.write(JSON.stringify({status,body,
        type:headers['content-type'], length:headers['content-length'],
        encoding:headers['content-encoding'] || null})));
      require('sirv')('./site', {dev:${scenario.name === 'dev Unicode completes'}})({method:'GET',url:${JSON.stringify(scenario.url)},headers:{}}, response);`],
    { cwd: directory, encoding: "utf8", timeout: 10000, env: { ...process.env, NODE_OPTIONS: "", NODE_PATH: "" } });
  expect(native.error).toBeUndefined();
  expect(native.status).toBe(0);
  expect(native.stderr).toBe("");
  expect(JSON.parse(native.stdout)).toEqual({ status:200, body:expected,
    type:"text/plain", length:String(expected.length), encoding:null });
  const http = createHTTPModel();
  const processModel = createProcessModel({ cwd: "/app" });
  const path = createPosixPathModel({ process: processModel.process });
  const fs = createFileSystemModel({ root: fileSystemDirectory({ app: fileSystemDirectory({
    site: fileSystemDirectory({ [scenario.file]: fileSystemFile(expected, { mtimeMs: 1759500000000 }) })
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
  const [setup, started] = evaluateCode(`const handler = factory('./site', {dev:${scenario.name === 'dev Unicode completes'}});
    const server = http.createServer(handler); server.listen(0);`, setVariablesInScope(loaded, { factory, http: http.module }));
  expect(isThrownValue(setup)).toBe(false);
  expect(isForkedCompletion(setup)).toBe(false);
  expect(executionBoundaries(setup).map(boundary=>boundary.message)).toEqual([]);
  expect(hasExecutionBoundary(setup)).toBe(false);
  if(scenario.name === "cached Unicode completes" || scenario.name === "cached decomposed filename completes") {
    const records=Array.from(started.value.environments.values());
    const mime=records.find(record=>record.has("tmp") && record.has("idx"));
    expect(mime!.get("tmp")!.value).toMatchObject({value:scenario.file});
    expect(mime!.get("idx")!.value).toMatchObject({value:scenario.file.lastIndexOf('.')+1});
    const headers=records.find(record=>record.has("ctype"));
    expect(headers!.get("ctype")!.value).toMatchObject({value:"text/plain"});
    const cache=records.find(record=>record.has("FILES"));
    const files=getProperties(cache!.get("FILES")!.value as WithProperties,started);
    expect(Object.keys(files)).toEqual(['/é.txt']);
    expect(getProperties(files['/é.txt'] as WithProperties,started).abs).toMatchObject({value:'/app/site/'+scenario.file});
    expect(fs.createdReadStreams).toHaveLength(0);
    const histories=effectPaths(started.value.effects,started.value.knowledge);
    expect(histories).toHaveLength(1);
    expect(histories[0].events.filter(event=>event.kind==="call" && event.call.operation.startsWith("fs."))
      .map(event=>event.call.operation)).toEqual(["fs.readdirSync","fs.statSync","fs.Stats.isDirectory"]);
  }
  const server = started.value.scope.server;
  const [listened, ready] = http.completeListen(server, started);
  expect(hasExecutionBoundary(listened)).toBe(false);expect(isThrownValue(listened)).toBe(false);
  expect(isForkedCompletion(listened)).toBe(false);expect(listened).toBe(server);
  const request = http.deliverRequest(server, { method: ESString("GET"), url: ESString(scenario.url) }, ready);
  expect(isThrownValue(request.result[0])).toBe(false);expect(isForkedCompletion(request.result[0])).toBe(false);
  expect(executionBoundaries(request.result[0]).map(boundary => boundary.message)).toEqual([]);
  if(scenario.name === "dev Unicode completes") {
    const activation=Array.from(request.result[1].value.environments.values()).find(record=>record.has("pathname") && record.has("extns"));
    expect(activation!.get("pathname")!.value).toMatchObject({value:"/é.txt"});
  }
  expect(fs.createdReadStreams).toHaveLength(1);
  // Keep the native filesystem spelling even when the cached key is composed.
  if (scenario.name === "cached decomposed filename completes") {
    const histories = effectPaths(request.result[1].value.effects, request.result[1].value.knowledge);
    expect(histories).toHaveLength(1);
    const calls=histories[0].events.filter(event=>event.kind==='call' && event.call.operation==='fs.createReadStream');
    expect(calls).toHaveLength(1);
    expect(calls[0].call.args[0]).toMatchObject({value:'/app/site/e\u0301.txt'});
    expect(getProperties(fs.createdReadStreams[0],request.result[1]).path).toMatchObject({value:'/app/site/e\u0301.txt'});
  }
  const streamed = fs.deliverReadStream(fs.createdReadStreams[0], request.result[1]);
  expect(hasExecutionBoundary(streamed[0])).toBe(false);expect(isThrownValue(streamed[0])).toBe(false);
  expect(isForkedCompletion(streamed[0])).toBe(false);
  const completed = http.completeResponse(request.response, streamed[1]);
  expect(hasExecutionBoundary(completed[0])).toBe(false);expect(isThrownValue(completed[0])).toBe(false);
  expect(isForkedCompletion(completed[0])).toBe(false);
  const response = http.inspectResponse(request.response, completed[1]);
  expect(response.statusCode).toMatchObject({ value: 200 });
  expect(response.body).toMatchObject({ value: expected });
  const headers = getProperties(response.headers as WithProperties, completed[1]);
  expect(headers["content-type"]).toMatchObject({ value: "text/plain" });
  expect(headers["content-length"]).toMatchObject({ value: String(expected.length) });
  expect(headers["content-encoding"]).toBeUndefined();
});
