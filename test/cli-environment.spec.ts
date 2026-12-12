import { spawnSync } from "child_process";
import { createHash } from "crypto";
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, symlinkSync, writeFileSync } from "fs";
import { copySync, removeSync } from "fs-extra";
import { tmpdir } from "os";
import { join, resolve } from "path";
import { effectPaths, isExecutionBoundary, isForkedCompletion } from "../src";
import { assertPinnedNode } from "./commonjs/oracle";
import { runFile } from "../src/cli/runtime";
import { BranchResult } from "../src/execution-context/branches";
import { getProperties } from "../src/execution-context/Heap";
import { ESString, TESString } from "../src/string/String";
import { assume, resolveBoolean, strictEquality } from "../src/symbolic";
import { ESNumber, isESString, isThrownValue, TESBoolean, WithProperties } from "../src/types";

let directory: string;
beforeEach(() => { directory = mkdtempSync(join(tmpdir(), "prophet-environment-scenarios-")); });
afterEach(() => { removeSync(directory); });
const picoFixture = resolve(__dirname, "fixtures/pico-static-server-3.0.3");
const picoEntry = join(picoFixture, "package/examples/pico-http-server.js");

function writeEnvironment(environment: object): string {
  const filename = join(directory, "environment.json");
  writeFileSync(filename, JSON.stringify(environment));
  return filename;
}
function run(source: string, environment: object, maxEvents = 1) {
  writeFileSync(join(directory, "entry.cjs"), source);
  const options = { script: "entry.cjs", args: [], runtime: "node@24.21.0" as "node@24.21.0",
    maxSteps: 100000, maxEvents, environment: writeEnvironment(environment) };
  return runFile(options, directory);
}
function leaves(result: BranchResult): BranchResult[] {
  return isForkedCompletion(result[0])
    ? leaves(result[0].consequent).concat(leaves(result[0].alternate)) : [result];
}
function flatten<T>(values: T[][]): T[] { return ([] as T[]).concat(...values); }
function outcomes(result: { completion?: any; current: any }): BranchResult[] {
  expect(result.completion).toBeDefined();
  return leaves([result.completion!, result.current]);
}
function isArmedFailure([value]: BranchResult) {
  return isThrownValue(value) && isESString(value.value) && value.value.value === "armed failure";
}
// Transport inspection only: this does not implement snapshot resumption.
function decodeGraph(graph: any): any {
  const objects = new Map<string, any>();
  for (const node of graph.nodes) objects.set(node.id, node.kind === "map" ? new Map() :
    node.kind === "array" ? new Array(node.length) : node.kind === "execution-context"
      ? { type: "ExecutionContext", value: Object.create(null) } : Object.create(null));
  function decode(value: any): any {
    if (!value || typeof value !== "object") return value;
    if (value.ref !== undefined) {
      if (!objects.has(value.ref)) throw new Error("Dangling graph reference");
      return objects.get(value.ref);
    }
    switch (value.primitive) {
      case "undefined": return undefined;
      case "NaN": return NaN;
      case "Infinity": return Infinity;
      case "-Infinity": return -Infinity;
      case "-0": return -0;
      default: throw new Error("Unknown graph primitive");
    }
  }
  for (const node of graph.nodes) {
    const target = objects.get(node.id);
    for (const [key, value] of node.entries || []) {
      if (node.kind === "map") target.set(decode(key), decode(value));
      else (node.kind === "execution-context" ? target.value : target)[key] = decode(value);
    }
  }
  const roots: any = {};
  for (const [key, value] of Object.entries(graph.roots)) roots[key] = decode(value);
  return roots;
}
function cli(script: string, environment: object, maxEvents = 1, args: string[] = []) {
  const filename = writeEnvironment(environment);
  const child = spawnSync(process.env.PROPHET_NODE_BINARY || process.execPath,
    [resolve("bin/prophet.js"), "--environment", filename, "--max-events", String(maxEvents), "--", script, ...args],
    { encoding: "utf8", timeout: 30000, maxBuffer: 32 * 1024 * 1024,
      env: { ...process.env, NODE_OPTIONS: "", NODE_PATH: "" } });
  expect(child.error).toBeUndefined();
  expect(child.status).toBe(0);
  expect(child.stderr).toBe("");
  const graph = JSON.parse(child.stdout);
  expect(Object.keys(graph).sort()).toEqual(["nodes", "roots"]);
  return { roots: decodeGraph(graph), filename };
}
const concreteRequest = (url: string, descriptorAvailable = true) => ({ version: 1,
  filesystem: { descriptorAvailable }, http: { requests: { method: "GET", url } } });

for (const [url, status] of [["/otherfile.html", 200], ["/", 200], ["/absent.html", 404]] as Array<[string, number]>) {
  test(`real CLI supplies ${url} to unchanged pico and preserves waiting/bind failures`, () => {
    const { roots } = cli(picoEntry, concreteRequest(url));
    const all = outcomes(roots);
    expect(all.some(([value]) => isThrownValue(value))).toBe(true);
    const calls = flatten(all.map(([, context]) => effectPaths(context.value.effects, context.value.knowledge)
      .map(path => path.events.filter(event => event.kind === "call"))));
    const responding = calls.filter(path => path.some(event => event.call.operation === "http.response.writeHead"));
    expect(responding.length).toBeGreaterThan(0);
    for (const path of responding) {
      expect(path.filter(event => event.call.operation === "http.response.writeHead")
        .map(event => event.call.args[0])).toMatchObject([{ value: status }]);
      expect(path.filter(event => event.call.operation === "http.server.request")).toHaveLength(1);
      expect(path.some(event => event.call.operation === "http.response.end")).toBe(true);
      // End is an application call, not a delivered/finished transport outcome.
      expect(path.some(event => event.call.operation === "http.response.finish")).toBe(false);
      expect(path.some(event => event.call.operation === "fs.readFileSync")).toBe(status === 200);
    }
    if (status === 200) {
      const filename = url === "/" ? "defaultfile.html" : "otherfile.html";
      const expected = Array.from(readFileSync(join(picoFixture, "package/examples/static", filename)));
      let checkedBodies = 0;
      for (const [, context] of all) for (const path of effectPaths(context.value.effects, context.value.knowledge)) {
        for (const event of path.events.filter(event => event.kind === "call" && event.call.operation === "http.response.write")) {
          const properties = getProperties(event.call.args[0] as WithProperties, context);
          expect(expected.map((_byte, index) => (properties[String(index)] as { value: number }).value)).toEqual(expected);
          checkedBodies++;
        }
      }
      expect(checkedBodies).toBeGreaterThan(0);
    }
    expect(calls.some(path => path.some(event => event.call.operation === "http.server.listening") &&
      !path.some(event => event.call.operation === "http.server.request"))).toBe(true);
    for (const path of calls.filter(path => path.some(event => event.call.operation === "http.server.error"))) {
      expect(path.some(event => event.call.operation === "http.server.request")).toBe(false);
    }
  }, 40000);
}

