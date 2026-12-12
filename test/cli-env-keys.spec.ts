import { execFileSync } from "child_process";
import { mkdtempSync, writeFileSync } from "fs";
import { removeSync } from "fs-extra";
import { tmpdir } from "os";
import { join } from "path";
import { WithProperties } from "../src/types";
import { effectPaths, isForkedCompletion } from "../src";
import { runFile } from "../src/cli/runtime";
import { getArrayElements } from "../src/execution-context/Heap";
import { ArrayValue } from "../src/array/Array";
import { resolveBoolean, strictEquality } from "../src/symbolic";
import { ESString, TESString } from "../src/string/String";
import { assertPinnedNode } from "./commonjs/oracle";

let directory:string;
beforeAll(assertPinnedNode);
beforeEach(()=>{directory=mkdtempSync(join(tmpdir(),"prophet-env-keys-"));});
afterEach(()=>removeSync(directory));
function run(source:string, processInput:object) {
  writeFileSync(join(directory,"env.json"),JSON.stringify({
    version:1,values:{on:{symbolic:"boolean"}},process:processInput
  }));
  writeFileSync(join(directory,"entry.cjs"),source);
  return runFile({script:"entry.cjs",environment:"env.json",runtime:"node@24.21.0",
    args:[],maxSteps:100000,maxEvents:0},directory);
}

test("a complete empty environment is distinct from an empty partial declaration",()=>{
  const source = 'module.exports = Object.keys(process.env).length===0 && process.env.PATH===undefined && !("PATH" in process.env);';
  const complete = run(source,{env:{},envComplete:true});
  expect(complete.completion).toMatchObject({value:true});
  for (const partial of [{env:{}},{env:{},envComplete:false}]) {
    const result = run(source,partial);
    expect(result.status).toBe("analysis-stop");
    const events = effectPaths(result.current.value.effects)[0].events;
    expect(events.map(e=>e.call.operation)).toEqual(["process.env.keys"]);
    expect(events[0].kind).toBe("call");
  }
  for(const input of [{envComplete:true},{envComplete:null,env:{}},{envComplete:1,env:{}}]) {
    expect(()=>run(source,input)).toThrow(/Environment input/);
  }
});

for (const expression of [
  'Object.keys(e).join(",")',
  'Object.keys({...e}).join(",")',
  '(function(){let s="";for(const k in e)s+=(s?",":"")+k;return s;})()'
]) test("enumerates only present variables in declared order via "+expression,()=>{
  const source = 'const e=require("process").env;module.exports='+expression+';';
  const result = run(source,{envComplete:true,env:{ZED:"last",EMPTY:{select:{
    condition:{ref:"on"},then:"",else:null}},MISSING:null,ALPHA:"first"}});
  expect(result.diagnostic).toBeUndefined();
  const on = (result.initial.value.global.hostSlots!["node.environment"] as any).values.get("on");
  const paths=effectPaths(result.current.value.effects);
  expect(paths).toHaveLength(2);
  for (const path of paths) {
    const present=resolveBoolean(on,path.knowledge);
    expect(present).toBeDefined();
    const names=present?["ZED","EMPTY","ALPHA"]:["ZED","ALPHA"];
    const env:Record<string,string> = present?{ZED:"last",EMPTY:"",ALPHA:"first"}:{ZED:"last",ALPHA:"first"};
    const native=execFileSync(process.env.PROPHET_NODE_BINARY||process.execPath,
      ["--no-global-search-paths","-e","delete process.env.__CF_USER_TEXT_ENCODING;process.stdout.write(require('./entry.cjs'))"],{cwd:directory,env,encoding:"utf8",timeout:10000});
    expect(native).toBe(names.join(","));
    expect(resolveBoolean(strictEquality(result.completion!,ESString(native),path.knowledge),path.knowledge)).toBe(true);
    const [attempt,returned]=path.events;
    expect(attempt.kind).toBe("call");
    expect(attempt.call.operation).toBe("process.env.keys");
    expect(attempt.call.args).toHaveLength(0);
    expect(returned.call).toBe(attempt.call);
    if(returned.kind!=="return") throw Error("expected a concrete key list");
    const elements=getArrayElements(returned.value as ArrayValue,result.current)!;
    expect(elements.map(key=>(key as TESString).value)).toEqual(names);
    const reads=path.events.filter(e=>e.kind==="call" && e.call.operation==="process.env.get");
    expect(reads.map(e=>(e.call.args[0] as TESString).value)).toEqual(expression.includes("...")?names:[]);
  }
});

test("complete environment does not grant arbitrary descriptors",()=>{
  const source='Object.defineProperty(process.env,"NEW",{value:1})';
  expect(run(source,{envComplete:true,env:{EXISTING:"old"}}).status).toBe("analysis-stop");
});

