import { execFileSync } from "child_process";
import { mkdtempSync, writeFileSync } from "fs";
import { copySync, removeSync } from "fs-extra";
import { tmpdir } from "os";
import { join } from "path";
import { effectPaths, isForkedCompletion } from "../src";
import { runFile } from "../src/cli/runtime";
import { resolveBoolean } from "../src/symbolic";
import { TESBoolean } from "../src/types";
import { assertPinnedNode } from "./commonjs/oracle";

let directory: string;
beforeAll(assertPinnedNode);
beforeEach(() => { directory = mkdtempSync(join(tmpdir(), "prophet-review-declared-env-")); });
afterEach(() => { removeSync(directory); });

function execute(source: string, env: object, values: object = {}) {
  writeFileSync(join(directory, "initial.json"), JSON.stringify({version:1, values, process:{env}}));
  writeFileSync(join(directory, "entry.cjs"), source);
  return runFile({script:"entry.cjs", environment:"initial.json", runtime:"node@24.21.0",
    args:[], maxEvents:0, maxSteps:100000}, directory);
}

test("explicit absence reaches tiny-invariant's lazy callback and empty strings stay present", () => {
  copySync(join(__dirname, "fixtures/tiny-invariant-1.3.3/package"), join(directory, "node_modules/tiny-invariant"));
  const result = execute(`
    const invariant = require('tiny-invariant');
    const env = require('process').env;
    let calls = 0;
    try { invariant(false, function(){ calls++; return env.DETAIL; }); }
    catch (e) { module.exports = calls === 1 && env.NODE_ENV === undefined &&
      env.EMPTY === "" && env.detail === "lower" && e.message === "Invariant failed: α=2"; }
  `, {NODE_ENV:null, EMPTY:"", DETAIL:"α=2", detail:"lower"});
  const native = execFileSync(process.env.PROPHET_NODE_BINARY || process.execPath, [
    "--no-global-search-paths", "-e", "process.stdout.write(JSON.stringify(require('./entry.cjs')))"],
    {cwd:directory, encoding:"utf8", timeout:10000, env:{EMPTY:"", DETAIL:"α=2", detail:"lower"}});
  expect(JSON.parse(native)).toBe(true);
  expect(result.status).toBe("evaluated");
  expect(result.completion).toMatchObject({value:true});
});

for (const operation of ["env.PATH", "env.MODE = 'other'", "env.ABSENT = ''", "env.UNLISTED = 1",
  "process.env = {}", "Object.keys(env)"]) {
  test("unsupported process access keeps the normal sibling and prior output for " + operation, () => {
    const result = execute(`
      const env = process.env;
      if (env.MODE === 'stop') {
        console.log('before');
        try { ${operation}; } catch (error) { console.log('caught'); }
        console.log('after');
      }
      module.exports = env.ABSENT === undefined && env.MODE === 'continue';
    `, {MODE:{select:{condition:{ref:"flag"},then:"stop",else:"continue"}}, ABSENT:null}, {flag:{symbolic:"boolean"}});
    expect(result.status).toBe("analysis-stop");
    const fork = result.completion;
    if (!isForkedCompletion(fork)) throw new Error(result.diagnostic || "missing partial fork");
    expect(fork.state).toBe("partial");
    const flag = (result.initial.value.global.hostSlots!["node.environment"] as any).values.get("flag") as TESBoolean;
    const observed: boolean[] = [];
    for (const [value, context] of [fork.consequent, fork.alternate]) {
      const stopped = resolveBoolean(flag, context.value.knowledge);
      if (stopped === undefined) throw new Error("Lost mode correlation");
      observed.push(stopped);
      if (stopped) expect(value).toMatchObject({type:"ExecutionBoundary",kind:"unsupported"});
      else expect(value).toMatchObject({type:"boolean",value:true});
      const paths = effectPaths(context.value.effects, context.value.knowledge);
      expect(paths).toHaveLength(1);
      expect(paths[0].events.filter(event => event.kind === "call" && event.call.operation === "console.log")
        .map(event => (event.call.args[0] as {value:string}).value)).toEqual(stopped ? ["before"] : []);
    }
    expect(observed.sort()).toEqual([false,true]);
  });
}

test("partial env never imports analyzer variables and repeated runs have separate process objects", () => {
  const name = "PROPHET_ENV_REVIEW_LOCAL";
  const old = process.env[name];
  process.env[name] = "ambient";
  try {
    const source = "module.exports = process.env." + name + ";";
    const explicit = execute(source,{[name]:"declared"});
    expect(explicit.completion).toMatchObject({value:"declared"});
    const omitted = execute(source,{});
    expect(omitted.status).toBe("analysis-stop");
    expect(omitted.completion).toMatchObject({type:"ExecutionBoundary",kind:"unsupported"});
    expect(explicit.initial.value.global.properties.process).not.toBe(omitted.initial.value.global.properties.process);
    expect(execute(source,{[name]:null}).completion).toMatchObject({type:"undefined"});
  } finally {
    if (old === undefined) delete process.env[name];
    else process.env[name] = old;
  }
});

test("env values participate in literal and expanded-work limits before materialization", () => {
  const full = "a".repeat(16384);
  expect(execute("module.exports = process.env.D.length;", {A:full,B:full,C:full,D:full}).completion)
    .toMatchObject({value:16384});
  expect(() => execute("",{A:full,B:full,C:full,D:full,E:"1"})).toThrow(/literal bytes/);
  const values: Record<string,object> = {v0:{symbolic:"string"}};
  for (let i = 1; i <= 7; i++) {
    const ref = {ref:"v"+(i-1)};
    values["v"+i] = {select:{condition:{symbolic:"boolean"},then:ref,else:ref}};
  }
  const ref = {ref:"v7"};
  expect(() => execute("",{A:ref,B:ref,C:ref,D:ref,E:ref}, values)).toThrow(/expanded work/);
  expect(() => execute("",{KEY:{select:{condition:true, then:"valid", else:{ref:"invalid"}}}},
    {invalid:"bad\0key"})).toThrow(/without NUL/);
});

test("a shared open string preserves alias equality and leaves a particular spelling uncertain", () => {
  const inputs = {LEFT:{ref:"text"}, RIGHT:{ref:"text"}};
  const values = {text:{symbolic:"string"}};
  const same = execute("module.exports = process.env.LEFT === require('process').env.RIGHT;", inputs, values);
  expect(same.status).toBe("evaluated");
  expect(same.completion).toMatchObject({type:"boolean",value:true});
  const unknown = execute("module.exports = process.env.LEFT === 'value';",inputs,values);
  expect(unknown.status).toBe("evaluated");
  expect(unknown.completion).toMatchObject({type:"boolean",value:undefined});
});
