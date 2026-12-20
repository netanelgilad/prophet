import { choiceOf, resolveBoolean } from "../src/symbolic";
import { decodeGraph } from "./decode-cli-graph";
import { isForkedCompletion } from "../src";
import { spawnSync } from "child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, symlinkSync, writeFileSync } from "fs";
import { removeSync } from "fs-extra";
import { tmpdir } from "os";
import { dirname, join, resolve } from "path";
import { runFile } from "../src/cli/runtime";
import { effectPaths } from "../src/effects";
import { TExecutionContext } from "../src/execution-context/ExecutionContext";
import { getProperties } from "../src/execution-context/Heap";
import { WithProperties } from "../src/types";
import { assertPinnedNode } from "./commonjs/oracle";

let directory: string;
beforeEach(() => { directory = realpathSync(mkdtempSync(join(tmpdir(), "prophet-cli-imports-"))); });
afterEach(() => { removeSync(directory); });

function write(files: { [name: string]: string }) {
  for (const name of Object.keys(files)) {
    const filename = join(directory, name);
    mkdirSync(dirname(filename), { recursive: true });
    writeFileSync(filename, files[name]);
  }
}

function run(files: { [name: string]: string }, entry = "entry.cjs") {
  write(files);
  return runFile({ script: entry, args: [], maxSteps: 100000, runtime: "node@24.21.0" }, directory);
}

function outputs(context: TExecutionContext): string[][] {
  return effectPaths(context.value.effects, context.value.knowledge).map(path => path.events
    .filter(event => event.kind === "return" && event.call.operation === "console.stdout.write")
    .map(event => (event.call.args[0] as { value: string }).value));
}

function nativeOutput(entry = "entry.cjs"): string {
  assertPinnedNode();
  const child = spawnSync(process.env.PROPHET_NODE_BINARY || process.execPath,
    ["--no-global-search-paths", join(directory, entry)],
    { encoding: "utf8", timeout: 10000, cwd: directory,
      env: { ...process.env, NODE_OPTIONS: "", NODE_PATH: "" } });
  expect(child.error).toBeUndefined();
  expect(child.status).toBe(0);
  expect(child.stderr).toBe("");
  return child.stdout;
}

test("automatic acquisition interprets a local dependency reached through a computed saved require", () => {
  const result = run({
    "entry.cjs": `const load = require; const name = "./" + "dependency.cjs";
      module.exports = load(name)(41); console.log(module.exports === 42 ? "ok" : "bad");`,
    "dependency.cjs": `module.exports = function(value) { return value + 1; };`
  });
  expect(result.status).toBe("evaluated");
  expect(result.completion).toMatchObject({ type: "number", value: 42 });
  expect(outputs(result.current)).toEqual([["ok\n"]]);
  expect(outputs(result.current)[0].join("")).toBe(nativeOutput());
});

test("nested and parent-relative imports, JSON and a package main share ordinary Node resolution", () => {
  const result = run({
    "entry.cjs": `module.exports = require("./nested/left"); console.log(module.exports === 42 ? "ok" : "bad");`,
    "nested/left.js": `module.exports = require("../config.json").answer + require("tiny").offset;`,
    "config.json": `{"answer":40}`,
    "node_modules/tiny/package.json": `{"main":"src/value.cjs"}`,
    "node_modules/tiny/src/value.cjs": `exports.offset = 2;`
  });
  expect(result.status).toBe("evaluated");
  expect(result.completion).toMatchObject({ type: "number", value: 42 });
  expect(outputs(result.current)[0].join("")).toBe(nativeOutput());
});

test("package exports selects its require condition instead of its legacy main", () => {
  const result = run({
    "entry.cjs": `module.exports = require("tiny"); console.log(module.exports === "selected" ? "ok" : "bad");`,
    "node_modules/tiny/package.json": `{"main":"legacy.cjs","exports":{"require":"./selected.cjs","default":"./fallback.cjs"}}`,
    "node_modules/tiny/selected.cjs": `module.exports = "selected";`,
    "node_modules/tiny/legacy.cjs": `throw "wrong main";`,
    "node_modules/tiny/fallback.cjs": `throw "wrong condition";`
  });
  expect(result.status).toBe("evaluated");
  expect(result.completion).toMatchObject({ type: "string", value: "selected" });
  expect(outputs(result.current)[0].join("")).toBe(nativeOutput());
});

test("conditional and repeated require preserve identity and initialize once on each symbolic path", () => {
  const result = run({
    "entry.cjs": `const selected = Math.random() < 0.5;
      let first;
      if (selected) first = require("./counter.cjs");
      const second = require("./counter.cjs");
      module.exports = selected ? first === second : first === undefined;
      console.log("done");`,
    "counter.cjs": `console.log("initialized"); module.exports = {};`
  });
  expect(result.status).toBe("evaluated");
  expect(result.completion).toMatchObject({ type: "boolean", value: true });
  expect(outputs(result.current)).toEqual([["initialized\n", "done\n"], ["initialized\n", "done\n"]]);
  expect(outputs(result.initial)).toEqual([[]]);
});