test("real CLI explores finite method and URL choices through unchanged pico", () => {
  const { roots } = cli(picoEntry, { version: 1, filesystem: { descriptorAvailable: true },
    http: { requests: {
      method: { select: { condition: { symbolic: "boolean" }, then: "GET", else: "POST" } },
      url: { select: { condition: { symbolic: "boolean" }, then: "/otherfile.html", else: "/absent.html" } }
    } } });
  const statuses = new Set<number>();
  for (const [, context] of outcomes(roots)) for (const path of effectPaths(context.value.effects, context.value.knowledge)) {
    const request = path.events.find(event => event.kind === "call" && event.call.operation === "http.server.request");
    const response = path.events.find(event => event.kind === "call" && event.call.operation === "http.response.writeHead");
    if (!response) continue;
    expect(request).toBeDefined();
    const status = (response.call.args[0] as { value: number }).value;
    statuses.add(status);
    const properties = getProperties(request!.call.args[1] as WithProperties, context);
    expect(resolveBoolean(strictEquality(properties.method, ESString(status === 405 ? "POST" : "GET"), path.knowledge), path.knowledge)).toBe(true);
    if (status !== 405) {
      expect(resolveBoolean(strictEquality(properties.url, ESString(status === 200 ? "/otherfile.html" : "/absent.html"), path.knowledge), path.knowledge)).toBe(true);
    }
  }
  expect(statuses).toEqual(new Set([200, 404, 405]));
}, 40000);

test("real CLI keeps unchanged pico's missing-index ENOENT as an uncaught program throw without a fabricated response", () => {
  copySync(join(picoFixture, "package"), join(directory, "package"));
  mkdirSync(join(directory, "package/examples/static/empty"));
  const manifest = JSON.parse(readFileSync(join(picoFixture, "integrity.json"), "utf8"));
  for (const [filename, hash] of Object.entries(manifest.sha256)) {
    expect(createHash("sha256").update(readFileSync(join(directory, filename))).digest("hex")).toBe(hash);
  }
  const { roots } = cli(join(directory, "package/examples/pico-http-server.js"), concreteRequest("/empty/"));
  const missing = outcomes(roots).filter(([value, context]) => isThrownValue(value) &&
    isESString(getProperties(value.value as WithProperties, context).code) &&
    (getProperties(value.value as WithProperties, context).code as { value: string }).value === "ENOENT");
  expect(missing.length).toBeGreaterThan(0);
  for (const [value, context] of missing) {
    expect(isExecutionBoundary(value)).toBe(false);
    for (const path of effectPaths(context.value.effects, context.value.knowledge)) {
      expect(path.events.some(event => event.kind === "throw" && event.call.operation === "fs.readFileSync")).toBe(true);
      expect(path.events.some(event => event.call.operation.startsWith("http.response."))).toBe(false);
    }
  }
}, 40000);

test("real CLI descriptor exhaustion retains pico's EMFILE without inventing EACCES or a response", () => {
  const { roots } = cli(picoEntry, concreteRequest("/otherfile.html", false));
  const requests = outcomes(roots).filter(([, context]) => effectPaths(context.value.effects, context.value.knowledge)
    .some(path => path.events.some(event => event.call.operation === "http.server.request")));
  expect(requests.length).toBeGreaterThan(0);
  for (const [value, context] of requests) {
    expect(isThrownValue(value)).toBe(true);
    if (!isThrownValue(value)) throw new Error("Expected EMFILE completion");
    expect(getProperties(value.value as WithProperties, context).code).toMatchObject({ value: "EMFILE" });
    expect(effectPaths(context.value.effects, context.value.knowledge).every(path =>
      !path.events.some(event => event.call.operation.startsWith("http.response.")))).toBe(true);
  }
}, 40000);

test("initial and current CLI graphs retain unused shared values, aliases, provenance and request template without arrivals", () => {
  const script = join(directory, "entry.cjs");
  writeFileSync(script, "module.exports = true;");
  const { roots, filename } = cli(script, { version: 1,
    values: { alias: { ref: "unused" }, unused: { symbolic: "boolean" } },
    filesystem: { descriptorAvailable: { ref: "unused" } },
    http: { requests: { method: "GET", url: "/never-delivered" } } }, 0);
  const initial = roots.initial.value.global.hostSlots["node.environment"];
  expect(initial).toBe(roots.current.value.global.hostSlots["node.environment"]);
  expect(initial.values).toBeInstanceOf(Map);
  expect(initial.values.size).toBe(2);
  expect(initial.values.get("alias")).toBe(initial.values.get("unused"));
  expect(initial.requests).toMatchObject({ method: { kind: "literal", value: "GET" },
    url: { kind: "literal", value: "/never-delivered" } });
  expect(initial.provenance).toEqual({ path: filename, version: 1,
    sha256: createHash("sha256").update(readFileSync(filename)).digest("hex") });
  expect(roots.initial.value.global.hostSlots["node.fs"].properties.fileDescriptorsAvailable)
    .toBe(initial.values.get("unused"));
  expect(effectPaths(roots.current.value.effects).every(path =>
    !path.events.some(event => event.call.operation === "http.server.request"))).toBe(true);
}, 40000);

