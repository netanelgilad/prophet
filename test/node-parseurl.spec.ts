import { createHash } from "crypto";
import { readFileSync } from "fs";
import { join, resolve } from "path";
import { createCommonJSLoader, createLegacyURLModel, nodeInitialExecutionContext } from "../src";
import { ESBoolean } from "../src/boolean/ESBoolean";
import { ExecutionContext } from "../src/execution-context/ExecutionContext";
import { getProperties } from "../src/execution-context/Heap";
import { ESObject, isESObject } from "../src/Object";
import { assertPinnedNode, nodeModuleObservation, withModuleGraphFixture } from "./commonjs/oracle";

beforeAll(assertPinnedNode);

// parseurl@1.3.3, whole files from the locked npm archive. No local URL
// parser or patched package entry is provided to either execution.
function fixture(body: string, symbolic = false) {
  const sources: Record<string, string> = { "entry.cjs": `
    const parse = require("parseurl"), url = require("url");
    const process = require("process");
    let warnings = 0;
    process.emitWarning = function() { warnings++; };
    ${body}
  ` };
  for (const [name, digest] of [
    ["package.json", "98c7b953c844cac7c0be2d5abc6559c6fd3a6075fd159b04c0f1bf46145bfed2"],
    ["index.js", "811223d4a19492ccc642384dc84f0af4ad935557dfe8f63750d7ffd673e40f17"]
  ]) {
    const file = "node_modules/parseurl/" + name;
    const text = readFileSync(resolve(file), "utf8");
    expect(createHash("sha256").update(text).digest("hex")).toBe(digest);
    sources[file] = text;
  }
  if (symbolic) for (const flag of [true, false]) {
    sources[String(flag) + ".cjs"] = "const flag = " + flag + ";" + sources["entry.cjs"] +
      "module.exports = module.exports.proof && module.exports.open === flag;";
  }
  return withModuleGraphFixture(sources, (files, directory) => {
    const entry = join(directory, "entry.cjs");
    for (const file of symbolic ? ["true.cjs", "false.cjs"] : ["entry.cjs"]) {
      expect(nodeModuleObservation(join(directory, file))).toEqual({ kind: "return", value: { type: "boolean", value: true } });
    }
    const model = createLegacyURLModel();
    const initial = symbolic ? ExecutionContext({ ...nodeInitialExecutionContext.value, global: ESObject({
      ...nodeInitialExecutionContext.value.global.properties, flag: ESBoolean()
    }) }) : nodeInitialExecutionContext;
    const [value, context] = createCommonJSLoader(files,
      { builtins: { url: model.module, process: model.process } }).load(entry, initial);
    if (symbolic) {
      if (!isESObject(value)) throw Error("Expected proof observations");
      const observations = getProperties(value, context);
      expect(observations.proof).toMatchObject({ type: "boolean", value: true });
      expect(observations.open).toMatchObject({ type: "boolean", value: undefined });
    } else expect(value).toMatchObject({ type: "boolean", value: true });
  });
}

test("parseurl fast path uses Url, preserves cache identity and invalidates stale or forged entries", () => {
  fixture(`
    const req = {url:"/items?x?y", _parsedUrl:{_raw:"/items?x?y"}};
    const first = parse(req);
    const hit = parse(req) === first && first === req._parsedUrl;
    req.url = "/new";
    const second = parse(req);
    module.exports = hit && first instanceof url.Url && first.pathname === "/items" &&
      first.search === "?x?y" && first.query === "x?y" && first.href === first._raw &&
      second !== first && second.path === "/new" && second.query === null &&
      parse.original(req) === second && parse({}) === undefined && warnings === 0;
  `);
});

test("parseurl original URL cache and fragment fallback preserve dependency warning suppression", () => {
  fixture(`
    const req = {url:"/local",originalUrl:"/original#section"};
    const original = parse.original(req);
    const local = parse(req);
    const valid = original === req._parsedOriginalUrl && parse.original(req) === original &&
      original !== local && original instanceof url.Url && original.hash === "#section" &&
      original._raw === "/original#section" && local.pathname === "/local" && warnings === 0;
    module.exports = valid && url.parse(original) === original && warnings === 1;
  `);
});

test("parseurl symbolic cache hit versus stale entry preserves identity and the selected pathname", () => {
  fixture(`
    const req = {url:"/first"};
    const first = parse(req);
    req.url = flag ? "/first" : "/second#hash";
    const next = parse(req);
    module.exports = {
      proof: warnings === 0 && next === req._parsedUrl && next instanceof url.Url &&
        (flag ? first === next && next.pathname === "/first" :
          first !== next && next.pathname === "/second" && next.hash === "#hash"),
      open: next === first
    };
  `, true);
});