test("a finite symbolic module name acquires both alternatives and caches each only on its own path", () => {
  const result = run({
    "entry.cjs": `const name = Math.random() < 0.5 ? "./left.cjs" : "./right.cjs";
      const first = require(name); module.exports = first === require(name); console.log("done");`,
    "left.cjs": `console.log("left"); module.exports = {};`,
    "right.cjs": `console.log("right"); module.exports = {};`
  });
  expect(result.status).toBe("evaluated");
  expect(result.completion).toMatchObject({ type: "boolean", value: true });
  expect(outputs(result.current)).toEqual([["left\n", "done\n"], ["right\n", "done\n"]]);
});

test("a dependency cycling back to the process main observes its partial exports and main id", () => {
  const result = run({
    "entry.cjs": `exports.phase = "starting"; exports.id = module.id;
      const child = require("./child.cjs"); exports.phase = "finished";
      exports.same = child.entry === exports; exports.during = child.during;
      console.log(exports.same && child.during === "starting" && child.id === "." ? "ok" : "bad");`,
    "child.cjs": `exports.entry = require("./entry.cjs"); exports.during = exports.entry.phase; exports.id = exports.entry.id;`
  });
  expect(result.status).toBe("evaluated");
  expect(getProperties(result.completion as WithProperties, result.current)).toMatchObject({
    phase: { value: "finished" }, id: { value: "." }, same: { value: true }, during: { value: "starting" }
  });
  expect(outputs(result.current)[0].join("")).toBe(nativeOutput());
});

test.each(["./absent", "./plain/child.cjs"])("a verified unavailable local module is a catchable MODULE_NOT_FOUND completion: %s", request => {
  const result = run({
    "entry.cjs": `let missing = false;
      try { require(${JSON.stringify(request)}); } catch (error) { missing = error.code === "MODULE_NOT_FOUND"; }
      module.exports = missing; console.log(missing ? "caught" : "bad");`,
    "plain": "this is a regular file rather than a directory"
  });
  expect(result.status).toBe("evaluated");
  expect(result.completion).toMatchObject({ type: "boolean", value: true });
  expect(outputs(result.current)).toEqual([["caught\n"]]);
  expect(outputs(result.current)[0].join("")).toBe(nativeOutput());
});

test("a reached unmodeled builtin in a dependency stops outside application catch and retains preceding output", () => {
  const result = run({
    "entry.cjs": `console.log("entry"); try { require("./dependency.cjs"); }
      catch (error) { console.log("caught"); } console.log("after");`,
    "dependency.cjs": `console.log("dependency"); require("tls"); console.log("unreachable");`
  });
  expect(result.status).toBe("analysis-stop");
  expect(result.completion).toMatchObject({type:"ExecutionBoundary",kind:"unsupported",message:expect.stringContaining("tls")});
  expect(result.diagnostic).toMatch(/tls/);
  expect(outputs(result.current)).toEqual([["entry\n", "dependency\n"]]);
});

test("an unresolved bare package cannot claim absence while global lookup sources are uncaptured", () => {
  const result = run({
    "entry.cjs": `console.log("before"); try { require("prophet-uncaptured-package-that-does-not-exist"); }
      catch (error) { console.log("caught"); } console.log("after");`
  });
  expect(result.status).toBe("analysis-stop");
  expect(result.completion).toBeUndefined();
  expect(result.diagnostic).toMatch(/NODE_PATH\/global/);
  expect(outputs(result.current)).toEqual([["before\n"]]);
});

test("a failed initializer is retried while its successfully initialized child remains cached", () => {
  const result = run({
    "entry.cjs": `let caught = 0;
      try { require("./failed.cjs"); } catch (error) { if (error === "init") caught = caught + 1; }
      try { require("./failed.cjs"); } catch (error) { if (error === "init") caught = caught + 1; }
      module.exports = caught === 2; console.log(module.exports ? "caught twice" : "bad");`,
    "failed.cjs": `require("./stable.cjs"); console.log("attempt"); throw "init";`,
    "stable.cjs": `console.log("stable"); module.exports = {};`
  });
  expect(result.status).toBe("evaluated");
  expect(result.completion).toMatchObject({ type: "boolean", value: true });
  expect(outputs(result.current)).toEqual([["stable\n", "attempt\n", "attempt\n", "caught twice\n"]]);
  expect(outputs(result.current)[0].join("")).toBe(nativeOutput());
});