test("one shared Boolean correlates filesystem resource failure with a request URL choice", () => {
  writeFileSync(join(directory, "data.txt"), "contents");
  const result = run(`const fs = require('fs'); require('http').createServer(function(req, res) {
    if (req.url === '/read') { try { fs.readFileSync(__dirname + '/data.txt'); console.log('read'); }
      catch (error) { console.log(error.code); } }
    else console.log('skip'); res.end();
  }).listen(8080);`, { version: 1, values: { available: { symbolic: "boolean" } },
    filesystem: { descriptorAvailable: { ref: "available" } },
    http: { requests: { method: "GET", url: { select: {
      condition: { ref: "available" }, then: "/skip", else: "/read" } } } } });
  expect(result.status).toBe("evaluated");
  const shared = (result.initial.value.global.hostSlots!["node.environment"] as any).values.get("available") as TESBoolean;
  const logs: string[][] = [];
  for (const [, context] of outcomes(result)) for (const path of effectPaths(context.value.effects, context.value.knowledge)) {
    const messages = path.events.filter(event => event.kind === "call" && event.call.operation === "console.log")
      .map(event => (event.call.args[0] as { value: string }).value);
    logs.push(messages);
    if (messages.includes("skip")) expect(resolveBoolean(shared, path.knowledge)).toBe(true);
    if (messages.includes("EMFILE")) expect(resolveBoolean(shared, path.knowledge)).toBe(false);
  }
  expect(logs).toEqual(expect.arrayContaining([["skip"], ["EMFILE"]]));
  expect(logs.some(path => path.includes("read"))).toBe(false);
});

const armedSource = `let armed = false; require('http').createServer(function(req, res) {
  if (req.url === '/fire' && armed) throw 'armed failure';
  if (req.url === '/arm') armed = true;
  res.end('ok');
}).listen(8080);`;
const finiteURL = { select: { condition: { symbolic: "boolean" }, then: "/arm", else: "/fire" } };

test("fresh per-arrival finite choices reach a second-only armed failure while preserving shorter histories", () => {
  const environment = { version: 1, http: { requests: { method: "GET", url: finiteURL } } };
  const one = run(armedSource, environment, 1), two = run(armedSource, environment, 2);
  expect(one.status).toBe("evaluated"); expect(two.status).toBe("evaluated");
  expect(outcomes(one).some(isArmedFailure)).toBe(false);
  const fired = outcomes(two).filter(isArmedFailure);
  expect(fired.length).toBeGreaterThan(0);
  for (const [, context] of fired) for (const path of effectPaths(context.value.effects, context.value.knowledge)) {
    const requests = path.events.filter(event => event.kind === "call" && event.call.operation === "http.server.request");
    expect(requests).toHaveLength(2);
    for (const [index, url] of ["/arm", "/fire"].entries()) {
      const request = requests[index].call.args[1] as WithProperties;
      expect(resolveBoolean(strictEquality(getProperties(request, context).url, ESString(url), path.knowledge), path.knowledge)).toBe(true);
    }
  }
  const counts = flatten(outcomes(two).map(([, context]) => effectPaths(context.value.effects, context.value.knowledge)
    .map(path => path.events.filter(event => event.kind === "call" && event.call.operation === "http.server.request").length)));
  expect(counts).toEqual(expect.arrayContaining([0, 1, 2]));
  expect(counts.every(count => count <= 2)).toBe(true);
});

test("a shared named URL cannot fabricate an arm-then-fire sequence across two arrivals", () => {
  const result = run(armedSource, { version: 1, values: { url: finiteURL },
    http: { requests: { method: "GET", url: { ref: "url" } } } }, 2);
  expect(result.status).toBe("evaluated");
  expect(outcomes(result).some(isArmedFailure)).toBe(false);
  let repeated = 0;
  for (const [, context] of outcomes(result)) for (const path of effectPaths(context.value.effects, context.value.knowledge)) {
    const requests = path.events.filter(event => event.kind === "call" && event.call.operation === "http.server.request");
    if (requests.length !== 2) continue;
    repeated++;
    const first = getProperties(requests[0].call.args[1] as WithProperties, context).url;
    const second = getProperties(requests[1].call.args[1] as WithProperties, context).url;
    expect(first).toBe(second);
  }
  expect(repeated).toBeGreaterThan(0);
});

test("the same template reaches each eligible server and later arrivals honor listener replacement", () => {
  const result = run(`const http = require('http');
    http.createServer(function() { throw 'unbound'; });
    const first = http.createServer(function once(req, res) {
      if (req.url !== '/declared' || req.headers['x-fixture'] !== 'shared-domain') throw 'wrong first input'; console.log('first'); first.off('request', once);
      first.on('request', function(req, res) { if (req.url !== '/declared' || req.headers['x-fixture'] !== 'shared-domain') throw 'wrong replacement input'; console.log('replacement'); res.end(); });
      res.end();
    }); first.listen(8080);
    http.createServer(function(req, res) { if (req.url !== '/declared' || req.headers['x-fixture'] !== 'shared-domain') throw 'wrong second input'; console.log('second'); res.end(); }).listen(8081);
  `, { version: 1, http: { requests: { method: "GET", url: "/declared", headers: { "x-fixture": "shared-domain" } } } }, 2);
  expect(result.status).toBe("evaluated");
  const histories: string[][] = [];
  for (const [value, context] of outcomes(result)) {
    expect(isThrownValue(value) && isESString(value.value)).toBe(false);
    for (const path of effectPaths(context.value.effects, context.value.knowledge)) {
      const logs = path.events.filter(event => event.kind === "call" && event.call.operation === "console.log");
      histories.push(logs.map(event => (event.call.args[0] as { value: string }).value));
    }
  }
  expect(histories).toEqual(expect.arrayContaining([[], ["first"], ["second"], ["first", "replacement"], ["first", "second"], ["second", "first"]]));
  expect(histories.some(path => path.join() === "first,first")).toBe(false);
});

