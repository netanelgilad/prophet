import { execFileSync } from "child_process";
import { mkdtempSync, writeFileSync } from "fs";
import { copySync, removeSync } from "fs-extra";
import { tmpdir } from "os";
import { join } from "path";
import { effectPaths, isForkedCompletion } from "../src";
import { runFile } from "../src/cli/runtime";
import { assume, resolveBoolean } from "../src/symbolic";
import { getProperties, ownPropertyPresence } from "../src/execution-context/Heap";
import { TESBoolean, WithProperties } from "../src/types";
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

test("a shared guard controls environment presence, including the empty string, through aliases and joins", () => {
  const source = `
    const alias = require("node:process").env;
    const hit = "FEATURE" in alias;
    const box = {};
    if (hit) box.value=process.env.FEATURE;
    else box.value=alias.BACKUP;
    module.exports = {
      hit, missing: alias.FEATURE === undefined,
      proof: hit ? box.value==="" && !("BACKUP" in alias) :
        box.value==="fallback" && process.env.BACKUP==="fallback"
    };
  `;
  const condition = {ref:"on"};
  const result = execute(source, {
    FEATURE:{select:{condition,then:"",else:null}},
    BACKUP:{select:{condition,then:null,else:"fallback"}}
  },{on:{symbolic:"boolean"}});
  expect(result.status).toBe("evaluated");
  const initial = result.initial.value.global;
  const flag = (initial.hostSlots!["node.environment"] as any).values.get("on") as TESBoolean;
  const env = (initial.properties.process as WithProperties).properties.env as WithProperties;
  expect(result.initial.value.heap!.get(env)!.presence!.FEATURE).toBe(flag);
  const answer = getProperties(result.completion as WithProperties,result.current);
  expect(resolveBoolean(answer.hit as TESBoolean)).toBeUndefined();
  const paths = effectPaths(result.current.value.effects);
  expect(paths).toHaveLength(2);
  for (const present of [true,false]) {
    const facts = assume([],flag,present);
    const node = execFileSync(process.env.PROPHET_NODE_BINARY || process.execPath,
      ["--no-global-search-paths","-e","process.stdout.write(JSON.stringify(require('./entry.cjs')))"],
      {cwd:directory,encoding:"utf8",timeout:10000,env:present ? {FEATURE:""} : {BACKUP:"fallback"}});
    const reference = JSON.parse(node);
    expect(reference).toEqual({hit:present, missing:!present, proof:true});
    for (const key of Object.keys(reference)) {
      expect(resolveBoolean(answer[key] as TESBoolean,facts)).toBe(reference[key]);
    }
    for (const context of [result.initial,result.current]) {
      expect(resolveBoolean(ownPropertyPresence(env,"FEATURE",context),facts)).toBe(present);
      expect(resolveBoolean(ownPropertyPresence(env,"BACKUP",context),facts)).toBe(!present);
    }
    const path = paths.find(p=>resolveBoolean(flag,p.knowledge)===present)!;
    expect(path.events[0].call.operation).toBe("process.env.has");
    const reads = path.events.filter(e=>e.kind==="call" && e.call.operation==="process.env.get");
    expect((reads[0].call.args[0] as {value:string}).value).toBe(present ? "FEATURE" : "BACKUP");
  }
});

test("nested absence follows both guards and preserves a named unknown string when present", () => {
  const result = execute(`
    const e = process.env;
    module.exports = {present:"OPTION" in e, missing:e.OPTION===undefined,
      same:e.OPTION===e.OPEN, other:e.OPTION==="other"};
  `, {OPTION:{select:{condition:{ref:"a"},
    then:{select:{condition:{ref:"b"},then:null,else:{ref:"text"}}},
    else:{select:{condition:{ref:"b"},then:"other",else:null}}}},OPEN:{ref:"text"}},
  {a:{symbolic:"boolean"},b:{symbolic:"boolean"},text:{symbolic:"string"}});
  expect(result.status).toBe("evaluated");
  const names = (result.initial.value.global.hostSlots!["node.environment"] as any).values;
  const answer = getProperties(result.completion as WithProperties,result.current);
  for (const a of [true,false]) for (const b of [true,false]) {
    const facts = assume(assume([],names.get("a"),a),names.get("b"),b);
    expect(resolveBoolean(answer.present as TESBoolean,facts)).toBe(a!==b);
    expect(resolveBoolean(answer.missing as TESBoolean,facts)).toBe(a===b);
    expect(resolveBoolean(answer.same as TESBoolean,facts)).toBe(a===b ? false : a ? true : undefined);
    expect(resolveBoolean(answer.other as TESBoolean,facts)).toBe(a===b ? false : a ? undefined : true);
  }
});

test("conditional absence cannot authorize unknown reads, mutation or enumeration", () => {
  const opt = {select:{condition:{ref:"on"},then:"yes",else:null}};
  for (const operation of ["e.A='x'", "Object.keys(e)", "e.UNKNOWN"]) {
    const result = execute(`const e=process.env; if ("A" in e) { ${operation}; }
      module.exports = e.A === undefined;`, {A:opt},{on:{symbolic:"boolean"}});
    expect(result.status).toBe("analysis-stop");
    const fork = result.completion;
    if (!isForkedCompletion(fork)) throw Error("missing conditional stop");
    expect(fork.consequent[0]).toMatchObject({type:"ExecutionBoundary",kind:"unsupported"});
    expect(fork.alternate[0]).toMatchObject({value:true});
  }
});

test("validate null only as a process.env value arm, including unreachable alternatives", () => {
  for (const bad of [true,42,{ref:"missing"},{symbolic:"boolean"},"bad\0",
    {select:{condition:null,then:"yes",else:null}},
    {select:{condition:"text",then:null,else:null}}]) {
    expect(()=>execute("",{A:{select:{condition:true,then:null,else:bad}}})).toThrow(/Environment input/);
  }
  expect(()=>execute("",{A:{ref:"invalid"}},{invalid:{select:{condition:true,then:"ok",else:null}}}))
    .toThrow(/Environment input/);
  expect(execute('module.exports = !("A" in process.env) && process.env.A===undefined;',
    {A:{select:{condition:{symbolic:"boolean"},then:null,else:null}}}).completion).toMatchObject({value:true});
  const values: Record<string,object> = {b0:{symbolic:"boolean"}};
  for (let i=1;i<=7;i++) {
    const ref={ref:"b"+(i-1)};
    values["b"+i]={select:{condition:false,then:ref,else:ref}};
  }
  const item={select:{condition:{ref:"b7"},then:null,else:null}};
  expect(()=>execute("",{A:item,B:item,C:item,D:item,E:item},values)).toThrow(/expanded work/);
});

test("a repeated environment guard cannot admit an unreachable value", () => {
  const condition={ref:"on"};
  const result=execute(`
    const env=process.env;
    module.exports = !("NEVER" in env) && env.NEVER===undefined &&
      ("ALWAYS" in env) && env.ALWAYS==="ok";
  `,{
    NEVER:{select:{condition,then:{select:{condition,then:null,else:"impossible"}},else:null}},
    ALWAYS:{select:{condition,then:{select:{condition,then:"ok",else:null}},else:"ok"}}
  },{on:{symbolic:"boolean"}});
  expect(result.status).toBe("evaluated");
  expect(result.completion).toMatchObject({value:true});
});