test("a captured CommonJS dependency syntax error stays catchable program behavior", () => {
  const result = run({
    "entry.cjs": `let caught = false;
      try { require("./broken.cjs"); } catch (error) { caught = error.name === "SyntaxError"; }
      module.exports = caught; console.log(caught ? "syntax" : "bad");`,
    "broken.cjs": `const value = ;`
  });
  expect(result.status).toBe("evaluated");
  expect(result.completion).toMatchObject({ type: "boolean", value: true });
  expect(outputs(result.current)).toEqual([["syntax\n"]]);
  expect(outputs(result.current)[0].join("")).toBe(nativeOutput());
});

test("unchanged pico startup follows its original imports and retains ready and unhandled-bind-failure paths", () => {
  const packagePath = resolve("test/fixtures/pico-static-server-3.0.3/package");
  const result = runFile({ script: join(packagePath, "examples/pico-http-server.js"), args: [],
    maxSteps: 100000, runtime: "node@24.21.0" }, process.cwd());
  expect(result.status).toBe("evaluated");
  expect(result.diagnostic).toBeUndefined();
  expect(isForkedCompletion(result.completion)).toBe(true);
  expect(outputs(result.current)).toEqual([["Static server is listening http requests on port 8080\n"], []]);
  expect(result.input.sources.has(realpathSync(join(packagePath, "index.js")))).toBe(true);
  expect(effectPaths(result.current.value.effects).every(path =>
    !path.events.some(event => event.call.operation === "http.server.request"))).toBe(true);
});

test.each([
  ["dependency.mjs", `export default 1;`],
  ["dependency.node", "not a native addon"],
  ["esm/index.js", "module.exports = 1;"]
])("unsupported acquired dependency format stops without turning into a missing module: %s", (name, source) => {
  const result = run({
    "entry.cjs": `console.log("before"); try { require(${JSON.stringify("./" + name)}); }
      catch (error) { console.log("caught"); } console.log("after");`,
    [name]: source,
    "esm/package.json": `{"type":"module"}`
  });
  expect(result.status).toBe("analysis-stop");
  if (name.endsWith(".node")) expect(result.completion).toBeUndefined();
  else expect(result.completion).toMatchObject({type:"ExecutionBoundary",kind:"unsupported",message:result.diagnostic});
  expect(result.diagnostic).toMatch(name.endsWith(".node") ? /\.node|native/i : /ES module|ESM/i);
  expect(outputs(result.current)).toEqual([["before\n"]]);
});

test("an existing dependency outside the capture encoding domain is not reported as absent", () => {
  write({ "entry.cjs": `console.log("before"); try { require("./invalid.cjs"); }
    catch (error) { console.log("caught"); } console.log("after");` });
  writeFileSync(join(directory, "invalid.cjs"), Buffer.from([0xff]));
  const result = runFile({ script: "entry.cjs", args: [], maxSteps: 100000, runtime: "node@24.21.0" }, directory);
  expect(result.status).toBe("analysis-stop");
  expect(result.diagnostic).toMatch(/UTF-8/i);
  expect(outputs(result.current)).toEqual([["before\n"]]);
});

test("a symlinked dependency stops explicitly instead of treating the link as absent", () => {
  write({
    "entry.cjs": `console.log("before"); try { require("./linked.cjs"); }
      catch (error) { console.log("caught"); } console.log("after");`,
    "actual.cjs": `console.log("must not execute"); module.exports = true;`
  });
  symlinkSync(join(directory, "actual.cjs"), join(directory, "linked.cjs"));
  const result = runFile({ script: "entry.cjs", args: [], maxSteps: 100000, runtime: "node@24.21.0" }, directory);
  expect(result.status).toBe("analysis-stop");
  expect(result.diagnostic).toMatch(/symlink|symbolic link/i);
  expect(outputs(result.current)).toEqual([["before\n"]]);
});

test("acquired dependency code is never executed by native require", () => {
  const marker = join(directory, "marker");
  writeFileSync(marker, "unchanged");
  const result = run({
    "entry.cjs": `require("./dependency.cjs");`,
    "dependency.cjs": `require("fs").writeFileSync(${JSON.stringify(marker)}, "changed");`
  });
  expect(result.status).toBe("analysis-stop");
  expect(result.diagnostic).toMatch(/writeFileSync/);
  expect(readFileSync(marker, "utf8")).toBe("unchanged");
});

test("the actual CLI returns the bare result graph after acquiring a local import", () => {
  write({ "entry.cjs": `module.exports = require("./value.cjs");`, "value.cjs": `module.exports = 42;` });
  const child = spawnSync(process.env.PROPHET_NODE_BINARY || process.execPath,
    [resolve("bin/prophet.js"), "--", join(directory, "entry.cjs")],
    { encoding: "utf8", timeout: 30000, env: { ...process.env, NODE_OPTIONS: "", NODE_PATH: "" } });
  expect(child.error).toBeUndefined();
  expect(child.status).toBe(0);
  expect(child.stderr).toBe("");
  const graph = JSON.parse(child.stdout);
  expect(Object.keys(graph).sort()).toEqual(["nodes", "roots"]);
  expect(Object.keys(graph.roots).sort()).toEqual(["completion", "current", "initial", "program"]);
  const completion = graph.nodes.find((node: { id: string }) => node.id === graph.roots.completion.ref);
  expect(completion.kind).toBe("record");
  expect(completion.entries).toEqual(expect.arrayContaining([["type", "number"], ["value", 42]]));
  expect(existsSync(join(directory, "entry.cjs"))).toBe(true);
}, 40000);

