import { spawnSync } from "child_process";
import { createHash } from "crypto";
import { readFileSync } from "fs";
import { join } from "path";
import { ExecutionBudgetError, UnsupportedAnalysisError } from "../src/execution-context/analysis-failure";
import { readModuleSyntax, Span } from "../src/require/module-syntax";
import { assertPinnedNode } from "./commonjs/oracle";

beforeAll(assertPinnedNode);

const facades = [
  ["async-function", "getAsyncFunction", "fa1d9e12af2f3e4c1a0cff3362b2c28dc18680d3298c3e1931cd881e3d24c202"],
  ["async-generator-function", "getAsyncGeneratorFunction", "aae15dc28e9ad747f53d58ea215c637476ca5bf698c3745e9a07aa82c42eb838"],
  ["generator-function", "getGeneratorFunction", "c30fc4947b0737a66cf18a72f2358c18a0e1802fd57999b4a6dcaee418406f64"]
];
const facade = (name: string) => readFileSync(join("node_modules", name, "require.mjs"), "utf8");

for (const [name, local, hash] of facades) test(name + " retains the original module spans and binding", () => {
  const text = facade(name);
  expect(createHash("sha256").update(text).digest("hex")).toBe(hash);
  const mod = readModuleSyntax(text);
  expect(mod.imports).toHaveLength(1);
  const binding = mod.imports[0];
  expect(binding).toMatchObject({local, source: "./index.js"});
  const slice = (span: Span) => text.slice(span.start, span.end);
  expect(slice(binding)).toBe("import " + local + " from './index.js';");
  expect(slice(binding.localSpan)).toBe(local);
  expect(slice(binding.sourceSpan)).toBe("'./index.js'");
  expect(mod.exports.map(e => e.name)).toEqual(["default", "module.exports"]);
  expect(mod.exports.map(e => e.kind)).toEqual(["default-expression", "local"]);
  expect(mod.exports.map(e => slice(e.nameSpan))).toEqual(["default", "'module.exports'"]);
  expect(mod.exports.map(slice)).toEqual(["export default " + local + ";", "export { " + local + " as 'module.exports' };"]);
  for (const e of mod.exports) {
    expect(slice(e.localSpan)).toBe(local);
    expect(e.binding).toBe(binding);
  }
});

const valid = [
  "'use strict'; import x from 'a'; export default x; export {x as 'arbitrary.name'};",
  "export {y as default, x as '', y as 'a\\u002eb', x as constructor,} ; import x from './x'; import y from 'y';",
  "import __proto__ from 'x'; export {__proto__, __proto__ as '😀', __proto__ as 'default'};",
  "import $x from 'pkg'\nexport default $x\nexport { $x /* as */ as /* } */ 'hello' }",
  "import x from './a'/*\n*/export {x as 'a'}",
  "import x from '.\\x2findex.js'; export {x as '\\u{1f600}'};",
  "import x from 'x';export {x as 'quote\\' and slash\\\\'};",
  "import x from 'a';export {x as for};"
];
for (const source of valid) test("accepts declarations " + source, () => {
  const mod = readModuleSyntax(source);
  expect(mod.exports.length).toBeGreaterThan(0);
  for (const e of mod.exports) expect(e.binding.local).toBe(e.local);
});

test("links forward references by local name, independent of public name and import order", () => {
  const mod = readModuleSyntax(valid[1]);
  expect(mod.exports.map(e => e.name)).toEqual(["default", "", "a.b", "constructor"]);
  expect(mod.exports.map(e => e.binding.source)).toEqual(["y", "./x", "y", "./x"]);
  expect(mod.exports[0].kind).toBe("local");
  expect(mod.exports[0].binding).toBe(mod.imports[1]);
  const cooked = readModuleSyntax(valid[5]);
  expect(cooked.imports[0].source).toBe("./index.js");
  expect(cooked.exports[0].name).toBe("😀");
});

const invalid = [
  "import x from 'a'; import x from 'b';", "import x from 'a'; export {missing};",
  "import x from 'a'; export {x};export {x};", "import x from 'a';export default x;export {x as 'default'};",
  "import x from 'a'; export {x as a,x as '\\u0061'};", "import x from 'a';export {x as '\\ud800'};",
  "import x from 'a';export {x as '\\udfff'};", "import x from 'a'; export default x;export default x;",
  "import await from 'x';", "import arguments from 'x';", "import let from 'x';", "import eval from 'x';",
  "import x from 'a' export default x;", "import x from 'a';export {x} export default x;",
  "import x from 'x'; export {'x' as y};", "import x from 'x'; export { x as };",
  "import x from 'a'; export {x,,};", "import x from 'a'; export {x as '\\1'};",
  "import x from 'x'; export {x as '\\u{110000}'};", "import x from 'a'; /* broken",
  "import x from 'unfinished", "import x from 'x';\\u0065xport default x;",
  "import x from 'x'; export default x; --> comment", "<!-- comment\nimport x from 'a';",
  "import x from 'x';\u200dexport default x;", "import x from 'x'; export { x as 'a' "
];
const outside = [
  "import 'side-effects';", "import * as x from 'a';", "import {x} from 'a';", "import x, {y} from 'a';",
  "export * from 'a';", "export {x} from 'x';", "export default someGlobal;",
  "export default class X{}", "import x from 'x';export default x();", "import x from 'x';x();",
  "import x from 'x' with {type:'json'};", "import x from 'x';export default await x;",
  "import('dynamic');", "import.meta;", "import x from 'x';export default x + 1;",
  "import x from 'x'; export {x}; 'effect';", "import \\u0078 from 'a'; export default x;"
];
for (const source of [...invalid, ...outside]) test("stops without a syntax verdict " + source, () => {
  expect(() => readModuleSyntax(source)).toThrow(UnsupportedAnalysisError);
});

test("pinned Node validates syntax without linking dependencies or running guest code", () => {
  const accepted = [...facades.map(([name]) => facade(name)), ...valid, ...outside];
  const child = spawnSync(process.env.PROPHET_NODE_BINARY || process.execPath, ["--experimental-vm-modules", "-e", `
    const vm = require("vm");
    const samples = JSON.parse(require("fs").readFileSync(0, "utf8"));
    process.stdout.write(JSON.stringify(samples.map(source => {
      try { new vm.SourceTextModule(source); return true; }
      catch (e) { if (e.name === "SyntaxError") return false; throw e; }
    })));
  `], {encoding:"utf8", timeout:10000, env:{NODE_OPTIONS:"",NODE_PATH:""}, input:JSON.stringify([...accepted, ...invalid])});
  expect(child.status).toBe(0);
  expect(JSON.parse(child.stdout)).toEqual([...accepted.map(() => true), ...invalid.map(() => false)]);
});

test("source length and lexical work are bounded before linking", () => {
  const sample = "import x from 'a';export default x;";
  expect(readModuleSyntax(sample.padEnd(65536)).exports[0].local).toBe("x");
  expect(() => readModuleSyntax(sample.padEnd(65537))).toThrow(ExecutionBudgetError);
  expect(() => readModuleSyntax("'d';".repeat(2049))).toThrow(ExecutionBudgetError);
});
