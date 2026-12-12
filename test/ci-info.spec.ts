import { TESString } from "../src/string/String";
import { spawnSync } from "child_process";
import { mkdtempSync, realpathSync, writeFileSync } from "fs";
import { removeSync } from "fs-extra";
import { tmpdir } from "os";
import { join } from "path";
import { runFile } from "../src/cli/runtime";
import { getProperties } from "../src/execution-context/Heap";
import { assume, resolveBoolean } from "../src/symbolic";
import { effectPaths } from "../src";
import { TESBoolean, WithProperties } from "../src/types";
import { assertPinnedNode } from "./commonjs/oracle";
import { absentCiVariables, installCiInfo } from "./commonjs/ci-info";

let directory: string;
beforeAll(() => {
  directory = realpathSync(mkdtempSync(join(tmpdir(),"prophet-ci-info-")));
  assertPinnedNode();
  installCiInfo(directory);
});
afterAll(() => removeSync(directory));

const cases: Array<{ variable:string; vendor:string; flag:string; extra:Record<string,string> }> = [
  {variable:"CI",vendor:"",flag:"TRAVIS",extra:{}},
  {variable:"TRAVIS",vendor:"Travis CI",flag:"TRAVIS",extra:{TRAVIS_PULL_REQUEST:"12"}},
  {variable:"CIRCLECI",vendor:"CircleCI",flag:"CIRCLE",extra:{CIRCLE_PULL_REQUEST:"yes"}},
  {variable:"DRONE",vendor:"Drone",flag:"DRONE",extra:{DRONE_BUILD_EVENT:"pull_request"}},
  // The second Jenkins marker is required. A present first PR marker
  // makes the subsequent undeclared CHANGE_ID lookup unreachable.
  {variable:"BUILD_ID",vendor:"Jenkins",flag:"JENKINS",extra:{JENKINS_URL:"yes",ghprbPullId:"1"}}
];

for (const {variable,vendor,flag,extra} of cases) {
  test("unchanged is-ci and ci-info gate output on " + variable, () => {
    const source = `
      const detected = require("is-ci");
      const info = require("ci-info");
      if (detected) console.log("detected");
      module.exports = {
        detected, vendor: info[${JSON.stringify(flag)}], pr: info.isPR === true,
        matches: info.name === ${JSON.stringify(vendor)},
        hidden: "_vendors" in info && info._vendors.length === 27 &&
          Object.keys(info).indexOf("_vendors") === -1
      };
    `;
    writeFileSync(join(directory,"entry.cjs"),source);
    const env = absentCiVariables();
    const environment = join(directory,"environment.json");
    writeFileSync(environment,JSON.stringify({version:1,values:{enabled:{symbolic:"boolean"}},process:{
      env:{...env,...extra,[variable]:{select:{condition:{ref:"enabled"},then:"true",else:""}}}
    }}));
    const result = runFile({ script:"entry.cjs",args:[],runtime:"node@24.21.0",
      maxSteps:100000,maxEvents:0,environment },directory);
    expect(result.diagnostic).toBeUndefined();
    expect(result.status).toBe("evaluated");
    const answer = getProperties(result.completion as WithProperties,result.current);
    const enabled = (result.initial.value.global.hostSlots!["node.environment"] as any).values.get("enabled");
    for (const choice of [true,false]) {
      const native = spawnSync(process.env.PROPHET_NODE_BINARY || process.execPath,
        ["--no-global-search-paths","-e","process.stdout.write(JSON.stringify(require('./entry.cjs')))"],
        {cwd:directory,encoding:"utf8",timeout:10000,env:{...extra,[variable]:choice?"true":""}});
      expect(native.status).toBe(0);
      const lines = native.stdout.split("\n");
      const reference = JSON.parse(lines.pop()!);
      expect(lines).toEqual(choice ? ["detected"] : []);
      const facts = assume([],enabled,choice);
      const paths = effectPaths(result.current.value.effects,facts);
      expect(paths).toHaveLength(1);
      const calls = paths[0].events.filter(e=>e.kind==="call").map(e=>e.call);
      const reads = calls.filter(c=>c.operation.startsWith("process.env."));
      expect(reads.some(c=>c.operation==="process.env.get" && (c.args[0] as TESString).value===variable)).toBe(true);
      expect(reads.every(c=>c.origin.sourceFile===join(directory,"node_modules/ci-info/index.js"))).toBe(true);
      if (variable === "TRAVIS") {
        expect(reads.filter(c=>(c.args[0] as TESString).value==="TRAVIS_PULL_REQUEST").map(c=>c.operation))
          .toEqual(choice ? ["process.env.has","process.env.get"] : []);
      }
      if (variable === "BUILD_ID") expect(reads.some(c=>(c.args[0] as TESString).value==="CHANGE_ID")).toBe(false);
      expect(calls.slice(reads.length).map(c=>c.operation)).toEqual(choice ? ["console.log","console.stdout.write"] : []);
      const recognized = choice && vendor !== "";
      expect(reference).toEqual({detected:choice,vendor:recognized,pr:recognized,matches:recognized,hidden:true});
      for (const name of Object.keys(reference)) {
        if (name === "detected" || (vendor !== "" && name !== "hidden")) {
          expect(resolveBoolean(answer[name] as TESBoolean,[])).toBeUndefined();
        }
        expect(resolveBoolean(answer[name] as TESBoolean,facts)).toBe(reference[name]);
      }
    }
  },40000);
}
