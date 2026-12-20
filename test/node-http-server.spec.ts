import { execFileSync } from "child_process";
import { isResponseExtension } from "../src/node/response-properties";
import { isRequestExtension } from "../src/node/request-properties";
import { createCommonJSLoader, evaluateCode, isForkedCompletion, nodeInitialExecutionContext } from "../src";
import { ESBoolean } from "../src/boolean/ESBoolean";
import { resolveBoolean, selectValue, strictEquality } from "../src/symbolic";
import { effectPaths } from "../src/effects";
import { setVariablesInScope } from "../src/execution-context/ExecutionContext";
import { getProperties } from "../src/execution-context/Heap";
import { createHTTPModel } from "../src/node/http";
import { ESString, TESString } from "../src/string/String";
import { ESNumber, isESNumber, isESString, isThrownValue, WithProperties } from "../src/types";
import { assertPinnedNode, withModuleFixture } from "./commonjs/oracle";

// The North Star is this entire application, including builtin loading,
// callback registration, listening, and later request delivery. The reference
// loads these exact bytes as a CommonJS module; it never extracts or invokes
// the request callback itself.
const healthServerSource = `
  const http = require("node:http");
  const server = http.createServer(function(req, res) {
    if (req.method === "GET" && req.url === "/health") {
      res.statusCode = 200;
      res.end("ok");
    } else {
      res.statusCode = 404;
      res.end("Not found");
    }
  });
  server.listen(0, "127.0.0.1");
  module.exports = server;
`;

// Observers surround Node's real request dispatch without replacing http,
// createServer, listen, the application callback, or response.end. Listening on
// port zero isolates each case. Real network activity occurs only in this
// concrete reference process, never in Prophet's analysis below.
const nodeReference = `
  const http = require("node:http");
  const trace = [];
  let server;
  let observation;
  (async function() {
    try {
      server = require(process.argv[1]);
      const requestListenersAtLoad = server.listenerCount("request");
      trace.push({ kind: "module-loaded", listening: server.listening, noAddress: server.address() === null });
      server.on("close", function() {
        trace.push({ kind: "closed", listening: server.listening });
      });
      server.prependListener("request", function(req, res) {
        trace.push({ kind: "request", method: req.method, url: req.url });
        // Use on rather than once so duplicate finish events would be visible.
        res.on("finish", function() {
          trace.push({ kind: "finish", status: res.statusCode, writableFinished: res.writableFinished });
        });
      });
      server.on("request", function(_req, res) {
        trace.push({ kind: "handler-return", status: res.statusCode, writableEnded: res.writableEnded });
      });
      await new Promise(function(resolve, reject) {
        server.once("error", reject);
        server.once("listening", function() {
          trace.push({ kind: "listening", listening: server.listening });
          resolve();
        });
      });
      const response = await new Promise(function(resolve, reject) {
        const request = http.request({
          hostname: "127.0.0.1", port: server.address().port,
          method: process.argv[2], path: process.argv[3], agent: false
        }, function(response) {
          let body = "";
          response.setEncoding("utf8");
          response.on("data", function(chunk) { body += chunk; });
          response.on("error", reject);
          response.on("end", function() {
            trace.push({ kind: "client-end" });
            resolve({ status: response.statusCode, body: body });
          });
        });
        request.on("error", reject);
        request.end();
      });
      observation = { requestListenersAtLoad: requestListenersAtLoad, response: response, trace: trace };
    } finally {
      if (server) await new Promise(function(resolve) {
        server.close(resolve);
        server.closeAllConnections();
      });
    }
    process.stdout.write(JSON.stringify(observation));
  })().catch(function(error) { console.error(error); process.exitCode = 1; });
`;

interface ServerObservation {
  requestListenersAtLoad: number;
  response: { status: number; body: string };
  trace: object[];
}