test("enumeration supports the full entry limit and leaves excessive branching unfinished",()=>{
  const env:Record<string,unknown>={};
  for(let i=0;i<256;i++) env["K"+i]="";
  const source="module.exports=Object.keys(process.env).length;";
  expect(run(source,{env,envComplete:true}).completion).toMatchObject({value:256});
  expect(()=>run(source,{env:{...env,EXTRA:""},envComplete:true})).toThrow(/too many process.env/);
  const conditional:Record<string,unknown>={};
  for(let i=0;i<8;i++) conditional["V"+i]={select:{condition:{symbolic:"boolean"},then:"yes",else:null}};
  const result=run(source,{env:conditional,envComplete:true});
  expect(result.diagnostic).toMatch(/conditional key budget/);
  if(!result.completion || !isForkedCompletion(result.completion)) throw Error("expected mixed outcomes");
  const [[,finished],[,unfinished]]= [result.completion.consequent,result.completion.alternate];
  const completePaths=effectPaths(finished.value.effects,finished.value.knowledge);
  expect(completePaths.length).toBeGreaterThan(0);
  expect(completePaths.every(path=>path.events.length===2)).toBe(true);
  expect(effectPaths(unfinished.value.effects,unfinished.value.knowledge)[0].events.map(e=>e.kind)).toEqual(["call"]);
});

test("complete keys do not imply the ordinary Object constructor",()=>{
  const source="module.exports=process.env.constructor===Object;";
  const result=run(source,{envComplete:true,env:{}});
  const native=execFileSync(process.env.PROPHET_NODE_BINARY||process.execPath,
    ["--no-global-search-paths","-e","process.stdout.write(String(require('./entry.cjs')))"],
    {cwd:directory,env:{},encoding:"utf8",timeout:10000});
  expect(native).toBe("false");
  expect(result.status).toBe("analysis-stop");
  expect(result.diagnostic).toMatch(/constructor/);
  expect(effectPaths(result.current.value.effects)[0].events.map(e=>e.kind)).toEqual(["call"]);
});

test("delete evaluates the reference key without fetching the target value",()=>{
  const result=run("module.exports=delete process.env[process.env.KEY];",
    {envComplete:true,env:{KEY:"TARGET",TARGET:"old"}});
  expect(result.completion).toMatchObject({value:true});
  const events=effectPaths(result.current.value.effects)[0].events;
  const calls=events.filter(event=>event.kind==="call");
  expect(calls.map(e=>e.call.operation)).toEqual(["process.env.get","process.env.delete"]);
  expect(calls[0].call.args[0]).toMatchObject({value:"KEY"});
  expect(calls[1].call.args[0]).toMatchObject({value:"TARGET"});
  const target=calls[1].call.target;
  expect(target).toBe(calls[0].call.target);
  const before=events[2].heap && events[2].heap.get(target);
  expect((before || target as WithProperties).properties.TARGET).toMatchObject({value:"old"});
  expect(events[3].heap!.get(target)!.properties).not.toHaveProperty("TARGET");
});

test("conditional deletion changes aliases and key order only on the selected path",()=>{
  const source=`
    const e=require("node:process").env;
    if (e.FLAG==="yes") { delete e.TARGET; delete e.TARGET; }
    module.exports=Object.keys(process.env).join(",")+"|"+("TARGET" in e)+"|"+e.TARGET;
  `;
  const result=run(source,{envComplete:true,env:{FIRST:"1",TARGET:"old",FLAG:{select:{
    condition:{ref:"on"},then:"yes",else:"no"}}}});
  expect(result.diagnostic).toBeUndefined();
  const paths=effectPaths(result.current.value.effects);
  expect(paths).toHaveLength(2);
  const on=(result.initial.value.global.hostSlots!["node.environment"] as any).values.get("on");
  for(const path of paths) {
    const deleted=resolveBoolean(on,path.knowledge);
    expect(deleted).toBeDefined();
    const native=execFileSync(process.env.PROPHET_NODE_BINARY||process.execPath,
      ["--no-global-search-paths","-e","delete process.env.__CF_USER_TEXT_ENCODING;process.stdout.write(require('./entry.cjs'))"],
      {cwd:directory,env:{FIRST:"1",TARGET:"old",FLAG:deleted?"yes":"no"},encoding:"utf8",timeout:10000});
    expect(native).toBe(deleted?"FIRST,FLAG|false|undefined":"FIRST,TARGET,FLAG|true|old");
    expect(resolveBoolean(strictEquality(result.completion!,ESString(native),path.knowledge),path.knowledge)).toBe(true);
    const operations=path.events.filter(e=>e.kind==="call").map(e=>e.call.operation);
    expect(operations).toEqual(["process.env.get",...(deleted?["process.env.delete","process.env.delete"]:[]),
      "process.env.keys","process.env.has","process.env.get"]);
  }
});