test("unknown request strings retain reached unsupported siblings alongside completed histories", () => {
  const result = run(`require('http').createServer(function(req, res) {
    if (req.url === '/unsupported') require('https').request('x'); res.end('ok');
  }).listen(8080);`, { version: 1, http: { requests: { method: "GET", url: { symbolic: "string" } } } }, 2);
  expect(result.status).toBe("analysis-stop");
  const all = outcomes(result), stopped = all.filter(([value]) => isExecutionBoundary(value));
  expect(stopped.length).toBeGreaterThan(0);
  for (const [, context] of stopped) for (const path of effectPaths(context.value.effects, context.value.knowledge)) {
    const calls = path.events.filter(event => event.kind === "call");
    const lastRequest = calls.map(event => event.call.operation).lastIndexOf("http.server.request");
    expect(lastRequest).toBeGreaterThan(-1);
    expect(calls.slice(lastRequest + 1).some(event => event.call.operation === "http.response.end")).toBe(false);
  }
  expect(all.filter(([value]) => !isExecutionBoundary(value)).some(([, context]) =>
    effectPaths(context.value.effects, context.value.knowledge).some(path =>
      path.events.filter(event => event.kind === "call" && event.call.operation === "http.response.end").length === 2))).toBe(true);
});

test("declared process.env selects the unchanged tiny-invariant message under one shared flag", () => {
  const script = join(directory, "entry.cjs");
  copySync(resolve(__dirname, "fixtures/tiny-invariant-1.3.3/package"), join(directory, "node_modules/tiny-invariant"));
  writeFileSync(script, `
    const invariant = require("tiny-invariant");
    let lazy = false, message = "";
    try { invariant(false, function() { lazy = true; return "detail"; }); }
    catch (e) { message = e.message; }
    module.exports = { lazy, message, same: process.env === require("process").env };
  `);
  const { roots } = cli(script, { version: 1, values: {
    production: { symbolic: "boolean" },
    mode: { select: { condition: { ref: "production" }, then: "production", else: "development" } }
  }, process: { env: { NODE_ENV: { ref: "mode" } } } }, 0);
  const global = roots.initial.value.global;
  const values = global.hostSlots["node.environment"].values;
  expect(global.properties.process.properties.env.properties.NODE_ENV).toBe(values.get("mode"));
  const result = getProperties(roots.completion, roots.current);
  expect(result.same).toMatchObject({value:true});
  expect(result.lazy).toMatchObject({value:undefined});
  for (const production of [true, false]) {
    const child = spawnSync(process.env.PROPHET_NODE_BINARY || process.execPath,
      ["--no-global-search-paths", "-e", "process.stdout.write(JSON.stringify(require('./entry.cjs')))"],
      { cwd: directory, encoding: "utf8", timeout: 10000, env: { NODE_ENV: production ? "production" : "development" } });
    expect(child.status).toBe(0);
    const native = JSON.parse(child.stdout);
    expect(native).toEqual({lazy:!production, message: production ? "Invariant failed" : "Invariant failed: detail", same:true});
    const knowledge = assume([], values.get("production"), production);
    expect(resolveBoolean(result.lazy as TESBoolean, knowledge)).toBe(native.lazy);
    expect(resolveBoolean(strictEquality(result.message, ESString(native.message), knowledge), knowledge)).toBe(true);
  }
}, 40000);

test("only declared process environment reads are known, including explicit absence", () => {
  const environment = { version: 1, process: { env: { ABSENT: null, EMPTY: "", MODE: "live" } } };
  expect(run("module.exports = process.env.ABSENT === undefined && process.env.EMPTY === '';", environment, 0).completion)
    .toMatchObject({value:true});
  for (const statement of ["process.env.PATH", "process.env.MODE = 'other'", "process.env.NEW = 1",
    "process.env = {}", "Object.keys(process.env)"]) {
    expect(run(statement + ";", environment, 0).status).toBe("analysis-stop");
  }
});

test("declared process env rejects unsupported names, nonstrings and invalid POSIX strings even via refs", () => {
  for (const env of [{ "A=B": "x" }, { toString: null }, { NAME: false }, { NAME: "a\0b" },
    { NAME: {ref:"invalid"} }, { NAME: "\ud800" }, [], null,
    Array.from({length:257}).reduce<Record<string,null>>((obj,_,i)=>({...obj, ["K"+i]:null}),{})]) {
    expect(() => run("", {version:1, values:{invalid:"\0"},process:{env}}, 0)).toThrow(/Environment input/);
  }
  expect(() => run("", {version:1,process:{env:{},argv:[]}}, 0)).toThrow(/Environment input/);
});

test("CLI launch arguments reach unchanged has-flag with symbolic queries and a real terminator", () => {
  assertPinnedNode();
  const binary = process.env.PROPHET_NODE_BINARY || process.execPath;
  const script = join(directory, "flags.cjs");
  const pkg = join(directory, "node_modules/has-flag");
  copySync(resolve("node_modules/has-flag"), pkg);
  const hashes: Record<string,string> = {
    "index.js":"dc0f89bdb136779f9ec062e0a2963a3ec89f45731eec9e8028907ae9f9e9034d",
    "package.json":"5f786f6d16a53e7171fda89adc83bbd9c07fc17fb9de7ea78431283972593984",
    "license":"48da2f39e100d4085767e94966b43f4fa95ff6a0698fba57ed460914e35f94a0",
    "readme.md":"9855507d638613cbb56c6e43b5aa3c8c18e0263be9a08c1c0cacfc002ab7fc25"
  };
  for (const name of Object.keys(hashes)) {
    expect(createHash("sha256").update(readFileSync(join(pkg,name))).digest("hex")).toBe(hashes[name]);
  }
  const args = ["-v", "--color", "", "é", "--", "--quiet", "--color"];
  writeFileSync(script, `
    const hasFlag = require("has-flag");
    const argv = process.argv;
    const selected = hasFlag(process.env.QUERY);
    const proof = hasFlag("v") && hasFlag("--color") && !hasFlag("quiet") &&
      require("node:process").argv === argv && argv[0] === process.execPath &&
      argv[2] === "-v" && argv[4] === "" && argv[5] === "é" && argv.length === 9;
    module.exports = { selected, proof };
  `);
  const {roots} = cli(script, {version:1, values:{before:{symbolic:"boolean"}},
    process:{execPath:binary, env:{QUERY:{select:{condition:{ref:"before"},then:"color",else:"quiet"}}}}}, 0, args);
  const flag = roots.initial.value.global.hostSlots["node.environment"].values.get("before");
  const answer = getProperties(roots.completion, roots.current);
  expect(answer.proof).toMatchObject({value:true});
  expect(resolveBoolean(answer.selected as TESBoolean, [])).toBeUndefined();
  writeFileSync(join(directory, "native.cjs"), "process.stdout.write(JSON.stringify(require('./flags.cjs')));");
  for (const before of [true,false]) {
    const native = spawnSync(binary, ["--no-global-search-paths","native.cjs",...args], {
      cwd:directory, encoding:"utf8", timeout:10000, env:{QUERY:before?"color":"quiet"}
    });
    expect(native.status).toBe(0);
    expect(JSON.parse(native.stdout)).toEqual({selected:before,proof:true});
    expect(resolveBoolean(answer.selected as TESBoolean, assume([],flag,before))).toBe(before);
  }
}, 40000);

