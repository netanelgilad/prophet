import { execFileSync } from "child_process";
import { mkdtempSync, writeFileSync } from "fs";
import { removeSync } from "fs-extra";
import { tmpdir } from "os";
import { join } from "path";
import { effectPaths } from "../src";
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

test("complete environment knowledge does not grant mutation",()=>{
  for(const source of ['process.env.EXISTING="n"','process.env.NEW="n"',
    'Object.defineProperty(process.env,"NEW",{value:1})']) {
    expect(run(source,{envComplete:true,env:{EXISTING:"old"}}).status).toBe("analysis-stop");
  }
});