function realServerObservation(method: string, path: string, source = healthServerSource): ServerObservation {
  assertPinnedNode();
  return withModuleFixture(source, filename => JSON.parse(execFileSync(
    process.env.PROPHET_NODE_BINARY || process.execPath,
    ["--no-global-search-paths", "-e", nodeReference, filename, method, path],
    {
      encoding: "utf8", timeout: 10000,
      env: { ...process.env, NODE_OPTIONS: "", NODE_PATH: "" }, stdio: ["ignore", "pipe", "pipe"]
    }
  )));
}

function modeledServer(method: TESString, url: TESString, source = healthServerSource) {
  const model = createHTTPModel();
  const filename = "/app/health-server.cjs";
  const [server, loaded] = createCommonJSLoader({ [filename]: source },
    { builtins: { http: model.module } }).load(filename, nodeInitialExecutionContext);
  expect(isThrownValue(server)).toBe(false);
  expect(isForkedCompletion(server)).toBe(false);
  expect(getProperties(server as WithProperties, loaded).listening).toMatchObject({ value: false });
  // Loading the application performs registration/listen, never request work.
  expect(effectPaths(loaded.value.effects!)[0].events.some(event => event.call.operation === "http.server.request")).toBe(false);
  const [listened, ready] = model.completeListen(server, loaded);
  expect(listened).toBe(server);
  expect(getProperties(server as WithProperties, ready).listening).toMatchObject({ value: true });
  const delivery = model.deliverRequest(server, { method, url }, ready);
  const [completion, handled] = delivery.result;
  expect(isThrownValue(completion)).toBe(false);
  expect(isForkedCompletion(completion)).toBe(false);
  expect(completion).toMatchObject({ type: "undefined" });
  expect(getProperties(delivery.response, handled).writableEnded).toMatchObject({ value: true });
  for (const path of effectPaths(handled.value.effects!)) {
    expect(path.events.filter(event => event.kind === "call" && event.call.operation === "http.response.end"))
      .toHaveLength(1);
    expect(path.events.filter(event => event.kind === "call" && event.call.operation === "http.response.finish"))
      .toHaveLength(0);
  }
  const [finished, context] = model.completeResponse(delivery.response, handled);
  expect(finished).toBe(delivery.response);
  for (const path of effectPaths(context.value.effects!)) {
    expect(path.events.filter(event => event.kind === "call" && event.call.operation === "http.response.finish"))
      .toHaveLength(1);
  }
  return { model, server, request: delivery.request, response: delivery.response, context,
    wire: model.inspectResponse(delivery.response, context) };
}

describe("Node HTTP North Star: complete application on pinned Node", () => {
  beforeAll(assertPinnedNode);

  const cases: Array<[string, string, number, string]> = [
    ["GET", "/health", 200, "ok"],
    ["POST", "/health", 404, "Not found"],
    ["GET", "/missing", 404, "Not found"],
    ["GET", "/health?probe=1", 404, "Not found"],
    // The callback supplies "Not found", but Node suppresses an HTTP HEAD body.
    ["HEAD", "/health", 404, ""]
  ];
  for (const [method, path, status, body] of cases) {
    test(`${method} ${path} dispatches after listening and finishes exactly one ${status} response`, () => {
      const actual = realServerObservation(method, path);
      expect(actual).toEqual({
        requestListenersAtLoad: 1,
        response: { status, body },
        trace: [
          { kind: "module-loaded", listening: false, noAddress: true },
          { kind: "listening", listening: true },
          { kind: "request", method, url: path },
          { kind: "handler-return", status, writableEnded: true },
          { kind: "finish", status, writableFinished: true },
          { kind: "client-end" },
          { kind: "closed", listening: false }
        ]
      });
      const { wire } = modeledServer(ESString(method), ESString(path));
      if (!isESNumber(wire.statusCode) || !isESString(wire.body)) throw new Error("Expected concrete response");
      expect({ status: wire.statusCode.value, body: wire.body.value }).toEqual(actual.response);
    });
  }
});