test("unsupported environment deletion retains the attempt without inventing a return",()=>{
  for (const [key,complete] of [["TARGET",false],["A=B",true],["TZ",true],["A\0B",true]]) {
    const result=run("module.exports=delete process.env["+JSON.stringify(key)+"];",{envComplete:complete,env:{}});
    expect(result.status).toBe("analysis-stop");
    const events=effectPaths(result.current.value.effects)[0].events;
    expect(events.map(e=>[e.kind,e.call.operation])).toEqual([["call","process.env.delete"]]);
  }
});

test("environment writes retain assignment values and update only the simulated heap",()=>{
  const source=`
    const e=require('process').env;
    const result=e.NEW=42;
    const nil=e.EMPTY=null;
    const none=e.GONE=undefined;
    e.SWITCH=true;
    delete e.NEW;
    e.NEW="α=2";
    module.exports=result===42 && nil===null && none===undefined &&
      process.env.EMPTY==="null" && e.GONE==="undefined" &&
      e.SWITCH==="true" && e.NEW==="α=2" && Object.keys(e).join(",")==="EMPTY,GONE,SWITCH,NEW";
  `;
  const result=run(source,{envComplete:true,env:{}});
  const native=execFileSync(process.env.PROPHET_NODE_BINARY||process.execPath,
    ["--no-global-search-paths","-e","delete process.env.__CF_USER_TEXT_ENCODING;process.stdout.write(String(require('./entry.cjs')))"],
    {cwd:directory,env:{},encoding:"utf8",timeout:10000});
  expect(native).toBe("true");
  expect(result.diagnostic).toBeUndefined();
  expect(result.completion).toMatchObject({value:true});
  const events=effectPaths(result.current.value.effects)[0].events;
  const writes=events.filter(e=>e.kind==="call" && e.call.operation==="process.env.set");
  expect(writes).toHaveLength(5);
  expect(writes[0].call.args).toMatchObject([{value:"NEW"},{value:42}]);
  expect(events[1]).toMatchObject({kind:"return",value:{value:42}});
  expect(events[1].heap!.get(writes[0].call.target)!.properties.NEW).toMatchObject({value:"42"});
});

test("updating a conditionally absent variable preserves branch-specific insertion order",()=>{
  const source='const e=process.env;e.MIDDLE="new";module.exports=Object.keys(e).join(",")+"|"+e.MIDDLE;';
  const result=run(source,{envComplete:true,env:{FIRST:"",MIDDLE:{select:{
    condition:{ref:"on"},then:"old",else:null}},LAST:""}});
  expect(result.diagnostic).toBeUndefined();
  const on=(result.initial.value.global.hostSlots!["node.environment"] as any).values.get("on");
  const paths=effectPaths(result.current.value.effects);
  expect(paths).toHaveLength(2);
  for(const path of paths) {
    const exists=resolveBoolean(on,path.knowledge);
    expect(exists).toBeDefined();
    const native=execFileSync(process.env.PROPHET_NODE_BINARY||process.execPath,
      ["--no-global-search-paths","-e","delete process.env.__CF_USER_TEXT_ENCODING;process.stdout.write(require('./entry.cjs'))"],
      {cwd:directory,env:exists?{FIRST:"",MIDDLE:"old",LAST:""}:{FIRST:"",LAST:""},encoding:"utf8",timeout:10000});
    expect(native).toBe(exists?"FIRST,MIDDLE,LAST|new":"FIRST,LAST,MIDDLE|new");
    expect(resolveBoolean(strictEquality(result.completion!,ESString(native),path.knowledge),path.knowledge)).toBe(true);
  }
});

test("unsupported writes preserve attempts without assuming success",()=>{
  for(const source of ['process.env.BAD="a\\0b"','process.env["A=B"]="x"',
    'process.env.BAD={}', 'process.env.TZ="UTC"']) {
    const result=run(source,{envComplete:true,env:{}});
    expect(result.status).toBe("analysis-stop");
    expect(effectPaths(result.current.value.effects)[0].events.map(e=>[e.kind,e.call.operation]))
      .toEqual([["call","process.env.set"]]);
  }
});

test("the tracked key budget permits replacement and reports exhaustion before growth",()=>{
  const env:Record<string,string>={};
  for(let i=0;i<256;i++) env["K"+i]="old";
  const result=run('process.env.K1="new";process.env.EXTRA="z";',{envComplete:true,env});
  expect(result.diagnostic).toMatch(/256 tracked/);
  const events=effectPaths(result.current.value.effects)[0].events;
  expect(events.map(e=>e.kind)).toEqual(["call","return","call"]);
  const state=events[2].heap!.get(events[2].call.target)!.properties;
  expect(state.K1).toMatchObject({value:"new"});
  expect(state).not.toHaveProperty("EXTRA");
});
