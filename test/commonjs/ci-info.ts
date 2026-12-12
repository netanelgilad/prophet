import { createHash } from "crypto";
import { readFileSync } from "fs";
import { copySync } from "fs-extra";
import { join, resolve } from "path";

const hashes: Record<string,string> = {
  "node_modules/is-ci/index.js": "e1bf087a1d609af29278aa41f50093967bfd311163558d9c096743df50508e42",
  "node_modules/is-ci/package.json": "79335a989058a0e2061a792f816eb3b6f77bdb3c75e704ef0d31d2f885cb7b9a",
  "node_modules/ci-info/index.js": "cba465042558c6b144cc4b3c2f9c6466933f6b8f8ad7ecd25ecfc50ae85e2bcf",
  "node_modules/ci-info/package.json": "82e9dfa8d4a1864b0adee0e55d189e18c2165b09cedf3d5de6a7dc0b70b55368",
  "node_modules/ci-info/vendors.json": "4fe4d20c7baad870e5e6dff8b4d36c64fcb84e5b10e3109b4561b42bbc9f71c7"
};

export function installCiInfo(directory: string) {
  for (const name of ["ci-info","is-ci"]) {
    copySync(resolve("node_modules",name),join(directory,"node_modules",name));
  }
  for (const file of Object.keys(hashes)) {
    expect(createHash("sha256").update(readFileSync(join(directory,file))).digest("hex")).toBe(hashes[file]);
  }
}

export function absentCiVariables() {
  const env: Record<string,unknown> = {};
  for (const key of [
    "CI","CONTINUOUS_INTEGRATION","BUILD_NUMBER","RUN_ID","APPVEYOR","SYSTEM_TEAMFOUNDATIONCOLLECTIONURI",
    "bamboo_planKey","BITBUCKET_COMMIT","BITRISE_IO","BUDDY_WORKSPACE_ID","BUILDKITE","CIRCLECI","CIRRUS_CI",
    "CODEBUILD_BUILD_ARN","CI_NAME","DRONE","DSARI","GITLAB_CI","GO_PIPELINE_LABEL","HUDSON_URL","JENKINS_URL",
    "BUILD_ID","MAGNUM","NETLIFY_BUILD_BASE","SAILCI","SEMAPHORE","SHIPPABLE","TDDIUM","STRIDER","TASK_ID",
    "TEAMCITY_VERSION","TRAVIS"
  ]) env[key] = null;
  return env;
}