test("CLI argv shares an open executable identity by default and preserves its initial snapshot", () => {
  const result = run(`
    const args = process.argv;
    const same = args[0] === process.execPath;
    const unknown = args[0] === "/opt/node";
    args[0] = "other";
    module.exports = { same, unknown, file:args[1], changed:require('process').argv[0] };
  `, {version:1}, 0);
  expect(result.status).toBe("evaluated");
  const answer = getProperties(result.completion as WithProperties,result.current);
  expect(answer.same).toMatchObject({value:true});
  expect(answer.unknown).toMatchObject({value:undefined});
  expect(answer.file).toMatchObject({value:join(directory,"entry.cjs")});
  expect(answer.changed).toMatchObject({value:"other"});
  const initial = (result.initial.value.global.properties.process as WithProperties).properties;
  expect(getProperties(initial.argv as WithProperties,result.initial)[0]).toBe(initial.execPath);
});

test("CLI executable declarations reject relative paths, invalid text and unrelated process overrides", () => {
  for (const execPath of [false, null, 1, "", "/", "/bin//node", "/bin/../node", "bin/node", "/node\0", "/\ud800", { symbolic:"string" }]) {
    expect(() => run("", {version:1,process:{execPath}}, 0)).toThrow(/Environment input/);
  }
  expect(() => run("", {version:1,process:{execPath:"/node",argv:[]}}, 0)).toThrow(/Environment input/);
});

test("CLI preserves the symlink spelling in argv while executing the resolved source", () => {
  assertPinnedNode();
  const script = join(realpathSync(directory),"actual.cjs");
  const link = join(realpathSync(directory),"alias.cjs");
  writeFileSync(script, `
    const argv = process.argv;
    console.log(argv[1]);
    console.log(argv[2]);
    console.log(argv[3]);
    module.exports = argv[0] === process.execPath;
  `);
  symlinkSync(script,link);
  const args = ["--environment","--max-events"];
  const native = spawnSync(process.env.PROPHET_NODE_BINARY || process.execPath,
    ["--no-global-search-paths",link,...args],{encoding:"utf8",timeout:10000,env:{}});
  expect(native.status).toBe(0);
  expect(native.stdout).toBe([link,...args,""].join("\n"));
  const {roots} = cli(link,{version:1,process:{execPath:"/opt/runtime/node"}},0,args);
  expect(roots.completion).toMatchObject({value:true});
  expect(roots.program.sources.has(script)).toBe(true);
  expect(roots.initial.value.global.properties.process.properties.execPath.value).toBe("/opt/runtime/node");
  const paths = effectPaths(roots.current.value.effects,roots.current.value.knowledge);
  expect(paths).toHaveLength(1);
  const values = paths[0].events.filter(e=>e.kind==="call" && e.call.operation==="console.log")
    .map(e=>(e.call.args[0] as {value:string}).value);
  expect(values).toEqual([link,...args]);
},40000);

function setupSupportsColor(version: "5.5.0" | "6.1.0" = "6.1.0") {
  assertPinnedNode();
  const binary = process.env.PROPHET_NODE_BINARY || process.execPath;
  const script = join(directory,"colors.cjs");
  const files: Record<string,string> = {
    "supports-color/index.js":"f728f91c13cacdfc5f9dcca947984cdb737a18a038669bafe0ddf9d841350500",
    "supports-color/package.json":"0347323c61e34da5ef2463801bf4963b2f6939018154b3068ce0bb684bcb5e70",
    "has-flag/index.js":"dc0f89bdb136779f9ec062e0a2963a3ec89f45731eec9e8028907ae9f9e9034d",
    "has-flag/package.json":"5f786f6d16a53e7171fda89adc83bbd9c07fc17fb9de7ea78431283972593984"
  };
  if (version === "5.5.0") {
    files["supports-color/index.js"]="2626aab9a13dc645b1746d6ff1c919b7d27adee60729825404f24e70d982acb3";
    files["supports-color/package.json"]="34c434b27dc21bd0de7b5edca42fa0d9ebf72d2ac823c72865a334cb8fcfb9b5";
  }
  const modules = version === "5.5.0" ? "node_modules/chalk/node_modules" : "node_modules";
  copySync(resolve(modules,"supports-color"),join(directory,"node_modules/supports-color"));
  copySync(resolve("node_modules/has-flag"),join(directory,"node_modules/has-flag"));
  for (const file of Object.keys(files)) {
    expect(createHash("sha256").update(readFileSync(join(directory,"node_modules",file))).digest("hex")).toBe(files[file]);
  }
  writeFileSync(script,`
    const color = require("supports-color");
    module.exports = {
      stdout: color.stdout ? color.stdout.level : 0,
      stderr: color.stderr ? color.stderr.level : 0,
      identity: require("os") === require("node:os") &&
        process.stdout === require("process").stdout && process.stdout !== process.stderr
    };
  `);
  writeFileSync(join(directory,"native.cjs"),"process.stdout.write(JSON.stringify(require('./colors.cjs')));");
  function native(args:string[],env:Record<string,string>) {
    const child = spawnSync(binary,["--no-global-search-paths","native.cjs",...args],
      {cwd:directory,encoding:"utf8",timeout:10000,env});
    expect(child.status).toBe(0);
    return JSON.parse(child.stdout);
  }
  return {binary,script,native};
}