test("unused querystring imports preserve the pinned object export and canonical alias", () => {
  const result = run({ 'entry.cjs': `const qs = require('querystring');
    module.exports = typeof qs === 'object' && qs !== null && qs === require('node:querystring');
    console.log(module.exports ? "known" : "wrong");` });
  expect(result.status).toBe('evaluated');
  expect(result.completion).toMatchObject({ value: true });
  expect(outputs(result.current)[0].join('')).toBe(nativeOutput());
});

test("the CLI shares async_hooks aliases without assuming any hook behavior",()=>{
  const result=run({"entry.cjs":`
    const hooks=require("async_hooks");
    module.exports=typeof hooks==="object" && hooks!==null && hooks===require("node:async_hooks");
    console.log(module.exports?"same":"wrong");
  `});
  expect(result.status).toBe("evaluated");
  expect(result.completion).toMatchObject({value:true});
  expect(outputs(result.current)[0].join("")).toBe(nativeOutput());
});

test("reading AsyncResource stops just the branch that inspects it",()=>{
  const result=run({"entry.cjs":`
    const hooks=require("node:async_hooks");
    module.exports=Math.random()<0.5?hooks.AsyncResource:42;
  `});
  if(!isForkedCompletion(result.completion))throw Error("Expected a partial import");
  expect(result.completion.consequent[0]).toMatchObject({
    type:"ExecutionBoundary",kind:"unsupported",message:expect.stringContaining("AsyncResource")
  });
  expect(result.completion.alternate[0]).toMatchObject({value:42});
});

test("unknown global presence is an analysis stop on only the reached path",()=>{
  const result=run({"entry.cjs":`
    module.exports=Math.random()<0.5?typeof aMissingHostAPI:"skipped";
  `});
  if(!isForkedCompletion(result.completion))throw Error("Expected both global lookup paths");
  expect(result.completion.consequent[0]).toMatchObject({
    type:"ExecutionBoundary",kind:"unsupported",message:expect.stringContaining("aMissingHostAPI")
  });
  expect(result.completion.alternate[0]).toMatchObject({value:"skipped"});
});

test("the immediate callback API is a shared lazy callable across global aliases",()=>{
  const result=run({"entry.cjs":`
    const saved=setImmediate;
    module.exports=typeof saved==="function" && globalThis.setImmediate===saved &&
      require("./nested")===saved;
    console.log(module.exports?"same":"wrong");
  `, "nested.js":"module.exports=global.setImmediate;"});
  expect(result.completion).toMatchObject({value:true});
  expect(outputs(result.current)[0].join("")).toBe(nativeOutput());
});

test("attempting immediate scheduling keeps the callback unevaluated and the skipped sibling",()=>{
  const result=run({"entry.cjs":`
    function callback(){console.log("callback");}
    if(Math.random()<0.5) {
      try{setImmediate(callback,42);}catch(e){console.log("caught");}
    } else module.exports="skipped";
  `});
  if(!isForkedCompletion(result.completion))throw Error("Expected a scheduling boundary");
  const [done,ctx]=result.completion.consequent;
  expect(done).toMatchObject({type:"ExecutionBoundary",kind:"unsupported",
    message:expect.stringContaining("setImmediate")});
  const calls=effectPaths(ctx.value.effects,ctx.value.knowledge)[0].events.filter(e=>e.kind==="call").map(e=>e.call);
  expect(calls.map(c=>c.operation)).toEqual(["setImmediate"]);
  expect(calls[0].args).toMatchObject([{type:"function"},{value:42}]);
  expect(result.completion.alternate[0]).toMatchObject({value:"skipped"});
});

test("the CLI shares stream and zlib exports across modules and canonical aliases", () => {
  const result = run({
    "entry.cjs": `
      const S=require("stream"), Z=require("node:zlib"), other=require("./alias");
      module.exports=typeof S==="function" && S===other.S && S===S.Stream && "Stream" in S &&
        S.prototype===other.S.prototype && S.prototype.constructor===S &&
        typeof Z==="object" && Z!==null && Z===other.Z && Z!==S;
      console.log(module.exports ? "ok" : "wrong");
    `,
    "alias.js": 'module.exports={S:require("node:stream"), Z:require("zlib")};'
  });
  expect(nativeOutput()).toBe("ok\n");
  expect(result.status).toBe("evaluated");
  expect(result.completion).toMatchObject({ value: true });
  expect(outputs(result.current)).toEqual([["ok\n"]]);
});

