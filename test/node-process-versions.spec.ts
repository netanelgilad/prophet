import { spawnSync } from "child_process";
import { createHash } from "crypto";
import { readFileSync } from "fs";
import { join, resolve } from "path";
import { effectPaths, isExecutionBoundary, isForkedCompletion } from "../src";
import { runFile } from "../src/cli/runtime";
import { dataAttributes, getProperties } from "../src/execution-context/Heap";
import { createProcessModel } from "../src/node/process";
import { WithProperties } from "../src/types";
import { assertPinnedNode, nodeModuleObservation, withModuleGraphFixture } from "./commonjs/oracle";
import { decodeGraph } from "./decode-cli-graph";

beforeAll(assertPinnedNode);
function run(directory: string, environment?: string) {
  return runFile({ script: "entry.cjs", args: [], maxSteps: 100000, runtime: "node@24.21.0", environment }, directory);
}

function native(directory: string) {
  expect(nodeModuleObservation(join(directory, "entry.cjs"))).toEqual({ kind: "return", value: { type: "boolean", value: true } });
}

test("the target release is shared across process aliases", () => {
  withModuleGraphFixture({
    "entry.cjs": `
      const p=require("node:process"), v=p.versions, version=v.node;
      const triple=version.split(".").map(Number);
      module.exports=v===process.versions && v===require("./alias") && "versions" in p && "node" in v &&
        version==="24.21.0" && triple[0]===24 && triple[1]===21 && triple[2]===0;
    `,
    "alias.js": 'module.exports=require("process").versions;'
  }, (_, directory) => {
    native(directory);
    const result = run(directory);
    expect(result.completion).toMatchObject({ value: true });
    const p = result.initial.value.global.properties.process as WithProperties;
    const v = getProperties(p, result.initial).versions as WithProperties;
    expect(getProperties(p, result.current).versions).toBe(v);
    for (const [target, key] of [[p, "versions"], [v, "node"]] as [WithProperties, string][]) {
      expect(dataAttributes(target, result.initial)!.get(key)).toMatchObject({
        writable: { value: false }, enumerable: { value: true }, configurable: { value: true }
      });
    }
  });
});

test("strict and sloppy writes preserve both pinned data properties after evaluating the RHS", () => {
  withModuleGraphFixture({
    "entry.cjs": `
    const p=require("process"),v=p.versions;
    let count=0;
    const a=(v.node=++count), b=(p.versions=++count);
    function strict(){
      "use strict";
      try{v.node=++count;}catch(e){if(e instanceof TypeError)count++;}
      try{p.versions=++count;}catch(e){if(e instanceof TypeError)count++;}
    }
    strict();
    module.exports=count===6 && a===1 && b===2 && v===process.versions && v.node==="24.21.0";
  `}, (_, directory) => {
    native(directory);
    expect(run(directory).completion).toMatchObject({ value: true });
  });
});

test("native version descriptors agree with the shared versions object in the CLI graph", () => {
  withModuleGraphFixture({
    "native.cjs": `
      const p=process,v=p.versions;
      const a=Object.getOwnPropertyDescriptor(p,"versions"), b=Object.getOwnPropertyDescriptor(v,"node");
      module.exports=a.value===v && b.value==="24.21.0" && !a.writable && !b.writable &&
        a.enumerable && b.enumerable && a.configurable && b.configurable;
    `,
    "entry.cjs": `
      const p=require("process"),v=p.versions;
      if(Math.random()<0.5)p.cwd=function(){return "/virtual";};
      v.node="changed";p.versions={};
      module.exports=require("node:process").versions;
    `
  }, (_, directory) => {
    expect(nodeModuleObservation(join(directory, "native.cjs"))).toEqual({ kind: "return", value: { type: "boolean", value: true } });
    const cli = spawnSync(process.env.PROPHET_NODE_BINARY || process.execPath,
      [resolve("bin/prophet.js"), "--", "entry.cjs"], {
        cwd: directory, encoding: "utf8", timeout: 30000,
      maxBuffer: 8 * 1024 * 1024, env: { ...process.env, NODE_OPTIONS: "", NODE_PATH: "" }
    });
    expect(cli.status).toBe(0);
    expect(cli.stderr).toBe("");
    const { initial, current, completion } = decodeGraph(JSON.parse(cli.stdout));
    const p = initial.value.global.properties.process;
    expect(getProperties(p, initial).versions).toBe(completion);
    expect(getProperties(p, current).versions).toBe(completion);
    expect(getProperties(completion, current).node).toMatchObject({ value: "24.21.0" });
    expect(dataAttributes(p, current)!.get("versions")!.writable.value).toBe(false);
  });
}, 40000);