test("the entire HTTP app proves its routing and wire response for unknown method and URL", () => {
  // These strings are unrestricted, not a finite list of request fixtures.
  // The host boundary supplies a parsed request after successful listening and
  // later successful response completion; no actual socket is opened here.
  const method = ESString(), url = ESString();
  const { context, wire, response } = modeledServer(method, url);
  const [completion, proved] = evaluateCode(`
    const healthy = method === "GET" && url === "/health";
    const statusCorrect = healthy ? status === 200 : status === 404;
    const bodyCorrect = method === "HEAD" ? body === ""
      : healthy ? body === "ok" : body === "Not found";
    const ended = response.writableEnded;
    const uncertainStatus = status === 200;
    const uncertainBody = body === "ok";
  `, setVariablesInScope(context, {
    method, url, status: wire.statusCode, body: wire.body, response
  }));
  expect(isThrownValue(completion)).toBe(false);
  expect(isForkedCompletion(completion)).toBe(false);
  for (const name of ["statusCorrect", "bodyCorrect", "ended"]) {
    expect(proved.value.scope[name]).toMatchObject({ value: true });
  }
  for (const name of ["healthy", "uncertainStatus", "uncertainBody"]) {
    expect(proved.value.scope[name]).toMatchObject({ value: undefined });
  }
});

test("a shared URL and method choice dispatches once per path and retains listener mutations", () => {
  assertPinnedNode();
  const source = `
    const server = require('node:http').createServer(function(req,res) {
      if (req.url === '/probe') req.url = '/changed';
      res.statusCode = req.method === 'HEAD' && req.url === '/changed' ? 202 :
        req.method === 'GET' && req.url === '/read' ? 200 : 409;
      res.end(req.url);
    });
    server.listen(0, '127.0.0.1');
    module.exports = server;
  `;
  const flag = ESBoolean();
  const method = selectValue(flag,ESString('HEAD'),ESString('GET')) as TESString;
  const url = selectValue(flag,ESString('/probe'),ESString('/read')) as TESString;
  const { request, response, context, wire } = modeledServer(method,url,source);
  const paths = effectPaths(context.value.effects,context.value.knowledge);
  expect(paths.map(path=>resolveBoolean(flag,path.knowledge)).sort()).toEqual([false,true]);
  for (const path of paths) {
    const head = resolveBoolean(flag,path.knowledge);
    const observed = realServerObservation(head ? 'HEAD' : 'GET',head ? '/probe' : '/read',source);
    expect(observed.response).toEqual(head ? {status:202,body:''} : {status:200,body:'/read'});
    const dispatches = path.events.filter(e=>e.kind==='call' && e.call.operation==='http.server.request');
    expect(dispatches).toHaveLength(1);
    expect(dispatches[0].call.args[1]).toBe(request);
    expect(dispatches[0].call.args[2]).toBe(response);
    const current = getProperties(request,context).url;
    expect(resolveBoolean(strictEquality(current,ESString(head?'/changed':'/read'),path.knowledge),path.knowledge)).toBe(true);
    expect(resolveBoolean(strictEquality(wire.body,ESString(observed.response.body),path.knowledge),path.knowledge)).toBe(true);
    expect(resolveBoolean(strictEquality(wire.statusCode,ESNumber(observed.response.status),path.knowledge),path.knowledge)).toBe(true);
  }
});

test("parsed requests preserve conditional application properties and values", () => {
  const source = `
    const server = require("http").createServer(function(req,res) {
      const alias = req;
      const absent = !("requestLabel" in req) && req.requestLabel === undefined;
      if (req.url === "/attach") alias.requestLabel = { id: req.url };
      const present = "requestLabel" in req;
      const correct = req.url === "/attach" ?
        present && req.requestLabel.id === "/attach" : !present;
      res.end(absent && correct ? "ok" : "wrong");
    });
    server.listen(0,"127.0.0.1");
    module.exports = server;
  `;
  for (const url of ["/attach","/skip"]) {
    expect(realServerObservation("GET", url, source).response.body).toBe("ok");
  }
  const flag = ESBoolean();
  const url = selectValue(flag, ESString("/attach"), ESString("/skip")) as TESString;
  const result = modeledServer(ESString("GET"), url, source);
  expect(result.wire.body).toMatchObject({value:"ok"});
});

