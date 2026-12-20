import { createHash } from "crypto";
import { readFileSync, utimesSync } from "fs";
import { runFile } from "../src/cli/runtime";
import { join } from "path";
import { createCommonJSLoader, createFileSystemModel, effectPaths, fileSystemDirectory, fileSystemFile,
  isForkedCompletion, nodeInitialExecutionContext } from "../src";
import { ESBoolean } from "../src/boolean/ESBoolean";
import { ExecutionContext } from "../src/execution-context/ExecutionContext";
import { ESObject } from "../src/Object";
import { assertPinnedNode, nodeModuleObservation, withModuleGraphFixture } from "./commonjs/oracle";

beforeAll(assertPinnedNode);

function load(source: string) {
  const fs = createFileSystemModel({ root: fileSystemDirectory({ "entry.cjs": fileSystemFile(source) }), cwd: "/" });
  const context = ExecutionContext({ ...nodeInitialExecutionContext.value, global: ESObject({
    ...nodeInitialExecutionContext.value.global.properties, flag: ESBoolean()
  }) });
  const loader = createCommonJSLoader({ "/entry.cjs": source }, { builtins: { fs: fs.module } });
  return loader.load("/entry.cjs", context);
}

const setup = 'const fs=require("fs"), C=fs.Stats, p=C.prototype, raw=p.constructor, base=Object.getPrototypeOf(p);';
function compare(source: string) {
  withModuleGraphFixture({ "entry.cjs": source }, (_, directory) => {
    expect(nodeModuleObservation(join(directory, "entry.cjs"))).toEqual({
      kind: "return", value: { type: "boolean", value: true }
    });
  });
  const [done, after] = load(source);
  expect(done).toMatchObject({ value: true });
  return effectPaths(after.value.effects)[0].events.filter(e => e.kind === "call").map(e => e.call.operation);
}

test("fs.Stats is the public deprecation wrapper, distinct from the prototype constructor", () => {
  expect(compare(setup + `
    module.exports = typeof C==="function" && require("node:fs").Stats===C && "Stats" in fs &&
      C instanceof Function && C.name==="deprecated" && C.length===14 && raw!==C &&
      raw.name==="Stats" && raw.length===14 && raw.prototype===p && Object.getPrototypeOf(C)===raw &&
      Object.getPrototypeOf(raw)===base.constructor && base.constructor.name==="StatsBase" &&
      base.constructor.length===10 && base.constructor.prototype===base &&
      Object.getPrototypeOf(base.constructor)===Function.prototype && Object.getPrototypeOf(base)===Object.prototype &&
      !(p instanceof C) && !(null instanceof C) && !({} instanceof C);
  `)).toEqual([]);
  const ref='module.exports=require("fs").Stats;';
  expect(load(ref)[0]).not.toBe(load(ref)[0]);
});

test("fresh file and directory results share the native Stats chain and methods", () => {
  expect(compare(setup + `
    const file=fs.statSync(__filename), dir=fs.statSync(__dirname);
    module.exports=file!==fs.statSync(__filename) && file instanceof C && dir instanceof C &&
      file instanceof raw && dir instanceof base.constructor && file instanceof Object &&
      Object.getPrototypeOf(dir)===p && Reflect.getPrototypeOf(file)===p && file.constructor===raw &&
      dir.isDirectory===base.isDirectory && file.isFile===p.isFile && file.isFile() && dir.isDirectory();
  `)).toEqual(["fs.statSync","fs.statSync","fs.statSync","fs.Stats.isFile","fs.Stats.isDirectory"]);
});

test("instanceof preserves the branch distinction even with a lookalike", () => {
  const [done] = load(setup + `
    const value=flag?fs.statSync(__filename):{constructor:raw,isFile:p.isFile};
    module.exports=(value instanceof C)===flag;`);
  expect(done).toMatchObject({value:true});
});

for (const expr of [
  "new C(arg())", "C(arg())", "raw.call(null,arg())", "new base.constructor(arg())",
  "fs.Stats=arg()", "C.prototype=arg()", "p.constructor=arg()", "base.isFile=arg()",
  "C.name=arg()", "raw.length=arg()", "p.mtime", "p.isSocket", "fs.statSync(__filename).uid",
  "Object.getOwnPropertyDescriptor(C,'prototype')", "Object.getOwnPropertyDescriptor(p,'constructor')",
  "p.isFile()", "base.isDirectory.call({})", "p.isFile.call=arg()", "p.isFile=arg()",
  "F.prototype=p;new F()", "F.prototype=fs.statSync(__filename);new F()",
  "F.prototype=C;new F()", "F.prototype=p.isDirectory;new F()", "delete fs.Stats"
]) test("Stats stops after the argument effects and retains a sibling for "+expr, () => {
  const [done] = load(setup + `
    function F(){}
    let mark=0;
    function arg(){mark++;return 1;}
    if(flag){try{${expr};}catch(e){mark=9;}mark=10;}
    else module.exports=42;
  `);
  if (!isForkedCompletion(done)) throw Error("expected guarded operation");
  expect(done.consequent[0]).toMatchObject({type:"ExecutionBoundary",kind:"unsupported"});
  expect(done.consequent[1].value.scope.mark).toMatchObject({value:expr.includes("arg()")?1:0});
  expect(done.alternate[0]).toMatchObject({value:42});
});

// A fractional millisecond distinguishes the native Stats Date from
// new Date(stat.mtimeMs), which truncates instead of rounding.
for (const seconds of [1700000000, 1700000000.00025, 1700000000.00075]) {
  test("unchanged etag 1.8.1 builds the observed weak tag at " + seconds, () => {
    const sources: Record<string,string> = {
      "entry.cjs": 'module.exports=require("etag")(require("fs").statSync(__filename));'
    };
    for (const [path, hash] of [
      ["node_modules/etag/package.json", "836b9a5dd1c6af638f4602e83e2568277f9ab1f457db0b95d949c2a4ddb0462a"],
      ["node_modules/etag/index.js", "a95a23b9a60726a4522b768c88ad73a7ea2c539d220068227f5510a8ee2008ae"]
    ]) {
      const bytes = readFileSync(path);
      expect(createHash("sha256").update(bytes).digest("hex")).toBe(hash);
      sources[path] = bytes.toString("utf8");
    }
    withModuleGraphFixture(sources, (files, directory) => {
      const filename = join(directory, "entry.cjs");
      utimesSync(filename, 1700000000, seconds);
      const observed = nodeModuleObservation(filename);
      expect(observed).toMatchObject({ kind: "return", value: { type: "string", value: expect.stringMatching(/^W\/"[a-f0-9]+-[a-f0-9]+"$/) } });
      const cli = runFile({script:"entry.cjs", args:[], maxSteps:100000, runtime:"node@24.21.0"},directory);
      expect(cli.status).toBe("evaluated");
      expect(observed).toEqual({ kind:"return", value:{ type:"string", value:(cli.completion as {value:string}).value } });
      expect(Array.from(cli.input.sources.keys())).toEqual(Object.keys(files));
      const calls = effectPaths(cli.current.value.effects)[0].events.filter(e=>e.kind==="call");
      expect(calls.map(e=>e.call.operation)).toEqual(["fs.statSync","Date.prototype.getTime"]);
    });
  });
}