test("an embedding without a declared Node release leaves versions unknown", () => {
  const model = createProcessModel({ cwd: "/", launch: { entryPath: "/entry.cjs", args: [] } });
  expect(model.initialHeap && model.initialHeap.get(model.process)).toBeUndefined();
  expect(model.process.properties.versions).toBeUndefined();
});

for (const expression of [
  "p.version", "v.v8", "v.modules", "'openssl' in v", "v.v8=1",
  "Object.keys(p)", "Object.keys(v)", "Object.getOwnPropertyDescriptor(v,'node')",
  "Object.getOwnPropertyDescriptor(p,'versions')", "delete p.versions", "delete v.node", "Object.defineProperty(v,'node',{value:1})",
  "Object.create(v)", "F.prototype=v; new F()"
]) test("a partial version query preserves the sibling and environment presence for " + expression, () => {
  withModuleGraphFixture({
    "entry.cjs": `
      const p=require("process"),v=p.versions;
      let mark=0;
      function F(){mark++;}
      if(process.env.OBSERVE==="yes"){
        try{${expression};}catch(e){mark++;}
        mark++;
      }
      module.exports=process.env.OBSERVE===undefined && mark===0 && v.node==="24.21.0";
    `,
    "env.json": JSON.stringify({
      version: 1, values: {}, process: {
        env: { OBSERVE: { select: { condition: { symbolic: "boolean" }, then: "yes", else: null } } }
      }
    })
  }, (_, directory) => {
    const result = run(directory, "env.json");
    const done = result.completion;
    if (!isForkedCompletion(done)) throw Error("Expected a partial result: " + result.diagnostic);
    expect(done.consequent[0]).toMatchObject({ kind: "unsupported" });
    expect(done.consequent[1].value.scope.mark).toMatchObject({ value: 0 });
    expect(done.alternate[0]).toMatchObject({ value: true });
  });
});

test("unchanged iconv-lite 0.4.24 selects stream support via the Node release", () => {
  const sources: Record<string, string> = {
    "entry.cjs": 'module.exports=require("iconv-lite").supportsStreams===true;'
  };
  for (const [file, sha] of [
    ["safer-buffer/package.json", "4247a3a63c45a6a7ced1557fe4dd9d2a163af4915d594b95e5867b69a53edb52"],
    ["safer-buffer/safer.js", "37f9716144105051ab302f6a0c30a52ff5de7269b9e1173ac22be798fc11ccad"],
    ["iconv-lite/package.json", "6f7c96c32f7d6e0498be71b0ccedaf298bb00ab4dd40c1d63655ec53477db384"],
    ["iconv-lite/lib/index.js", "77d20e2fd5bcd9e324fb6cfdb909cd06fdaf6a91769adffcf4d7c4c066cce4c3"],
    ["iconv-lite/lib/bom-handling.js", "c230d25d8e7fbb50960c634b636b71327c409e9a77e67fe9446b566bdcea362d"],
    ["iconv-lite/lib/streams.js", "25a423eaf41f8dc6bc40cb28189a24e2d63b990ed72c824940bed55d0264ea6d"],
    ["iconv-lite/lib/extend-node.js", "7b86aebd7175d940c50f60eac1981490962855d9723bf971981ddd703ba6af43"]
  ]) {
    const path = "node_modules/" + file;
    const source = readFileSync(path, "utf8");
    expect(createHash("sha256").update(source).digest("hex")).toBe(sha);
    sources[path] = source;
  }
  withModuleGraphFixture(sources, (_, directory) => {
    native(directory);
    const result = run(directory);
    expect(result.diagnostic).toBe("Object.create requires a null or ordinary prototype");
    if (!isExecutionBoundary(result.completion)) throw Error("Expected a guarded prototype use");
    expect(result.completion.kind).toBe("unsupported");
    // The CommonJS wrapper shifts the call on streams.js:37 one line.
    expect(result.completion.frames[0]).toMatchObject({
      sourceFile: join(directory, "node_modules/iconv-lite/lib/streams.js"),
      node: { type:"CallExpression", loc:{start:{line:38}}, callee:{property:{name:"create"}} }
    });
    expect(effectPaths(result.current.value.effects)[0].events.some(
      event => event.call.operation === "stream.Transform")).toBe(false);
    expect(result.input.sources.has(join(directory, "node_modules/iconv-lite/lib/streams.js"))).toBe(true);
    expect(result.input.sources.has(join(directory, "node_modules/iconv-lite/lib/extend-node.js"))).toBe(false);
  });
});