test("unchanged supports-color gives FORCE_COLOR precedence over launch flags for both output streams", () => {
  const {binary,script,native} = setupSupportsColor();
  const args = ["--color=256"];
  const {roots} = cli(script,{version:1,values:{on:{symbolic:"boolean"}},process:{
    execPath:binary,stdout:"pipe",stderr:"pipe",env:{FORCE_COLOR:{
      select:{condition:{ref:"on"},then:"true",else:"false"}}}
  }},0,args);
  const flag = roots.initial.value.global.hostSlots["node.environment"].values.get("on");
  const answer = getProperties(roots.completion,roots.current);
  expect(answer.identity).toMatchObject({value:true});
  for (const enabled of [true,false]) {
    const result = native(args,{FORCE_COLOR:String(enabled)});
    expect(result).toEqual({stdout:enabled?2:0,stderr:enabled?2:0,identity:true});
    for (const name of ["stdout","stderr"]) {
      const matched = strictEquality(answer[name],ESNumber(result[name]),assume([],flag,enabled));
      expect(resolveBoolean(matched,assume([],flag,enabled))).toBe(true);
      expect(resolveBoolean(strictEquality(answer[name],ESNumber(0),[]),[])).toBeUndefined();
    }
  }
},40000);

test("absent FORCE_COLOR and a flag behind the terminator use the pipe fallback", () => {
  const {binary,script,native} = setupSupportsColor();
  const args = ["--","--color=256"];
  const {roots} = cli(script,{version:1,process:{execPath:binary,
    stdout:"pipe",stderr:"pipe",env:{FORCE_COLOR:null}}},0,args);
  expect(native(args,{})).toEqual({stdout:0,stderr:0,identity:true});
  const answer = getProperties(roots.completion,roots.current);
  expect(answer.stdout).toMatchObject({value:0});
  expect(answer.stderr).toMatchObject({value:0});
  expect(answer.identity).toMatchObject({value:true});
},40000);

test("pipe metadata and os identity do not grant unknown stream or system behavior", () => {
  const environment = {version:1,process:{stdout:"pipe",stderr:"pipe"}};
  assertPinnedNode();
  const check = `process.stdout.isTTY === undefined && process.stderr.isTTY === undefined &&
    !("isTTY" in process.stdout) && !("isTTY" in process.stderr) && process.stdout !== process.stderr &&
    require("os") === require("node:os") && typeof require("os") === "object"`;
  const native = spawnSync(process.env.PROPHET_NODE_BINARY || process.execPath,[
    "--no-global-search-paths","-e","process.stdout.write(JSON.stringify(" + check + "));"
  ],{encoding:"utf8",timeout:10000,env:{}});
  expect(native.status).toBe(0);
  expect(native.stdout).toBe("true");
  expect(run("module.exports = " + check + ";",environment,0).completion).toMatchObject({value:true});
  for (const operation of ["require('os').release()", "process.stdout.write('x')", "process.stdout.isTTY = true",
    "process.stderr = {}", "process.stderr.fd", "Object.keys(process.stdout)"]) {
    expect(run(operation,environment,0).status).toBe("analysis-stop");
  }
  expect(run("process.stdout;",{version:1},0).status).toBe("analysis-stop");
  for (const stdout of ["tty",true,null,{}]) {
    expect(()=>run("",{version:1,process:{stdout}},0)).toThrow(/Environment input/);
  }
});

test("supports-color keeps an undeclared environment lookup unfinished beside a skipped import", () => {
  const { binary } = setupSupportsColor();
  const result = run(`
    let status = "skipped";
    if (process.env.ENABLED === "yes") {
      console.log("loading");
      status = typeof require("supports-color");
    }
    module.exports = status;
  `,{version:1,values:{enabled:{symbolic:"boolean"}},process:{execPath:binary, stdout:"pipe",stderr:"pipe",
    env:{ENABLED:{select:{condition:{ref:"enabled"},then:"yes",else:"no"}}}}},0);
  const flag = (result.initial.value.global.hostSlots!["node.environment"] as any).values.get("enabled");
  const branches = outcomes(result);
  expect(branches).toHaveLength(2);
  expect(branches.map(([,ctx])=>resolveBoolean(flag,ctx.value.knowledge)).sort()).toEqual([false,true]);
  for (const [done,ctx] of branches) {
    if (resolveBoolean(flag,ctx.value.knowledge)) {
      expect(isExecutionBoundary(done) && done.message).toMatch(/FORCE_COLOR/);
      const paths = effectPaths(ctx.value.effects,ctx.value.knowledge);
      expect(paths).toHaveLength(1);
      expect(paths[0].events.filter(e=>e.kind==="call").map(e=>e.call.operation)).toEqual([
        "process.env.get","console.log","console.stdout.write","process.env.has"
      ]);
      const attempt = paths[0].events[paths[0].events.length-1];
      expect(attempt.kind).toBe("call");
      expect(attempt.call.args[0]).toMatchObject({value:"FORCE_COLOR"});
      expect(attempt.call.origin.sourceFile).toBe(realpathSync(join(directory,"node_modules/supports-color/index.js")));
    } else expect(done).toMatchObject({value:"skipped"});
  }
});

test("supports-color caps a numeric environment override and ignores a disabling launch flag", () => {
  const {binary,script,native} = setupSupportsColor();
  const args = ["--no-color"];
  const {roots} = cli(script,{version:1,values:{high:{symbolic:"boolean"}},process:{
    execPath:binary,stdout:"pipe",stderr:"pipe",env:{TERM:"dumb",FORCE_COLOR:{
      select:{condition:{ref:"high"},then:"42",else:"2"}}}
  }},0,args);
  const high = roots.initial.value.global.hostSlots["node.environment"].values.get("high");
  const answer = getProperties(roots.completion,roots.current);
  for (const chosen of [true,false]) {
    const reference = native(args,{TERM:"dumb",FORCE_COLOR:chosen?"42":"2"});
    const level = chosen ? 3 : 2;
    expect(reference).toEqual({stdout:level,stderr:level,identity:true});
    const facts = assume([],high,chosen);
    for (const name of ["stdout","stderr"]) {
      expect(resolveBoolean(strictEquality(answer[name],ESNumber(level),facts),facts)).toBe(true);
      expect(resolveBoolean(strictEquality(answer[name],ESNumber(level),[]),[])).toBeUndefined();
    }
  }
},40000);