for (const expression of [
  "S(arg())", "S.Stream.call(null,arg())", "new S(arg())", "S.prototype=arg()", "S.name",
  "({}) instanceof S", "S instanceof Function", "S.Readable", "'Writable' in S",
  "S.Stream=arg()", "delete S.Stream", "S.call=arg()", "S.other=arg()", "Object.keys(S)",
  "Object.defineProperty(S,'Stream',{value:1})", "Object.getOwnPropertyDescriptor(S,'Stream')",
  "Z.createGzip", "'Gzip' in Z", "Z.Gzip=arg()", "delete Z.Gzip", "Object.keys(Z)"
]) test("unmodeled stream or zlib use stops only its branch: " + expression, () => {
  const result = run({ "entry.cjs": `
    const S=require("node:stream"), Z=require("zlib");
    let mark=0;
    function arg(){ mark++; return 42; }
    if(Math.random()<0.5){ try{${expression};}catch(e){mark=9;}mark=10; }
    else module.exports=S.Stream===S && Z===require("node:zlib");
  ` });
  if (!isForkedCompletion(result.completion)) throw Error("Expected a partial import: " + result.diagnostic);
  const [stop, ctx] = result.completion.consequent;
  expect(stop).toMatchObject({ type:"ExecutionBoundary", kind:"unsupported" });
  expect(ctx.value.scope.mark).toMatchObject({ value: expression.includes("arg()") ? 1 : 0 });
  expect(result.completion.alternate[0]).toMatchObject({ value:true });
  const events = effectPaths(ctx.value.effects, ctx.value.knowledge)[0].events
    .filter(event => event.call.operation !== "Math.random");
  if (expression === "S(arg())" || expression === "S.Stream.call(null,arg())") {
    expect(events.map(event => [event.kind,event.call.operation])).toEqual([["call","stream.Stream"]]);
    expect(events[0].call.args[0]).toMatchObject({ value:42 });
  } else expect(events).toHaveLength(0);
});

test("the CLI graph retains the stream self-reference", () => {
  write({ "entry.cjs": 'module.exports=require("node:stream");' });
  const child = spawnSync(process.env.PROPHET_NODE_BINARY || process.execPath,
    [resolve("bin/prophet.js"), "--", join(directory, "entry.cjs")],
    { encoding:"utf8", timeout:30000, env:{ ...process.env, NODE_OPTIONS:"", NODE_PATH:"" } });
  expect(child.error).toBeUndefined();
  expect(child.status).toBe(0);
  expect(child.stderr).toBe("");
  const { completion } = decodeGraph(JSON.parse(child.stdout));
  expect(completion.properties.Stream).toBe(completion);
}, 40000);

for(const [moduleName,key] of [["stream","length"],["stream","name"],["zlib","constants"],["zlib","Z_NO_FLUSH"]])
  test("unknown inherited write permissions on "+moduleName+"."+key+" retain siblings",()=>{
    const result=run({"entry.cjs":`
      function F(){}
      F.prototype=require("${moduleName}");
      if(Math.random()<0.5){
        const x=new F(); x.${key}=33;
        module.exports=x.${key}===33;
      }else module.exports=true;
    `});
    if(!isForkedCompletion(result.completion))throw Error("Expected a guarded prototype");
    expect(result.completion.consequent[0]).toMatchObject({type:"ExecutionBoundary",kind:"unsupported"});
    expect(result.completion.alternate[0]).toMatchObject({value:true});
  });

test("calling an opaque noncallable module throws after the argument effect",()=>{
  const result=run({"entry.cjs":`
    let n=0;
    try { require("zlib")(++n); } catch(e){ if(e instanceof TypeError)n++; }
    console.log(n===2?"ok":"bad");
    module.exports=n===2;
  `});
  if(!result.completion)throw Error(result.diagnostic);
  expect(result.completion).toMatchObject({value:true});
  expect(outputs(result.current)[0].join("")).toBe(nativeOutput());
});

for(const name of ["buffer","node:buffer"])test("inspect "+name+" exports before any allocation",()=>{
  const result=run({"entry.cjs":`
    const api=require("${name}");
    function keys(target) {
      let text="";
      for(const key in target) {
        if(!target.hasOwnProperty(key))continue;
        text+=key+"="+typeof target[key]+",";
      }
      return text;
    }
    console.log(keys(api));
    console.log(keys(api.Buffer));
    console.log(Object.keys(api).join(","));
    console.log(Object.keys(Buffer).join(","));
    module.exports=Buffer===api.Buffer && api===require("./again.cjs") &&
      api.kMaxLength===9007199254740991 && api.kStringMaxLength===536870888 &&
      Buffer.poolSize===65536 && api.INSPECT_MAX_BYTES===50 && api.Buffer.from===Buffer.from;
  `,"again.cjs":'module.exports=require("node:buffer");'});
  expect(result.status).toBe("evaluated");
  expect(result.completion).toMatchObject({value:true});
  expect(outputs(result.current)[0].join("")).toBe(nativeOutput());
});