test("a fresh parsed request acquires a URL cache key only on the branch that writes it", () => {
  const source = `
    const server = require("http").createServer(function(req,res) {
      const absent = !("_parsedUrl" in req) && req._parsedUrl === undefined;
      if (req.url === "/cache") req._parsedUrl = undefined;
      const present = "_parsedUrl" in req;
      const correct = req.url === "/cache" ? present : !present;
      res.end(absent && correct && req._parsedUrl === undefined ? "ok" : "wrong");
    });
    server.listen(0,"127.0.0.1");
    module.exports = server;
  `;
  for (const url of ["/cache","/skip"]) {
    expect(realServerObservation("GET", url, source).response.body).toBe("ok");
  }
  const url = selectValue(ESBoolean(), ESString("/cache"), ESString("/skip")) as TESString;
  expect(modeledServer(ESString("GET"), url, source).wire.body).toMatchObject({value:"ok"});
});

test("native parsed request names stay outside the application property domain", () => {
  const source = `
    const server = require("http").createServer(function(req,res) {
      const names = new Set();
      for (let obj=req; obj; obj=Object.getPrototypeOf(obj)) {
        for (const name of Object.getOwnPropertyNames(obj)) names.add(name);
      }
      res.end(JSON.stringify([...names].sort()));
    });
    server.listen(0,"127.0.0.1");
    module.exports = server;
  `;
  const names: string[] = JSON.parse(realServerObservation("GET", "/", source).response.body);
  expect(names).toEqual(expect.arrayContaining(["socket","rawHeaders","pipe","on","setTimeout","constructor"]));
  for (const name of names) expect(isRequestExtension(name)).toBe(false);
  expect(isRequestExtension("visitorTag")).toBe(true);
});

test("real response delivery shares the HTTP export and branch-specific application properties",()=>{
  const source=`
    const http=require("http"),R=require("node:http").ServerResponse;
    const server=http.createServer(function(req,res){
      const alias=res;
      const identity=R===http.ServerResponse&&Object.getPrototypeOf(res)===R.prototype&&
        res.constructor===R&&res instanceof R&&!("visitorTag" in res)&&res.visitorTag===undefined;
      if(req.url==="/assign")alias.visitorTag=req.url;
      const valid=req.url==="/assign" ? res.visitorTag==="/assign" : !("visitorTag" in res);
      res.end(identity&&valid&&res.statusCode===200&&!res.writableEnded?"ok":"wrong");
    });
    server.listen(0,"127.0.0.1");
    module.exports=server;
  `;
  for(const path of ["/assign","/skip"])expect(realServerObservation("GET",path,source).response.body).toBe("ok");
  const url=selectValue(ESBoolean(),ESString("/assign"),ESString("/skip")) as TESString;
  expect(modeledServer(ESString("GET"),url,source).wire.body).toMatchObject({value:"ok"});
});

test("native response fields and inherited hooks stay outside the application key domain",()=>{
  const source=`
    const server=require("http").createServer(function(req,res){
      const names=new Set();
      for(let obj=res;obj;obj=Object.getPrototypeOf(obj)){
        for(const name of Object.getOwnPropertyNames(obj))names.add(name);
      }
      res.end(JSON.stringify([...names].sort()));
    });
    server.listen(0,"127.0.0.1");
    module.exports=server;
  `;
  const names:string[]=JSON.parse(realServerObservation("GET","/",source).response.body);
  expect(names).toEqual(expect.arrayContaining(["socket","connection","headersSent","writeHead","req","on","constructor"]));
  expect(names.filter(isResponseExtension)).toEqual([]);
  expect(isResponseExtension("visitorTag")).toBe(true);
});
