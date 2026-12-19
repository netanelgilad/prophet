import { execFileSync } from "child_process";
import { createHash } from "crypto";
import { mkdtempSync, readFileSync, realpathSync, writeFileSync } from "fs";
import { copySync, removeSync } from "fs-extra";
import { tmpdir } from "os";
import { join, resolve } from "path";
import { assertPinnedNode } from "./commonjs/oracle";
import { runFile } from "../src/cli/runtime";
import { effectPaths, isForkedCompletion } from "../src";
import { ESString, TESString } from "../src/string/String";
import { assume, resolveBoolean, strictEquality } from "../src/symbolic";

let directory:string;
const helper="node_modules/request/lib/getProxyFromURI.js";
const proxy="http://proxy.example:8080";
const fallback="http://fallback.example:3128";
beforeAll(assertPinnedNode);
beforeEach(()=>{
  directory=realpathSync(mkdtempSync(join(tmpdir(),"prophet-request-")));
  copySync(resolve("node_modules/request"),join(directory,"node_modules/request"));
  for(const [file,hash] of [
    ["node_modules/request/package.json","46cd705d5a0cb67d98090998ee345ee864af6fd031640eb0597cb59209dccbc9"],
    [helper,"f04368152a9e53b403376d4af00261ec9ef4ee9ed3102f38b9812e2e292e61fe"]
  ]) expect(createHash("sha256").update(readFileSync(join(directory,file))).digest("hex")).toBe(hash);
});
afterEach(()=>removeSync(directory));

function observe(env:Record<string,string>) {
  // Load before observing reads. Only the exported helper runs under the proxy.
  const code=`
    const choose=require("request/lib/getProxyFromURI");
    const original=process.env, reads=[];
    process.env=new Proxy(original,{get(target,key){reads.push(key);return target[key];}});
    const value=choose({protocol:"https:",hostname:"Api.Example.org"}) || "direct";
    process.env=original;
    process.stdout.write(JSON.stringify({reads,value}));
  `;
  return JSON.parse(execFileSync(process.env.PROPHET_NODE_BINARY||process.execPath,
    ["--no-global-search-paths","-e",code],{cwd:directory,encoding:"utf8",timeout:10000,env}));
}

function evaluateProxy(env:object,envComplete=true) {
  const environment=join(directory,"env.json");
  writeFileSync(environment,JSON.stringify({version:1,values:{
    exempt:{symbolic:"boolean"},dedicated:{symbolic:"boolean"}
  },process:{env,envComplete}}));
  writeFileSync(join(directory,"entry.cjs"),`
    const choose=require("request/lib/getProxyFromURI");
    module.exports=choose({protocol:"https:",hostname:"Api.Example.org"}) || "direct";
  `);
  return runFile({script:"entry.cjs",args:[],runtime:"node@24.21.0",maxSteps:100000,maxEvents:0,environment},directory);
}

test("request proxy selection short-circuits environment reads on a matching domain and port",()=>{
  const yes="other.test, .EXAMPLE.ORG:443",no="example.org:80,ample.org";
  const result=evaluateProxy({
    NO_PROXY:{select:{condition:{ref:"exempt"},then:yes,else:no}},
    HTTPS_PROXY:{select:{condition:{ref:"dedicated"},then:proxy,else:null}},
    HTTP_PROXY:fallback
  });
  expect(result.diagnostic).toBeUndefined();
  const values=(result.initial.value.global.hostSlots!["node.environment"] as any).values;
  const paths=effectPaths(result.current.value.effects);
  expect(paths).toHaveLength(3);
  for(const exempt of [true,false]) for(const dedicated of [true,false]) {
    const expected=observe({NO_PROXY:exempt?yes:no,HTTP_PROXY:fallback,...(dedicated?{HTTPS_PROXY:proxy}:{})});
    expect(expected.value).toBe(exempt?"direct":dedicated?proxy:fallback);
    const matching=paths.filter(path=>resolveBoolean(values.get("exempt"),path.knowledge)===exempt &&
      resolveBoolean(values.get("dedicated"),path.knowledge)===(exempt?undefined:dedicated));
    expect(matching).toHaveLength(1);
    const path=matching[0];
    const facts=assume(path.knowledge,values.get("dedicated"),dedicated);
    expect(resolveBoolean(strictEquality(result.completion!,ESString(expected.value),facts),facts)).toBe(true);
    const calls=path.events.filter(event=>event.kind==="call").map(event=>event.call);
    expect(calls.map(call=>(call.args[0] as TESString).value)).toEqual(expected.reads);
    for(const call of calls) {
      expect(call.operation).toBe("process.env.get");
      expect(call.origin.sourceFile).toBe(join(directory,helper));
    }
  }
});

test("a wildcard bypass survives beside an undeclared proxy lookup",()=>{
  const result=evaluateProxy({
    NO_PROXY:{select:{condition:{ref:"exempt"},then:"*",else:"elsewhere.example"}}
  },false);
  if(!result.completion || !isForkedCompletion(result.completion)) throw Error("expected two lookup outcomes");
  const flag=(result.initial.value.global.hostSlots!["node.environment"] as any).values.get("exempt");
  const branches=new Set<boolean>();
  for(const [done,context] of [result.completion.consequent,result.completion.alternate]) {
    const exempt=resolveBoolean(flag,context.value.knowledge);
    if(exempt===undefined) throw Error("missing exemption guard");
    branches.add(exempt);
    if(exempt) expect(done).toMatchObject({value:"direct"});
    else expect(done).toMatchObject({type:"ExecutionBoundary",kind:"unsupported",message:expect.stringMatching(/HTTPS_PROXY/)});
  }
  expect(branches.size).toBe(2);
});

test("lowercase fallback respects host boundaries and explicit absence",()=>{
  for(const zone of ["org","ample.org","example.org:443","example.org:80"]) {
    const env={no_proxy:zone,https_proxy:proxy,http_proxy:fallback};
    const result=evaluateProxy(env);
    const expected=observe(env);
    expect(expected.value).toBe(zone==="org"||zone==="example.org:443"?"direct":proxy);
    expect(result.diagnostic).toBeUndefined();
    expect(result.completion).toMatchObject({value:expected.value});
    const paths=effectPaths(result.current.value.effects);
    expect(paths).toHaveLength(1);
    expect(paths[0].events.filter(e=>e.kind==="call").map(e=>(e.call.args[0] as TESString).value)).toEqual(expected.reads);
  }
});