for(const expression of ["api.Buffer=1","Buffer.from=1","api.INSPECT_MAX_BYTES=12",
  "delete Buffer.alloc","Object.getOwnPropertyDescriptor(api,'INSPECT_MAX_BYTES')",
  "Buffer.alloc(3)","new Buffer(2)","Buffer(1)","Buffer.prototype=1","Buffer.prototype.unknown","Buffer.prototype.toString.call({})",
  "Buffer.prototype.toString.call=1","Buffer.prototype.toString=1","Buffer.prototype.toString.unknown","Buffer.hasOwnProperty('name')",
  "Object.keys(api.constants)","api.constants.MAX_LENGTH","({...Buffer})","Object.assign({},Buffer)"])
  test("buffer API boundary "+expression,()=>{
    const result=run({"entry.cjs":`
      const api=require("buffer");
      if(Math.random()<0.5){ ${expression}; }
      else module.exports=api.Buffer===Buffer;
    `});
    if(!isForkedCompletion(result.completion))throw Error("Expected a fork: "+result.diagnostic);
    expect(result.completion.consequent[0]).toMatchObject({type:"ExecutionBoundary",kind:"unsupported"});
    expect(result.completion.alternate[0]).toMatchObject({value:true});
  });

test("host enumeration does not assume pristine inherited keys after a write",()=>{
  const result=run({"entry.cjs":`
    Object.prototype.additional = 1;
    if(Math.random()<0.5){ for(const key in Buffer){} }
    else module.exports=Object.keys(Buffer).length===12;
  `});
  if(!isForkedCompletion(result.completion))throw Error("Expected a guarded enumeration "+result.diagnostic);
  expect(result.completion.consequent[0]).toMatchObject({type:"ExecutionBoundary",kind:"unsupported"});
  expect(result.completion.alternate[0]).toMatchObject({value:true});
});

test("Buffer prototype retrieval and alias identity agree with pinned Node",()=>{
  const result=run({"entry.cjs":`
    const p=require("node:buffer").Buffer.prototype;
    const ok=p===Buffer.prototype && typeof p==="object" && typeof p.toString==="function";
    console.log(ok?"ok":"bad"); module.exports=ok;
  `});
  expect(result.completion).toMatchObject({value:true});
  expect(outputs(result.current)[0].join("")).toBe(nativeOutput());
});

test("module-sync resolution keeps the skipped sibling and stops before executing ESM", () => {
  write({
    "entry.cjs": `
      if(process.env.LOAD==="yes"){
        console.log("before");
        try { require("choice"); } catch(e) { console.log("caught"); }
      }
      module.exports=42;
    `,
    "node_modules/choice/package.json": JSON.stringify({exports:{".":{"module-sync":"./entry.mjs",default:"./other.cjs"}}}),
    "node_modules/choice/entry.mjs": 'console.log("executed"); export default 1;',
    "node_modules/choice/other.cjs": 'console.log("fallback");',
    "env.json": JSON.stringify({version:1,values:{},process:{envComplete:true,
      env:{LOAD:{select:{condition:{symbolic:"boolean"},then:"yes",else:"no"}}}}})
  });
  write({
    "yes.cjs": 'process.env.LOAD="yes";require("./entry.cjs");',
    "no.cjs": 'process.env.LOAD="no";require("./entry.cjs");'
  });
  expect(nativeOutput("yes.cjs")).toBe("before\nexecuted\n");
  expect(nativeOutput("no.cjs")).toBe("");
  const result=runFile({script:"entry.cjs",args:[],maxSteps:100000,runtime:"node@24.21.0",environment:"env.json"},directory);
  if (!isForkedCompletion(result.completion)) throw Error("Expected a partial module-sync import");
  const {state,consequent,alternate}=result.completion;
  expect(state).toBe("partial");
  expect(consequent[0]).toMatchObject({type:"ExecutionBoundary",kind:"unsupported",message:expect.stringContaining("ES modules")});
  expect(alternate[0]).toMatchObject({value:42});
  expect(outputs(consequent[1])).toEqual([["before\n"]]);
  expect(outputs(alternate[1])).toEqual([[]]);
});

test("crypto is the same opaque object across modules and both builtin spellings",()=>{
  const result=run({
    "entry.cjs":`
      const c=require("crypto"), alias=require("./alias");
      module.exports=typeof c==="object" && c!==null && alias===c &&
        c===require("node:crypto") && c!==require("zlib");
      console.log(module.exports?"same":"different");
    `,
    "alias.js":'module.exports=require("node:crypto");',
    "node_modules/crypto/index.js":'throw "package must not replace built-in";'
  });
  expect(nativeOutput()).toBe("same\n");
  expect(result.status).toBe("evaluated");
  expect(result.completion).toMatchObject({value:true});
  expect(outputs(result.current)).toEqual([["same\n"]]);
  expect(Array.from(result.input.sources.keys())).toEqual([join(directory,"entry.cjs"),join(directory,"alias.js")]);
});

