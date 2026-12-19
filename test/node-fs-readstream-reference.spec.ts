import { runFile } from "../src/cli/runtime";
import { createHash } from "crypto";
import { readFileSync } from "fs";
import { join } from "path";
import { createCommonJSLoader, createFileSystemModel, effectPaths, fileSystemDirectory,
  isExecutionBoundary, isForkedCompletion, nodeInitialExecutionContext } from "../src";
import { ESBoolean } from "../src/boolean/ESBoolean";
import { ExecutionContext } from "../src/execution-context/ExecutionContext";
import { createEventEmitterModel } from "../src/node/events";
import { ESObject } from "../src/Object";
import { assertPinnedNode, nodeModuleObservation, withModuleGraphFixture } from "./commonjs/oracle";

beforeAll(assertPinnedNode);

function load(source: string) {
  const fs = createFileSystemModel({ root: fileSystemDirectory({}) });
  const context = ExecutionContext({ ...nodeInitialExecutionContext.value, global: ESObject({
    ...nodeInitialExecutionContext.value.global.properties, flag: ESBoolean()
  }) });
  const loader = createCommonJSLoader({ "/entry.cjs": source }, { builtins: { fs: fs.module } });
  const [done, after] = loader.load("/entry.cjs", context);
  expect(fs.createdReadStreams).toHaveLength(0);
  return { done, after };
}

test("ReadStream is one callable reference per filesystem across imports, distinct from the factory", () => {
  const source = `
    const fs=require("fs"), ctor=fs.ReadStream;
    module.exports=typeof ctor==="function" && ctor===fs.ReadStream &&
      ctor===require("node:fs").ReadStream && ctor!==fs.createReadStream && "ReadStream" in fs;
  `;
  withModuleGraphFixture({ "entry.cjs": source }, (_, directory) => {
    expect(nodeModuleObservation(join(directory, "entry.cjs"))).toEqual({
      kind: "return", value: { type: "boolean", value: true }
    });
  });
  const { done, after } = load(source);
  expect(done).toMatchObject({ value: true });
  expect(effectPaths(after.value.effects)[0].events).toEqual([]);
  const ref='module.exports=require("fs").ReadStream;';
  expect(load(ref).done).not.toBe(load(ref).done);
});

for (const expression of [
  "C(arg())", "C.call(null,arg())", "new C(arg())", "C.prototype", "C.name", "C.length",
  "({}) instanceof C", "C instanceof Function", "C.prototype=arg()", "C.extra=arg()",
  "fs.ReadStream=arg()", "delete fs.ReadStream", "fs.FileReadStream",
  "Object.prototype.hasOwnProperty.call(fs,'ReadStream')", "Object.getOwnPropertyDescriptor(fs,'ReadStream')"
]) test("ReadStream guard retains the skipped branch: "+expression, () => {
  const { done } = load(`
    const fs=require("node:fs"), C=fs.ReadStream;
    let mark=0;
    function arg(){mark++;return "/not-opened";}
    if(flag){try{${expression};}catch(e){mark=9;}mark=10;}
    else module.exports=42;
  `);
  if (!isForkedCompletion(done)) throw Error("expected guarded stream operation");
  const [stop, ctx] = done.consequent;
  expect(stop).toMatchObject({ type:"ExecutionBoundary", kind:"unsupported" });
  expect(ctx.value.scope.mark).toMatchObject({ value:expression.includes("arg()") ? 1 : 0 });
  expect(done.alternate[0]).toMatchObject({ value:42 });
  const events = effectPaths(ctx.value.effects, ctx.value.knowledge)[0].events;
  if (expression === "C(arg())" || expression === "C.call(null,arg())") {
    expect(events.map(e => [e.kind, e.call.operation])).toEqual([["call", "fs.ReadStream"]]);
    expect(events[0].call.args[0]).toMatchObject({ value:"/not-opened" });
  } else expect(events).toHaveLength(0);
});

test("unchanged destroy 1.2.0 imports in the CLI and stops when the embedding omits stream", () => {
  const sources: Record<string,string> = { "entry.cjs": 'module.exports=typeof require("destroy")==="function";' };
  for (const [path, hash] of [
    ["node_modules/destroy/package.json", "f865b50652dc062f43142e01f55db2760cc10d255bd05afd232e738999c58188"],
    ["node_modules/destroy/index.js", "b54f50db059987726ce2bdadca5d66a1e3ceef183aa5f43ce61aa53f05c36cb7"]
  ]) {
    const bytes=readFileSync(path);
    expect(createHash("sha256").update(bytes).digest("hex")).toBe(hash);
    sources[path]=bytes.toString("utf8");
  }
  withModuleGraphFixture(sources, (files, directory) => {
    const entry=join(directory, "entry.cjs");
    expect(nodeModuleObservation(entry)).toEqual({ kind:"return", value:{ type:"boolean", value:true } });
    const cli=runFile({script:"entry.cjs", args:[], maxSteps:100000, runtime:"node@24.21.0"},directory);
    expect(cli.status).toBe("evaluated");
    expect(cli.completion).toMatchObject({value:true});
    expect(Array.from(cli.input.sources.keys())).toEqual(Object.keys(files));
    expect(effectPaths(cli.current.value.effects)[0].events).toEqual([]);
    const fs=createFileSystemModel({ root:fileSystemDirectory({}) });
    const loader=createCommonJSLoader(files, { builtins:{fs:fs.module, events:createEventEmitterModel().module} });
    const [done, after]=loader.load(entry, nodeInitialExecutionContext);
    if(!isExecutionBoundary(done)) throw Error("expected the next missing builtin");
    expect(done.kind).toBe("unsupported");
    expect(done.message).toContain("no model registered for 'stream'");
    expect(done.frames[0]).toMatchObject({sourceFile:join(directory,"node_modules/destroy/index.js"),
      node:{type:"CallExpression", arguments:[{value:"stream"}]}});
    expect(effectPaths(after.value.effects)[0].events).toEqual([]);
    expect(fs.createdReadStreams).toHaveLength(0);
  });
});

test("the factory's stream does not imply a modeled ReadStream brand", () => {
  const fs = createFileSystemModel({ root: fileSystemDirectory({}) });
  const [done, after] = createCommonJSLoader({ "/entry.cjs": `
    const fs = require("fs");
    const s = fs.createReadStream("/file");
    module.exports = s instanceof fs.ReadStream;
  ` }, { builtins: { fs: fs.module } }).load("/entry.cjs", nodeInitialExecutionContext);
  expect(done).toMatchObject({ type: "ExecutionBoundary", kind: "unsupported" });
  expect(fs.createdReadStreams).toHaveLength(1);
  expect(effectPaths(after.value.effects)[0].events.map(e => [e.kind, e.call.operation]))
    .toEqual([["call","fs.createReadStream"], ["return","fs.createReadStream"]]);
});