test("declared process platform follows the target and stays unknown when omitted", () => {
  for (const platform of ["linux","darwin"]) {
    const env = {version:1,process:{platform}};
    expect(run("module.exports = require('node:process').platform === process.platform && process.platform;",env,0)
      .completion).toMatchObject({value:platform});
    expect(run("process.platform = 'other';",env,0).status).toBe("analysis-stop");
  }
  expect(run("process.platform;",{version:1},0).status).toBe("analysis-stop");
  for (const platform of ["win32","unknown",null,1,{}]) {
    expect(()=>run("",{version:1,process:{platform}},0)).toThrow(/Environment input/);
  }
});

test("supports-color stops at the first CI marker and ignores later undeclared names", () => {
  const {binary,script,native} = setupSupportsColor();
  const env = {FORCE_COLOR:"3",TERM:"xterm",CI:"true",CIRCLECI:""};
  const {roots} = cli(script,{version:1,process:{
    platform:process.platform,execPath:binary,stdout:"pipe",stderr:"pipe",env:{...env,TRAVIS:null}
  }},0,[]);
  const answer = getProperties(roots.completion,roots.current);
  expect(native([],env)).toEqual({stdout:1,stderr:1,identity:true});
  expect(answer.stdout).toMatchObject({value:1});
  expect(answer.stderr).toMatchObject({value:1});
},40000);

test("supports-color consults symbolic CI_NAME only after exhausting the marker list", () => {
  const {binary,script,native} = setupSupportsColor();
  const env = {FORCE_COLOR:"3",TERM:"xterm",CI:"true"};
  const {roots} = cli(script,{version:1,values:{known:{symbolic:"boolean"}},process:{
    platform:process.platform,execPath:binary,stdout:"pipe",stderr:"pipe",
    env:{...env,TRAVIS:null,CIRCLECI:null,APPVEYOR:null,GITLAB_CI:null,
      CI_NAME:{select:{condition:{ref:"known"},then:"codeship",else:"other"}}}
  }},0,[]);
  const known = roots.initial.value.global.hostSlots["node.environment"].values.get("known");
  const answer = getProperties(roots.completion,roots.current);
  for (const chosen of [true,false]) {
    const level = chosen ? 1 : 3;
    expect(native([],{...env,CI_NAME:chosen?"codeship":"other"}))
      .toEqual({stdout:level,stderr:level,identity:true});
    const facts = assume([],known,chosen);
    for (const name of ["stdout","stderr"]) {
      expect(resolveBoolean(strictEquality(answer[name],ESNumber(level),facts),facts)).toBe(true);
      expect(resolveBoolean(strictEquality(answer[name],ESNumber(level),[]),[])).toBeUndefined();
    }
  }
},40000);

test("supports-color leaves a reached undeclared CI marker unresolved beside a disabled branch", () => {
  const {binary} = setupSupportsColor();
  const result = run('module.exports = require("supports-color").stdout;',{
    version:1,values:{on:{symbolic:"boolean"}},process:{
      platform:"linux",execPath:binary,stdout:"pipe",stderr:"pipe",
      env:{TERM:"xterm",CI:"true",TRAVIS:null,
        FORCE_COLOR:{select:{condition:{ref:"on"},then:"3",else:"false"}}}
    }
  },0);
  const on = (result.initial.value.global.hostSlots!["node.environment"] as any).values.get("on");
  const branches = outcomes(result);
  expect(branches.map(([,ctx])=>resolveBoolean(on,ctx.value.knowledge)).sort()).toEqual([false,true]);
  for (const [done,ctx] of branches) {
    if (resolveBoolean(on,ctx.value.knowledge)) {
      expect(isExecutionBoundary(done) && done.message).toMatch(/CIRCLECI/);
    } else expect(done).toMatchObject({value:false});
  }
});

test("declared environment observations preserve input identity, presence and alias read order", () => {
  const script = join(directory,"entry.cjs");
  writeFileSync(script,`
    const env = require("node:process").env;
    const fake = { MODE:"test" };
    const ignored = fake.MODE;
    function lookup(key) { return key in env ? env[key] : undefined; }
    module.exports = [lookup("MODE"), lookup("EMPTY"), lookup("MISSING"), env.MISSING, env.MODE];
  `);
  const {roots} = cli(script,{version:1,values:{mode:{symbolic:"string"}},process:{
    env:{MODE:{ref:"mode"},EMPTY:"",MISSING:null}
  }},0);
  const paths = effectPaths(roots.current.value.effects);
  expect(paths).toHaveLength(1);
  const events = paths[0].events;
  expect(events.map(e=>[e.kind,e.call.operation,(e.call.args[0] as TESString).value])).toEqual([
    ["has","MODE"],["get","MODE"],["has","EMPTY"],["get","EMPTY"],["has","MISSING"],
    ["get","MISSING"],["get","MODE"]
  ].reduce<string[][]>((list,[op,key])=>list.concat([["call","process.env."+op,key],
    ["return","process.env."+op,key]]),[]));
  const env = roots.initial.value.global.properties.process.properties.env;
  const mode = roots.initial.value.global.hostSlots["node.environment"].values.get("mode");
  for (let i=0;i<events.length;i+=2) {
    const call = events[i].call;
    expect(events[i+1].call).toBe(call);
    expect(call.receiver).toBe(env);
    expect(call.target).toBe(env);
    expect(call.origin.sourceFile).toBe(realpathSync(script));
    if (i<10) expect(call.origin.activation).toBeDefined();
  }
  const values = events.map(event=>event.kind==="return" ? event.value : undefined);
  expect(values[1]).toMatchObject({value:true});
  expect(values[3]).toBe(mode);
  expect(values[7]).toMatchObject({type:"string",value:""});
  expect(values[9]).toMatchObject({value:false});
  expect(values[11]).toMatchObject({type:"undefined"});
  expect(values[13]).toBe(mode);
  expect(events[2].call).not.toBe(events[12].call);
},40000);