for(const expression of [
  "c.createHash(arg())", "c.createHash", "c.createHash=arg()", "delete c.createHash", "c.unknown",
  "'createHash' in c", "Object.keys(c)", "Object.getOwnPropertyDescriptor(c,'createHash')",
  "Object.getPrototypeOf(c)", "Object.create(c)", "Object.defineProperty(c,'x',{value:1})"
])test("unmodeled crypto access stops in order beside a completed import "+expression,()=>{
  const result=run({"entry.cjs":`
    const c=require("node:crypto");
    function arg(){console.log("operand");return 1;}
    console.log("before");
    if(Math.random()<0.5){
      try{${expression};}catch(e){console.log("caught");}
      console.log("after");
    }else module.exports=c===require("crypto");
  `});
  if(!isForkedCompletion(result.completion))throw Error("Expected a partial import: "+result.diagnostic);
  const [stop,ctx]=result.completion.consequent;
  expect(stop).toMatchObject({type:"ExecutionBoundary",kind:"unsupported"});
  expect(outputs(ctx)).toEqual([expression==="c.createHash=arg()"?["before\n","operand\n"]:["before\n"]]);
  expect(result.completion.alternate[0]).toMatchObject({value:true});
  expect(outputs(result.completion.alternate[1])).toEqual([["before\n"]]);
});

test("crypto member lookup stops before call arguments in the public CLI graph",()=>{
  write({"entry.cjs":`
    const a=require("crypto"), b=require("node:crypto");
    if(Math.random()<0.5)a.createHash(console.log("argument"));
    else module.exports=a===b;
  `});
  const child=spawnSync(process.env.PROPHET_NODE_BINARY || process.execPath,
    [resolve("bin/prophet.js"),"--",join(directory,"entry.cjs")],
    {encoding:"utf8",timeout:30000,maxBuffer:8*1024*1024,env:{...process.env,NODE_OPTIONS:"",NODE_PATH:""}});
  expect(child.error).toBeUndefined();
  expect(child.status).toBe(2);
  expect(child.stderr).toContain("Unimplemented Node crypto API");
  const {completion}=decodeGraph(JSON.parse(child.stdout));
  if(!isForkedCompletion(completion))throw Error("Expected both paths in CLI output");
  expect(completion.consequent[0]).toMatchObject({type:"ExecutionBoundary",kind:"unsupported"});
  expect(outputs(completion.consequent[1])).toEqual([[]]);
  expect(completion.alternate[0]).toMatchObject({value:true});
},40000);

test("HTTP client exports preserve aliases without starting requests",()=>{
  const result=run({"entry.cjs":`
    const a=require("http"),b=require("node:https");
    module.exports=typeof a.get==="function" && typeof b.get==="function" &&
      typeof a.request==="function" && typeof b.request==="function" &&
      a.get===require("node:http").get && b.request===require("https").request &&
      a.get!==a.request && b.get!==b.request && a.get!==b.get && a.request!==b.request;
    console.log(module.exports?"same":"wrong");
  `});
  expect(nativeOutput()).toBe("same\n");
  expect(result.diagnostic).toBeUndefined();
  expect(outputs(result.current)).toEqual([["same\n"]]);
});

for(const protocol of ["http","https"])for(const method of ["get","request"]){
  const name=protocol+"."+method;
  test(name+" retains an invocation in the calling dependency and an untouched alternative",()=>{
    const result=run({
      "entry.cjs":'const check=require("check");module.exports=Math.random()<0.5?check():false;',
      "node_modules/check/package.json":'{"name":"check","version":"1.0.0","main":"index.js"}',
      "node_modules/check/index.js":`
        const client=require("node:${protocol}");
        module.exports=function check(){
          function arg(){console.log("argument");return "${protocol}://example.invalid/test";}
          try {client.${method}(arg(),function(){console.log("response");});}
          catch(e){console.log("caught");}
          console.log("after");
        };
      `
    });
    expect(result.status).toBe("analysis-stop");
    if(!isForkedCompletion(result.completion))throw Error("Missing client fork");
    const [[stop,active],[skip,idle]]=[result.completion.consequent,result.completion.alternate];
    expect(stop).toMatchObject({kind:"unsupported",message:"Unimplemented host operation '"+name+"'"});
    expect(skip).toMatchObject({value:false});
    expect(outputs(active)).toEqual([["argument\n"]]);
    expect(outputs(idle)).toEqual([[]]);
    const events=effectPaths(active.value.effects,active.value.knowledge)[0].events;
    const calls=events.filter(e=>e.call.operation===name);
    expect(calls.map(e=>e.kind)).toEqual(["call"]);
    expect(events[events.length-1]).toBe(calls[0]);
    expect(calls[0].call.origin.sourceFile).toBe(join(directory,"node_modules/check/index.js"));
    expect(calls[0].call.args[0]).toMatchObject({value:protocol+"://example.invalid/test"});
    expect(calls[0].call.args).toHaveLength(2);
    expect(effectPaths(idle.value.effects,idle.value.knowledge)[0].events.some(e=>e.call.operation===name)).toBe(false);
  });
  test(name+" sees no invocation when evaluation of the argument throws",()=>{
    const result=run({"entry.cjs":`
      const client=require("${protocol}");
      function fail(){throw 42;}
      try{client.${method}(fail());}catch(s){module.exports=s===42;}
    `});
    expect(result.diagnostic).toBeUndefined();
    expect(result.completion).toMatchObject({value:true});
    expect(effectPaths(result.current.value.effects)[0].events.some(e=>e.call.operation===name)).toBe(false);
  });
}

