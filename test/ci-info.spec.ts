import { spawnSync } from "child_process";
import { createHash } from "crypto";
import { mkdtempSync, readFileSync, writeFileSync } from "fs";
import { copySync, removeSync } from "fs-extra";
import { tmpdir } from "os";
import { join, resolve } from "path";
import { runFile } from "../src/cli/runtime";
import { getProperties } from "../src/execution-context/Heap";
import { assume, resolveBoolean } from "../src/symbolic";
import { effectPaths } from "../src";
import { TESBoolean, WithProperties } from "../src/types";
import { assertPinnedNode } from "./commonjs/oracle";

const hashes: Record<string,string> = {
  "node_modules/is-ci/index.js": "e1bf087a1d609af29278aa41f50093967bfd311163558d9c096743df50508e42",
  "node_modules/is-ci/package.json": "79335a989058a0e2061a792f816eb3b6f77bdb3c75e704ef0d31d2f885cb7b9a",
  "node_modules/ci-info/index.js": "cba465042558c6b144cc4b3c2f9c6466933f6b8f8ad7ecd25ecfc50ae85e2bcf",
  "node_modules/ci-info/package.json": "82e9dfa8d4a1864b0adee0e55d189e18c2165b09cedf3d5de6a7dc0b70b55368",
  "node_modules/ci-info/vendors.json": "4fe4d20c7baad870e5e6dff8b4d36c64fcb84e5b10e3109b4561b42bbc9f71c7"
};
let directory: string;
beforeAll(() => {
  directory = mkdtempSync(join(tmpdir(),"prophet-ci-info-"));
  assertPinnedNode();
  for (const name of ["ci-info","is-ci"]) {
    copySync(resolve("node_modules",name),join(directory,"node_modules",name));
  }
  for (const file of Object.keys(hashes)) {
    expect(createHash("sha256").update(readFileSync(join(directory,file))).digest("hex")).toBe(hashes[file]);
  }
});
afterAll(() => removeSync(directory));

test("unchanged is-ci and ci-info gate output on generic CI without identifying a vendor", () => {
  const source = `
    const detected = require("is-ci");
    const info = require("ci-info");
    if (detected) console.log("detected");
    module.exports = {
      detected, vendor: info.TRAVIS, pr: info.isPR === true,
      matches: info.name === "Travis CI",
      hidden: "_vendors" in info && info._vendors.length === 27 &&
        Object.keys(info).indexOf("_vendors") === -1
    };
  `;
  writeFileSync(join(directory,"entry.cjs"),source);
  const env: Record<string,unknown> = {};
  for (const key of [
    "CI","CONTINUOUS_INTEGRATION","BUILD_NUMBER","RUN_ID","APPVEYOR","SYSTEM_TEAMFOUNDATIONCOLLECTIONURI",
    "bamboo_planKey","BITBUCKET_COMMIT","BITRISE_IO","BUDDY_WORKSPACE_ID","BUILDKITE","CIRCLECI","CIRRUS_CI",
    "CODEBUILD_BUILD_ARN","CI_NAME","DRONE","DSARI","GITLAB_CI","GO_PIPELINE_LABEL","HUDSON_URL","JENKINS_URL",
    "BUILD_ID","MAGNUM","NETLIFY_BUILD_BASE","SAILCI","SEMAPHORE","SHIPPABLE","TDDIUM","STRIDER","TASK_ID",
    "TEAMCITY_VERSION","TRAVIS"
  ]) env[key] = null;
  const environment = join(directory,"environment.json");
  writeFileSync(environment,JSON.stringify({version:1,values:{enabled:{symbolic:"boolean"}},process:{
    env:{...env,CI:{select:{condition:{ref:"enabled"},then:"true",else:""}},TRAVIS_PULL_REQUEST:"12"}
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
      {cwd:directory,encoding:"utf8",timeout:10000,env:{CI:choice?"true":"",TRAVIS_PULL_REQUEST:"12"}});
    expect(native.status).toBe(0);
    const lines = native.stdout.split("\n");
    const reference = JSON.parse(lines.pop()!);
    expect(lines).toEqual(choice ? ["detected"] : []);
    const facts = assume([],enabled,choice);
    const paths = effectPaths(result.current.value.effects,facts);
    expect(paths).toHaveLength(1);
    expect(paths[0].events.filter(e=>e.kind==="call").map(e=>e.call.operation))
      .toEqual(choice ? ["console.log","console.stdout.write"] : []);
    expect(reference).toEqual({detected:choice,vendor:false,pr:false,matches:false,hidden:true});
    for (const name of Object.keys(reference)) {
      if (name === "detected") {
        expect(resolveBoolean(answer[name] as TESBoolean,[])).toBeUndefined();
      }
      expect(resolveBoolean(answer[name] as TESBoolean,facts)).toBe(reference[name]);
    }
  }
},40000);