test("an unfinished aliased environment read preserves its attempt without a fabricated result", () => {
  const result = run('const e=process.env;console.log("before");e.UNKNOWN;console.log("after");',
    {version:1,process:{env:{}}},0);
  expect(result.status).toBe("analysis-stop");
  const paths = effectPaths(result.current.value.effects);
  expect(paths).toHaveLength(1);
  const events = paths[0].events;
  expect(events.map(e=>e.kind+" "+e.call.operation)).toEqual([
    "call console.log","call console.stdout.write","return console.stdout.write",
    "return console.log","call process.env.get"
  ]);
  expect(events[4].call.args[0]).toMatchObject({value:"UNKNOWN"});
});

test("conditional environment reads stay visible when both branches return the same value", () => {
  const result = run(`
    const e = process.env;
    if (e.MODE === "first") { const { FIRST } = e; }
    else { const other = e.SECOND; }
    module.exports = true;
  `,{version:1,values:{first:{symbolic:"boolean"}},process:{env:{
    MODE:{select:{condition:{ref:"first"},then:"first",else:"second"}},FIRST:"same",SECOND:"same"
  }}},0);
  expect(result.status).toBe("evaluated");
  expect(result.completion).toMatchObject({value:true});
  const first = (result.initial.value.global.hostSlots!["node.environment"] as any).values.get("first");
  const paths = effectPaths(result.current.value.effects);
  expect(paths).toHaveLength(2);
  expect(paths[0].events[0]).toBe(paths[1].events[0]);
  for (const path of paths) {
    const choice = resolveBoolean(first,path.knowledge);
    expect(choice).toBeDefined();
    const keys = path.events.filter(e=>e.kind==="call").map(e=>(e.call.args[0] as TESString).value);
    expect(keys).toEqual(["MODE",choice?"FIRST":"SECOND"]);
  }
});

test("an empty or absent CI variable changes which environment keys unchanged supports-color consults", () => {
  const {binary,script,native} = setupSupportsColor();
  const common = {TERM:"xterm",FORCE_COLOR:"2",TRAVIS:"",COLORTERM:"truecolor"};
  const {roots} = cli(script,{version:1,values:{present:{symbolic:"boolean"}},process:{
    platform:process.platform,execPath:binary,stdout:"pipe",stderr:"pipe",
    env:{...common,TEAMCITY_VERSION:null,CI:{select:{condition:{ref:"present"},then:"",else:null}}}
  }},0,[]);
  const present = roots.initial.value.global.hostSlots["node.environment"].values.get("present");
  const answer = getProperties(roots.completion,roots.current);
  for (const choice of [true,false]) {
    const level = choice ? 1 : 3;
    expect(native([],choice ? {...common,CI:""} : common)).toEqual({stdout:level,stderr:level,identity:true});
    const facts = assume([],present,choice);
    const paths = effectPaths(roots.current.value.effects,facts);
    expect(paths).toHaveLength(1);
    const keys = paths[0].events.filter(e=>e.kind==="call")
      .map(e=>[e.call.operation,(e.call.args[0] as TESString).value])
      .filter(([,key])=>typeof key==="string" && ["CI","TRAVIS","TEAMCITY_VERSION","COLORTERM"].includes(key));
    const perStream = choice ? [["process.env.has","CI"],["process.env.has","TRAVIS"]] :
      [["process.env.has","CI"],["process.env.has","TEAMCITY_VERSION"],["process.env.get","COLORTERM"]];
    expect(keys).toEqual(perStream.concat(perStream));
    for (const name of ["stdout","stderr"]) {
      expect(resolveBoolean(strictEquality(answer[name],ESNumber(level),facts),facts)).toBe(true);
      expect(resolveBoolean(strictEquality(answer[name],ESNumber(level),[]),[])).toBeUndefined();
    }
  }
},40000);

for (const version of ["5.5.0","6.1.0"] as Array<"5.5.0" | "6.1.0">) {
  test("supports-color " + version + " environment footprint on the same dumb terminal", () => {
    const {binary,script,native} = setupSupportsColor(version);
    const common = {TERM:"dumb",FORCE_COLOR:"2",TRAVIS:"",COLORTERM:"truecolor"};
    const {roots} = cli(script,{version:1,values:{present:{symbolic:"boolean"}},process:{
      platform:process.platform,execPath:binary,stdout:"pipe",stderr:"pipe",
      env:{...common,TEAMCITY_VERSION:null,CI:{select:{condition:{ref:"present"},then:"",else:null}}}
    }},0,[]);
    const modulePath = realpathSync(join(directory,"node_modules/supports-color/index.js"));
    expect(roots.program.sources.get(modulePath).sha256)
      .toBe(createHash("sha256").update(readFileSync(modulePath)).digest("hex"));
    const present = roots.initial.value.global.hostSlots["node.environment"].values.get("present");
    const answer = getProperties(roots.completion,roots.current);
    const newer = version === "6.1.0";
    for (const choice of [true,false]) {
      const level = newer ? 2 : choice ? 1 : 3;
      expect(native([],choice ? {...common,CI:""} : common)).toEqual({stdout:level,stderr:level,identity:true});
      const facts = assume([],present,choice);
      const paths = effectPaths(roots.current.value.effects,facts);
      expect(paths).toHaveLength(1);
      const calls = paths[0].events.filter(e=>e.kind==="call").map(e=>e.call);
      expect(calls.every(c=>c.origin.sourceFile===modulePath)).toBe(true);
      const keys = calls.map(c=>[c.operation,(c.args[0] as TESString).value])
        .filter(([,key])=>key!=="FORCE_COLOR");
      const stream = newer ? [["process.env.get","TERM"]] : choice ?
        [["process.env.has","CI"],["process.env.has","TRAVIS"]] :
        [["process.env.has","CI"],["process.env.has","TEAMCITY_VERSION"],["process.env.get","COLORTERM"]];
      expect(keys).toEqual(stream.concat(stream));
      for (const name of ["stdout","stderr"]) {
        const equal = strictEquality(answer[name],ESNumber(level),facts);
        expect(resolveBoolean(equal,facts)).toBe(true);
        expect(resolveBoolean(strictEquality(answer[name],ESNumber(level),[]),[])).toBe(newer ? true : undefined);
      }
    }
  },40000);
}