for(const domain of ["finite","open"])test("CLI preserves "+domain+" URL input at a transitive HTTPS call",()=>{
  const script="node_modules/client/node_modules/transport/index.js";
  const urls=["https://one.invalid/info","https://two.invalid/info"];
  write({
    "entry.cjs":'module.exports=require("client")();',
    "node_modules/client/package.json":'{"name":"client","version":"1.0.0","main":"index.js"}',
    "node_modules/client/index.js":'module.exports=require("transport");',
    "node_modules/client/node_modules/transport/package.json":'{"name":"transport","version":"1.0.0","main":"index.js"}',
    [script]:`
      const get=require("node:https").get;
      module.exports=function check(){
        if(process.env.MODE==="skip")return "offline";
        return get(process.env.DESTINATION);
      };
    `,
    "env.json":JSON.stringify({version:1,values:{},process:{env:{
      MODE:{select:{condition:{symbolic:"boolean"},then:"skip",else:"go"}},
      DESTINATION:domain==="finite"?{select:{condition:{symbolic:"boolean"},then:urls[0],else:urls[1]}}:{symbolic:"string"}
    },envComplete:true,stdout:"pipe",stderr:"pipe"}})
  });
  const child=spawnSync(process.env.PROPHET_NODE_BINARY || process.execPath,
    [resolve("bin/prophet.js"),"--environment","env.json","--","entry.cjs"],
    {encoding:"utf8",cwd:directory,timeout:30000,maxBuffer:8*1024*1024,env:{...process.env,NODE_OPTIONS:"",NODE_PATH:""}});
  expect(child.error).toBeUndefined();
  expect(child.stderr).toBe("prophet: Unimplemented host operation 'https.get'\n");
  expect(child.status).toBe(2);
  const graph=JSON.parse(child.stdout);
  expect(Object.keys(graph).sort()).toEqual(["nodes","roots"]);
  const {completion}=decodeGraph(graph);
  if(!isForkedCompletion(completion))throw Error("Expected a conditional call");
  const [[skip,idle],[stop,active]]=[completion.consequent,completion.alternate];
  expect(skip).toMatchObject({value:"offline"});
  expect(stop).toMatchObject({kind:"unsupported"});
  const events=(ctx:TExecutionContext)=>effectPaths(ctx.value.effects,ctx.value.knowledge)[0].events;
  expect(events(idle).map(e=>e.call.operation)).toEqual(["process.env.get","process.env.get"]);
  const trace=events(active);
  expect(trace.map(e=>e.kind)).toEqual(["call","return","call","return","call"]);
  expect(trace[4].call.operation).toBe("https.get");
  expect(trace[4].call.origin.sourceFile).toBe(join(directory,script));
  expect(trace[2].call.args[0]).toMatchObject({value:"DESTINATION"});
  const read=trace[3];
  if(read.kind!=="return")throw Error("Expected destination read");
  const url=trace[4].call.args[0];
  expect(url).toBe(read.value);
  const endpoints=choiceOf(url);
  if(domain==="open"){
    expect(endpoints).toBeUndefined();
    expect((url as {value?:string}).value).toBeUndefined();
  }else{
    if(!endpoints)throw Error("Expected both URLs");
    expect(resolveBoolean(endpoints.condition,active.value.knowledge)).toBeUndefined();
    expect([endpoints.consequent,endpoints.alternate].map(v=>(v as {value?:string}).value)).toEqual(urls);
  }
},30000);

test("an unsupported HTTP export retains a completed sibling before invocation",()=>{
  const result=run({"entry.cjs":`
    const http=require("node:http");
    module.exports=Math.random()<0.5?http.IncomingMessage:42;
  `});
  if(!isForkedCompletion(result.completion))throw Error("Expected a guarded HTTP lookup");
  expect(result.completion.consequent[0]).toMatchObject({kind:"unsupported"});
  expect(result.completion.alternate[0]).toMatchObject({value:42});
});
