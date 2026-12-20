import { execFileSync } from "child_process";
import { createCommonJSLoader, createLegacyURLModel, evaluateCode, isForkedCompletion, nodeInitialExecutionContext } from "../src";
import { ESBoolean } from "../src/boolean/ESBoolean";
import { ExecutionContext } from "../src/execution-context/ExecutionContext";
import { defineDataProperty, getProperties } from "../src/execution-context/Heap";
import { getObjectPrototype } from "../src/Object/prototype";
import { ESObject, isESObject } from "../src/Object";
import { ESString } from "../src/string/String";
import { resolveBoolean } from "../src/symbolic";
import { Any, ESNumber, isThrownValue, WithProperties } from "../src/types";
import { assertPinnedNode, nodeModuleObservation, withModuleFixture, withModuleGraphFixture } from "./commonjs/oracle";

beforeAll(assertPinnedNode);

const fields = ["protocol", "slashes", "auth", "host", "port", "hostname", "hash", "search", "query", "pathname", "path", "href"];

function source(body: string) { return `const url = require("node:url");\n${body}`; }

function load(body: string, inputs: { [name: string]: Any } = {}, filename = "/app/url.cjs") {
  const model = createLegacyURLModel();
  const initial = ExecutionContext({ ...nodeInitialExecutionContext.value,
    global: ESObject({ ...nodeInitialExecutionContext.value.global.properties, ...inputs }) });
  const [value, context] = createCommonJSLoader({ [filename]: source(body) },
    { builtins: { url: model.module, process: model.process } }).load(filename, initial);
  expect(isThrownValue(value)).toBe(false);
  expect(isForkedCompletion(value)).toBe(false);
  return { model, value, context, initial };
}

function encoded(value: string | boolean | number | null) {
  return value === null ? { type: "null" } : {
    type: typeof value, value: typeof value === "number" ? String(value) : value
  };
}

function compare(body: string, expected: string | boolean) {
  withModuleFixture(source(body), filename => {
    expect(nodeModuleObservation(filename)).toEqual({ kind: "return", value: encoded(expected) });
  });
  const result = load(body);
  expect(result.value).toMatchObject({ type: typeof expected, value: expected });
  return result;
}

function compareFields(input: string, expected: { [name: string]: string | boolean | null }, flags = "") {
  const body = `module.exports = url.parse(${JSON.stringify(input)}${flags});`;
  const complete: { [name: string]: string | boolean | null } = {};
  for (const field of fields) complete[field] = null;
  Object.assign(complete, expected);
  withModuleFixture(source(body), filename => {
    expect(nodeModuleObservation(filename)).toEqual({ kind: "return", value: { type: "object",
      entries: fields.slice().sort().map(name => [name, encoded(complete[name])]) } });
  });
  const result = load(body);
  if (!isESObject(result.value)) throw new Error("Expected Url instance");
  const properties = getProperties(result.value, result.context);
  expect(Object.keys(properties)).toEqual(fields);
  for (const field of fields) expect(properties[field]).toMatchObject(complete[field] === null ?
    { type: "null" } : { type: typeof complete[field], value: complete[field] });
  const pending = result.model.warnings.inspectPending(result.context);
  expect(pending).toHaveLength(1);
  expect(pending[0].warnings).toHaveLength(1);
  expect(pending[0].warnings[0].code).toMatchObject({ value: "DEP0169" });
  return result;
}

for (const [input, pathname, search, query, hash, href] of [
  ["/index.html", "/index.html", null, null, null, "/index.html"],
  ["/a/../b?x=%2F#frag", "/a/../b", "?x=%2F", "x=%2F", "#frag", "/a/../b?x=%2F#frag"],
  ["", null, null, null, null, ""], ["?", null, "?", "", null, "?"], ["#", null, null, null, "#", "#"],
  ["relative", "relative", null, null, null, "relative"],
  ["/a#fragment?still-fragment", "/a", null, null, "#fragment?still-fragment", "/a#fragment?still-fragment"],
  ["//host/x", "//host/x", null, null, null, "//host/x"],
  ["///x", "///x", null, null, null, "///x"],
  ["/bad%escape%2f", "/bad%escape%2f", null, null, null, "/bad%escape%2f"],
  ["\0 \t/x\r\n", "/x", null, null, null, "/x"],
  ["\u00a0\ufeff/x\ufeff", "/x", null, null, null, "/x"],
  ["/a\0b", "/a\0b", null, null, null, "/a\0b"],
  ["/café/😀/\ud800", "/café/😀/\ud800", null, null, null, "/café/😀/\ud800"],
  ["/a b", "/a%20b", null, null, null, "/a%20b"],
  ["/a'b", "/a'b", null, null, null, "/a'b"],
  ["a'b", "a%27b", null, null, null, "a%27b"],
  ["/a'b#x", "/a%27b", null, null, "#x", "/a%27b#x"],
  ["/a\\b?x=\\y#\\z", "/a/b", "?x=%5Cy", "x=%5Cy", "#%5Cz", "/a/b?x=%5Cy#%5Cz"]
] as Array<[string, string | null, string | null, string | null, string | null, string]>) {
  test(`legacy path parsing preserves all returned fields for ${JSON.stringify(input)}`, () => {
    compareFields(input, { pathname, search, query, hash, href,
      path: pathname !== null || search !== null ? (pathname || "") + (search || "") : null });
  });
}

test("falsy query flags preserve string queries and a true slashes flag changes the path fast path", () => {
  compareFields("/a'b?x=y", { pathname: "/a'b", search: "?x=y", query: "x=y", path: "/a'b?x=y", href: "/a'b?x=y" }, ", null, 0");
  compareFields("/a'b?x=y", { pathname: "/a%27b", search: "?x=y", query: "x=y", path: "/a%27b?x=y", href: "/a%27b?x=y" }, ", false, true");
});

test("Url results own exactly the ordinary fields, stay mutable, and keep identity when parsed again", () => {
  const { model, initial, context } = compare(`
    const parsed = url.parse("/before?x=1#part");
    const fresh = url.parse("/before?x=1#part");
    parsed.pathname = "/changed";
    parsed.extra = "custom";
    const copy = { ...parsed };
    module.exports = parsed !== fresh && url.parse(parsed, true, true) === parsed &&
      parsed.pathname === "/changed" && parsed.path === "/before?x=1" && parsed.href === "/before?x=1#part" &&
      fresh.pathname === "/before" && copy.pathname === "/changed" && copy.extra === "custom" &&
      Object.prototype.hasOwnProperty.call(parsed, "pathname") &&
      Object.keys(fresh).join(",") === ${JSON.stringify(fields.join(","))};
  `, true);
  expect(model.warnings.inspectPending(initial)[0].warnings).toHaveLength(0);
  expect(model.warnings.inspectPending(context)[0].warnings).toHaveLength(1);
});

test("module identity, parse metadata, detached calls and call receivers follow Node", () => {
  compare(`
    const parse = url.parse;
    module.exports = url === require("url") && parse.name === "urlParse" && parse.length === 3 &&
      parse("/one").pathname === "/one" && parse.call(null, "/two").pathname === "/two" &&
      parse.call({}, "/three").pathname === "/three";
  `, true);
});

test("constructing the legacy parser is an explicit gap despite Node allowing it", () => {
  withModuleFixture(source('module.exports = new url.parse("/constructed").pathname;'), filename => {
    expect(nodeModuleObservation(filename)).toEqual({ kind: "return", value: encoded("/constructed") });
  });
  expect(load('new url.parse("/constructed");').value).toMatchObject({ type: "ExecutionBoundary", kind: "unsupported", message: expect.stringMatching(/url\.parse construction/) });
});

for (const [argument, detail] of [
  ["undefined", "undefined"], ["null", "null"], ["1", "type number (1)"],
  ["-0", "type number (-0)"], ["NaN", "type number (NaN)"], ["false", "type boolean (false)"]
]) {
  test(`primitive argument failure retains its exact diagnostic and the already scheduled warning: ${argument}`, () => {
    const { model, context } = compare(`
      let result = "missing error";
      try { url.parse(${argument}, true, true); }
      catch (error) { result = error.name + ":" + error.code + ":" + error.message; }
      url.parse("/later");
      module.exports = result;
    `, `TypeError:ERR_INVALID_ARG_TYPE:The "url" argument must be of type string. Received ${detail}`);
    expect(model.warnings.inspectPending(context)[0].warnings).toHaveLength(1);
  });
}

test("finite input choices preserve field correlation and leave the actual path unknown", () => {
  const selected = ESBoolean();
  const body = `
    const parsed = url.parse(selected ? "/one?x=1#first" : "/two?x=2#second");
    module.exports = { proved: selected ? parsed.pathname === "/one" && parsed.query === "x=1" && parsed.hash === "#first" :
      parsed.pathname === "/two" && parsed.query === "x=2" && parsed.hash === "#second", uncertain: parsed.pathname === "/one" };
  `;
  for (const choice of [true, false]) compare(`const selected = ${choice};\n${body}\nmodule.exports = module.exports.proved;`, true);
  const { value, context } = load(body, { selected });
  if (!isESObject(value)) throw new Error("Expected proof object");
  const properties = getProperties(value, context);
  expect(resolveBoolean(properties.proved as ReturnType<typeof ESBoolean>, context.value.knowledge)).toBe(true);
  expect(resolveBoolean(properties.uncertain as ReturnType<typeof ESBoolean>, context.value.knowledge)).toBeUndefined();
});

test("a conditional call keeps its warning absent on the other path and does not mutate an earlier context", () => {
  const selected = ESBoolean();
  const { model, initial, context } = load('if (selected) url.parse("/selected"); module.exports = true;', { selected });
  const paths = model.warnings.inspectPending(context);
  expect(paths).toHaveLength(2);
  for (const path of paths) {
    const chosen = resolveBoolean(selected, path.knowledge);
    expect(chosen).not.toBeUndefined();
    expect(path.warnings).toHaveLength(chosen ? 1 : 0);
  }
  expect(model.warnings.inspectPending(initial)[0].warnings).toHaveLength(0);
});

test("argument-expression failure does not enter parse or schedule a warning", () => {
  const { model, context } = compare(`
    function input() { throw "before parse"; }
    let caught = false;
    try { url.parse(input()); } catch (error) { caught = error === "before parse"; }
    module.exports = caught;
  `, true);
  expect(model.warnings.inspectPending(context)[0].warnings).toHaveLength(0);
});

function nativeWarnings(body: string, insideNodeModules: boolean) {
  const relative = insideNodeModules ? "node_modules/pkg/index.cjs" : "entry.cjs";
  return withModuleGraphFixture({ [relative]: source(body) }, files => {
    const filename = Object.keys(files)[0];
    const oracle = `
      const warnings = [];
      process.on("warning", function(warning) { warnings.push({ name: warning.name, code: warning.code }); });
      require(process.argv[1]);
      const immediate = warnings.length;
      setImmediate(function() { process.stdout.write(JSON.stringify({ immediate: immediate, warnings: warnings })); });
    `;
    assertPinnedNode();
    return JSON.parse(execFileSync(process.env.PROPHET_NODE_BINARY || process.execPath,
      ["--no-global-search-paths", "-e", oracle, filename], { encoding: "utf8", timeout: 10000,
        env: { ...process.env, NODE_OPTIONS: "", NODE_PATH: "" }, stdio: ["ignore", "pipe", "pipe"] }));
  });
}

for (const insideNodeModules of [false, true]) {
  test(`warning eligibility follows the actual source location (${insideNodeModules ? "node_modules" : "application"})`, () => {
    const body = 'try { url.parse(null); } catch (error) {} url.parse("/one"); url.parse("/two"); module.exports = true;';
    expect(nativeWarnings(body, insideNodeModules)).toEqual({ immediate: 0,
      warnings: insideNodeModules ? [] : [{ name: "DeprecationWarning", code: "DEP0169" }] });
    const { model, context } = load(body, {}, insideNodeModules ? "/app/node_modules/pkg/index.js" : "/app/url.cjs");
    expect(model.warnings.inspectPending(context)[0].warnings).toHaveLength(insideNodeModules ? 0 : 1);
  });
}

test("a call without source metadata cannot invent warning eligibility", () => {
  const model = createLegacyURLModel();
  const initial = ExecutionContext({ ...nodeInitialExecutionContext.value, sourceFile: undefined,
    global: ESObject({ ...nodeInitialExecutionContext.value.global.properties, url: model.module }) });
  expect(evaluateCode('url.parse("/path");', initial)[0]).toMatchObject({ type: "ExecutionBoundary", kind: "unsupported", message: expect.stringMatching(/known source filename/) });
});

for (const body of [
  'url.parse("mailto:user@example.test");',
  'url.parse("//host/path", false, true);', 'url.parse("//user@host/path");',
  'url.parse("/path?x=1", true);',
  'url.parse("/path").format();', 'url.parse("/path").parse("/other");',
  'url.URL;', 'url.parse.name = "changed";',
  'String.prototype.charCodeAt = function() { throw "changed"; }; url.parse("/path");',
  'String.prototype.slice = function() { throw "changed"; }; url.parse(" /path");',
]) {
  test(`unmodeled URL domains and observable mutation remain explicit gaps: ${body}`, () => {
    expect(typeof createLegacyURLModel).toBe("function");
    expect(load(body).value).toMatchObject({ type: "ExecutionBoundary", kind: "unsupported" });
  });
}

test("arbitrary open URL strings remain an explicit parser gap", () => {
  expect(typeof createLegacyURLModel).toBe("function");
  expect(load("url.parse(input);", { input: ESString() }).value).toMatchObject({ type: "ExecutionBoundary", kind: "unsupported", message: expect.stringContaining("open symbolic URL") });
});

test("a conditional String prototype mutation cannot be ignored on the affected path", () => {
  expect(typeof createLegacyURLModel).toBe("function");
  const { value } = load(`
    if (selected) String.prototype.charCodeAt = function() { throw "changed"; };
    url.parse("/path");
  `, { selected: ESBoolean() });
  // The joined intrinsic presence is unknown. This guard conservatively stops
  // at that joined checkpoint; it does not claim the absent branch was parsed.
  expect(value).toMatchObject({ type: "ExecutionBoundary", kind: "unsupported",
    message: expect.stringContaining("modified String.prototype.charCodeAt") });
});

test("unknown numeric input still has a certain TypeError with an unknown diagnostic", () => {
  const { value, context } = load(`
    let caught = false;
    let message = "not reached";
    try { url.parse(input); } catch (error) { caught = error.name === "TypeError" && error.code === "ERR_INVALID_ARG_TYPE"; message = error.message; }
    module.exports = { caught: caught, message: message };
  `, { input: ESNumber() });
  if (!isESObject(value)) throw new Error("Expected error observations");
  const properties = getProperties(value, context);
  expect(properties.caught).toMatchObject({ value: true });
  expect(properties.message).toMatchObject({ type: "string", value: undefined });
});

for (const body of ['url.parse({});', 'url.parse(function() {});']) {
  test("invalid Url object diagnostics stay unsupported: " + body, () => {
    expect(load(body).value).toMatchObject({ type: "ExecutionBoundary", kind: "unsupported" });
  });
}

test("legacy URL coded error formatting stops at the unsupported toString read", () => {
  expect(load('try { url.parse(null); } catch (error) { error.toString(); }').value).toMatchObject({
    type: "ExecutionBoundary", kind: "unsupported", message: "Unmodeled property read 'toString'"
  });
});

test("Url initializes twelve fresh writable null fields in order, without parsing or warning", () => {
  const { model, context } = compare(`
    const C = url.Url;
    let argument = 0;
    const first = new C(argument++), next = new C();
    first.pathname = "/changed";
    module.exports = C === require("url").Url && C.name === "Url" && C.length === 0 &&
      C.prototype.constructor === C && first.constructor === C && first instanceof C &&
      first instanceof Object && !(C.prototype instanceof C) && next !== first && argument === 1 &&
      first.pathname === "/changed" && Object.keys(next).join(",") === "${fields.join(",")}" &&
      ${fields.map(f => "next." + f + " === null").join(" && ")};
  `, true);
  expect(model.warnings.inspectPending(context)[0].warnings).toHaveLength(0);
});

test("legacy parsing keeps the intrinsic constructor, shares its prototype and recognizes inherited instances", () => {
  compare(`
    const C = url.Url;
    function Derived() {}
    Derived.prototype = C.prototype;
    const other = new Derived(), instance = new C();
    url.Url = null;
    const parsed = url.parse("/path");
    module.exports = parsed.constructor === C && parsed instanceof C &&
      parsed.parse === instance.parse && parsed.parse.name === "parse" && parsed.parse.length === 3 &&
      url.parse(instance,true,true) === instance && url.parse(other,true,true) === other;
  `, true);
});

test("emitWarning can replace the live Url parser before validation, with ignored callback return", () => {
  compare(`
    const process = require("process");
    const C = url.Url, existing = new C();
    let calls = 0, receiver, args;
    process.emitWarning = function() {
      C.prototype.parse = function(a,b,c) {
        calls++;
        receiver = this;
        args = this.href === null && a === null && b === true && c === 2;
        this.path = "/override";
        return {};
      };
    };
    const parsed = url.parse(null,true,2);
    module.exports = parsed === receiver && parsed instanceof C && args && parsed.path === "/override" &&
      url.parse(existing) === existing && calls === 1;
  `, true);
});

test("Url parser override throws and noncallable failures propagate, then restoration succeeds", () => {
  compare(`
    const proto = url.Url.prototype, original = proto.parse;
    let caught = false, invalid = false;
    proto.parse = function() { this.href = "changed"; throw this; };
    try { url.parse("/fail"); } catch(e) { caught = e instanceof url.Url && e.href === "changed"; }
    proto.parse = 0;
    try { url.parse("/fail"); } catch(e) { invalid = e instanceof TypeError && e.message === "urlObject.parse is not a function"; }
    proto.parse = original;
    module.exports = caught && invalid && url.parse("/ok").pathname === "/ok";
  `, true);
});

test("a conditional Url parser replacement retains both the override and original branches", () => {
  const body = `
    let called = false;
    if (flag) url.Url.prototype.parse = function() { called = true; this.path = "override"; };
    const parsed = url.parse("/original");
    module.exports = {proof: flag ? called && parsed.path === "override" : !called && parsed.path === "/original", open: called};
  `;
  for (const flag of [true,false]) withModuleFixture(source("const flag = "+flag+";"+body+"module.exports=module.exports.proof;"), filename => {
    expect(nodeModuleObservation(filename)).toEqual({ kind: "return", value: encoded(true) });
  });
  const { value, context } = load(body, { flag: ESBoolean() });
  if (!isESObject(value)) throw Error("Expected proof observations");
  expect(getProperties(value, context).proof).toMatchObject({ value: true });
  expect(getProperties(value, context).open).toMatchObject({ type: "boolean", value: undefined });
});

test("detached Url calls reject missing receivers without emitting warnings", () => {
  const { model, context } = compare(`
    const C = url.Url;
    let failures = 0;
    try { C(); } catch (e) { if (e instanceof TypeError) failures++; }
    try { C.call(null); } catch (e) { if (e instanceof TypeError) failures++; }
    module.exports = failures === 2;
  `, true);
  expect(model.warnings.inspectPending(context)[0].warnings).toHaveLength(0);
});

for (const body of [
  'url.Url.prototype = {};',
  'url.Url.prototype.format = function() { return "unmodeled"; };',
  'url.Url.call({});',
  'new url.Url().resolve("x");',
  'url.Url.name = "changed";'
]) test("legacy Url retains boundary for " + body, () => {
  expect(load(body).value).toMatchObject({ type: "ExecutionBoundary", kind: "unsupported" });
});

for (const parser of ["url.parse", "Function.prototype.bind.call(url.parse,null)", "function(x){url.parse(x);}"]) {
  test("synchronous Url overrides stop recursive calls at a budget: " + parser, () => {
    expect(load("url.Url.prototype.parse = " + parser + "; url.parse('/');").value)
      .toMatchObject({ type: "ExecutionBoundary", kind: "budget" });
  });
}

test("finite parser reentry restores depth after a throw and across independent calls", () => {
  compare(`
    const proto = url.Url.prototype;
    let calls = 0;
    proto.parse = function(x) {
      calls++;
      if (x === 0) throw "leaf";
      this.path = x === 1 ? "ok" : url.parse(x-1).path;
    };
    let caught = false;
    try { url.parse(0); } catch (e) { caught = e === "leaf"; }
    module.exports = caught && url.parse(8).path === "ok" && url.parse(8).path === "ok" && calls === 17;
  `, true);
});

test("unmodeled object diagnostics leave the valid Url sibling and warning intact", () => {
  const model = createLegacyURLModel();
  const initial = ExecutionContext({ ...nodeInitialExecutionContext.value,
    global: ESObject({ ...nodeInitialExecutionContext.value.global.properties, flag: ESBoolean() }) });
  const file = "/app/url.cjs";
  const [done] = createCommonJSLoader({ [file]: source(`
    const x = new url.Url();
    module.exports = url.parse(flag ? {} : x) === x;
  `) }, { builtins: { url: model.module } }).load(file, initial);
  if (!isForkedCompletion(done)) throw Error("Expected conditional Url diagnostics");
  expect(done.consequent[0]).toMatchObject({ type: "ExecutionBoundary", kind: "unsupported" });
  expect(done.alternate[0]).toMatchObject({ type: "boolean", value: true });
  for (const [, branch] of [done.consequent, done.alternate]) {
    expect(model.warnings.inspectPending(branch)[0].warnings).toHaveLength(1);
  }
});

for (const target of ["url.Url.prototype.parse", "require('process').emitWarning"]) {
  test("unclassified replacement cannot prove noncallability for " + target, () => {
    const result = load(target + " = opaque; try { url.parse('/'); } catch(e) { module.exports = e.name; }",
      { opaque: {} });
    expect(result.value).toMatchObject({ type: "ExecutionBoundary", kind: "unsupported" });
  });
}

test("callback dispatch sees three arguments, ignores a fourth and shares ordinary Url state", () => {
  compare(`
    url.Url.prototype.parse = function() {
      "use strict";
      this.query = arguments.length === 3 && arguments[0] === "/x" &&
        arguments[1] === undefined && arguments[2] === undefined;
    };
    module.exports = url.parse("/x").query && url.parse("/x",undefined,undefined,4).query;
  `, true);
});

for (const [input, protocol, hostname, port, pathname, search, hash] of [
  ["http://example.test/path", "http:", "example.test", null, "/path", null, null],
  ["https://uploads.invalid/test", "https:", "uploads.invalid", null, "/test", null, null],
  ["https://localhost", "https:", "localhost", null, "/", null, null],
  ["http://127.0.0.1:80?x", "http:", "127.0.0.1", "80", "/", "?x", null],
  ["HTTP://AA-2.Example:0#?", "http:", "aa-2.example", "0", "/", null, "#?"],
  ["HtTpS://ONE.TEST:00443/a b?x=#z", "https:", "one.test", "00443", "/a%20b", "?x=", "#z"],
  ["https://a:65536//b/../c%2f@d?#", "https:", "a", "65536", "//b/../c%2f@d", "?", "#"],
  ["https://two.test:443/'?p=<x>#a b", "https:", "two.test", "443", "/%27", "?p=%3Cx%3E", "#a%20b"]
] as Array<[string, string, string, string | null, string, string | null, string | null]>) {
  test("legacy HTTP URL keeps authority and string fields for " + input, () => {
    const host = hostname + (port === null ? "" : ":" + port);
    const path = pathname + (search || "");
    compareFields(input, { protocol, slashes: true, hostname, port, host, pathname, search,
      query: search === null ? null : search.slice(1), hash, path, href: protocol + "//" + host + path + (hash || "") });
  });
}

test("HTTP URL parsing preserves protocol, port and query correlation for symbolic input", () => {
  const body = `
    const p = url.parse(selected ? "https://a.invalid?token" : "http://b.invalid:8080/send", false, true);
    module.exports = { proved: p instanceof url.Url && p.slashes === true && p.auth === null &&
      (selected ? p.hostname === "a.invalid" && p.port === null && p.path === "/?token" :
        p.host === "b.invalid:8080" && p.port === "8080" && p.query === null),
      uncertain: p.protocol === "https:", swapped: selected ? p.protocol === "http:" : p.protocol === "https:" };
  `;
  for (const choice of [true, false]) {
    compare(`const selected = ${choice};${body}module.exports = module.exports.proved && !module.exports.swapped;`, true);
  }
  const { value, context } = load(body, { selected: ESBoolean() });
  if (!isESObject(value)) throw new Error("Expected proof object");
  const properties = getProperties(value, context);
  for (const [field, expected] of [["proved", true], ["uncertain", undefined], ["swapped", false]] as Array<[string, boolean | undefined]>) {
    expect(resolveBoolean(properties[field] as ReturnType<typeof ESBoolean>, context.value.knowledge)).toBe(expected);
  }
});

for (const input of ["http:/a", "http:abc", "http:///x", "http://a:b@host", "https://user@test",
  "http://[::1]/", "https://é.test", "http://xn--a.example", "https://a%20b", "http://a:",
  "https://a:foo", "http://a:123456", "http://a..b", "http://a./", "http://a\\b", "https://a/a\tb",
  "http://" + "a".repeat(64), "http://" + "x.".repeat(130) + "test", "http://a/é"]) {
  test("unmodeled HTTP URL remains explicit for " + input, () => {
    expect(load(`url.parse(${JSON.stringify(input)});`).value)
      .toMatchObject({ type: "ExecutionBoundary", kind: "unsupported" });
  });
}

for (const target of ["String.prototype.toLowerCase", "url.Url.prototype.parseHost", "url.Url.prototype.format",
  "RegExp.prototype.exec", "RegExp.prototype.test"]) {
  test("legacy HTTP URL stops for a changed " + target, () => {
    expect(load(target + ' = function() { throw "changed"; }; url.parse("http://example.test/path");').value)
      .toMatchObject({ type: "ExecutionBoundary", kind: "unsupported" });
  });
}

for (const dependency of [false, true]) {
  test("HTTP URL warnings respect source and remain once-only in dependency=" + dependency, () => {
    const body = 'url.parse("https://a.test"); url.parse("http://b.test"); module.exports = true;';
    expect(nativeWarnings(body, dependency)).toEqual({ immediate: 0, warnings: dependency ? [] :
      [{ name: "DeprecationWarning", code: "DEP0169" }] });
    const { value, model, context } = load(body, {}, dependency ? "/app/node_modules/pkg/index.js" : "/app/url.cjs");
    expect(value).toMatchObject({ type: "boolean", value: true });
    expect(model.warnings.inspectPending(context)[0].warnings).toHaveLength(dependency ? 0 : 1);
  });
}

test("unknown authority leaves the ordinary HTTP URL branch and warning intact", () => {
  const model = createLegacyURLModel();
  const initial = ExecutionContext({ ...nodeInitialExecutionContext.value,
    global: ESObject({ ...nodeInitialExecutionContext.value.global.properties, flag: ESBoolean() }) });
  const file = "/app/url.cjs";
  const [done] = createCommonJSLoader({ [file]: source(`
    module.exports = url.parse(flag ? "https://a:bad" : "http://ok.test").host;
  `) }, { builtins: { url: model.module } }).load(file, initial);
  if (!isForkedCompletion(done)) throw Error("Expected conditional URL boundary");
  expect(done.consequent[0]).toMatchObject({ type: "ExecutionBoundary", kind: "unsupported" });
  expect(done.alternate[0]).toMatchObject({ type: "string", value: "ok.test" });
  for (const [, branch] of [done.consequent, done.alternate]) {
    expect(model.warnings.inspectPending(branch)[0].warnings).toHaveLength(1);
  }
});

test("legacy URL path-only parsing does not consult toLowerCase", () => {
  compare('String.prototype.toLowerCase = function(){throw "changed";}; module.exports = url.parse("/ONE").path;', "/ONE");
});

test("HTTP parsing keeps literal escaped delimiters and escapes ASCII in all suffix fields", () => {
  const raw = " !\"$%&'()*+,-./:;<=>@[]^_`{|}~%3F%23";
  const escaped = "%20!%22$%&%27()*+,-./:;%3C=%3E@[]%5E_%60%7B%7C%7D~%3F%23";
  compareFields("http://a/" + raw + "?" + raw + "#" + raw,
    { protocol: "http:", slashes: true, host: "a", hostname: "a", pathname: "/" + escaped,
      search: "?" + escaped, query: escaped, hash: "#" + escaped, path: "/" + escaped + "?" + escaped,
      href: "http://a/" + escaped + "?" + escaped + "#" + escaped });
});

test("pinned Url prototype inventory ends at Object.prototype with writable data keys", () => {
  const script = `
    const prototype = require('url').Url.prototype;
    const descriptors = Object.getOwnPropertyDescriptors(prototype);
    process.stdout.write(JSON.stringify({
      keys: Reflect.ownKeys(prototype).map(String).sort(),
      data: Object.values(descriptors).every(d => 'value' in d && d.writable && d.configurable),
      parent: Object.getPrototypeOf(prototype) === Object.prototype,
      inherited: Reflect.ownKeys(Object.prototype).map(String).sort()
    }));
  `;
  const info = execFileSync(process.env.PROPHET_NODE_BINARY || process.execPath,
    ["--no-global-search-paths", "-e", script], { encoding: "utf8", timeout: 10000,
      env: { ...process.env, NODE_OPTIONS: "", NODE_PATH: "" } });
  expect(JSON.parse(info)).toEqual({
    keys: ["constructor", "format", "parse", "parseHost", "resolve", "resolveObject"], data: true, parent: true,
    inherited: ["__defineGetter__", "__defineSetter__", "__lookupGetter__", "__lookupSetter__", "__proto__",
      "constructor", "hasOwnProperty", "isPrototypeOf", "propertyIsEnumerable", "toLocaleString", "toString", "valueOf"]
  });
});

test("legacy URL extension reads reach Object.prototype and own writes shadow inherited values", () => {
  compare(`
    const a = url.parse("https://uploads.invalid/send"), b = new url.Url();
    const absent = a.headers === undefined && !("headers" in a) && a.timeout === undefined &&
      b.headers === undefined && url.Url.prototype.protocol === undefined;
    Object.prototype.headers = "inherited";
    const inherited = "headers" in a && b.headers === "inherited" && a.headers === "inherited";
    a.headers = "local";
    const local = a.hasOwnProperty("headers") && a.headers === "local" && b.headers === "inherited";
    delete a.headers;
    const restored = a.headers === "inherited";
    module.exports = absent && inherited && local && restored && !a.hasOwnProperty("headers") &&
      a.host === "uploads.invalid" && a.constructor === url.Url && "parse" in b && b.host === null;`, true);
});

test("ordinary Url instance writes may shadow a writable native method without revealing it", () => {
  compare(`
    const a = new url.Url();
    a.resolve = function(){ return this; };
    module.exports = a.resolve() === a && a.hasOwnProperty("resolve");
  `, true);
});

for (const body of [
  'Object.prototype.headers = true; delete Object.prototype.headers;',
  'url.Url.prototype.headers = true;', 'new url.Url().format;', 'new url.Url().resolveObject;',
  'new url.Url().parseHost;', 'new url.Url().__lookupGetter__;', '"format" in new url.Url();',
  'Object.keys(url.Url.prototype);', 'Object.getOwnPropertyDescriptor(url.Url.prototype,"headers");'
]) test("guarded Url prototype operation " + body, () => {
  expect(load(body).value).toMatchObject({ type:"ExecutionBoundary", kind:"unsupported" });
});

test("selected native lookup stops while a missing extension returns undefined", () => {
  const model = createLegacyURLModel();
  const initial = ExecutionContext({ ...nodeInitialExecutionContext.value,
    global: ESObject({ ...nodeInitialExecutionContext.value.global.properties, flag: ESBoolean() }) });
  const file = "/app/url.cjs";
  const [done] = createCommonJSLoader({ [file]: source(`
    const u = new url.Url();
    if (flag) u.resolve; else module.exports = u.timeout === undefined;
  `) }, { builtins: { url: model.module } }).load(file, initial);
  if (!isForkedCompletion(done)) throw Error("Expected conditional lookup boundary");
  expect(done.consequent[0]).toMatchObject({ type: "ExecutionBoundary", kind: "unsupported" });
  expect(done.alternate[0]).toMatchObject({ type: "boolean", value: true });
});

test("a conditional own Url extension keeps the inherited alternative", () => {
  const body = `
    const parsed = url.parse("http://a.test");
    Object.prototype.timeout = 5;
    Object.prototype.host = "other.test";
    if (selected) parsed.timeout = 1;
    module.exports = { proof: parsed.host === "a.test" && "timeout" in parsed &&
      (selected ? parsed.timeout === 1 : parsed.timeout === 5), open: parsed.timeout === 1 };
  `;
  for (const choice of [true, false]) compare(`const selected = ${choice};${body}module.exports = module.exports.proof;`, true);
  const { value, context } = load(body, { selected: ESBoolean() });
  if (!isESObject(value)) throw new Error("Expected conditional extension result");
  const properties = getProperties(value, context);
  expect(resolveBoolean(properties.proof as ReturnType<typeof ESBoolean>, context.value.knowledge)).toBe(true);
  expect(resolveBoolean(properties.open as ReturnType<typeof ESBoolean>, context.value.knowledge)).toBeUndefined();
});

for (const strict of [false, true]) {
  test("Url writes obey inherited non-writable Object data with strict=" + strict, () => {
    const body = `module.exports = (function(){
      ${strict ? '"use strict";' : ""}
      const u = url.parse("HTTP://a.test");
      let caught = false, calls = 0;
      try { u.tag = ++calls; } catch(e) { caught = e instanceof TypeError; }
      return caught === ${strict} && calls === 1 && u.tag === 3 && !u.hasOwnProperty("tag");
    })();`;
    withModuleFixture(source('Object.defineProperty(Object.prototype,"tag",{value:3});' + body), filename => {
      expect(nodeModuleObservation(filename)).toEqual({ kind: "return", value: encoded(true) });
    });
    const inherited = defineDataProperty(getObjectPrototype(), "tag", ESNumber(3), {
      writable: ESBoolean(false), enumerable: ESBoolean(false), configurable: ESBoolean(false)
    }, nodeInitialExecutionContext);
    const file = "/app/url.cjs";
    const [done] = createCommonJSLoader({ [file]: source(body) },
      { builtins: { url: createLegacyURLModel().module } }).load(file, inherited);
    expect(done).toMatchObject({ type: "boolean", value: true });
  });
}

for (const parent of ["Object", "url.Url"]) {
  for (const expression of ["new url.Url()", 'url.parse("http://a.test")',
    '(url.Url.prototype.parse = function(){ called = true; }, url.parse("/"))']) {
    test("guard inherited native Url initialization on " + parent + " for " + expression, () => {
      const body = `let called = false, denied = false;
        try { ${expression}; } catch (e) { denied = e instanceof TypeError; }
        module.exports = denied && !called;`;
      withModuleFixture(source(`Object.defineProperty(${parent}.prototype,"host",{value:3});` + body), filename => {
        expect(nodeModuleObservation(filename)).toEqual({ kind: "return", value: encoded(true) });
      });
      const model = createLegacyURLModel();
      const target = parent === "Object" ? getObjectPrototype() :
        (model.module.properties.Url as WithProperties).properties.prototype as WithProperties;
      const initial = defineDataProperty(target, "host", ESNumber(3), {
        writable: ESBoolean(false), enumerable: ESBoolean(false), configurable: ESBoolean(false)
      }, nodeInitialExecutionContext);
      const file = "/app/url.cjs";
      const [done] = createCommonJSLoader({ [file]: source(body) },
        { builtins: { url: model.module } }).load(file, initial);
      expect(done).toMatchObject({ type: "ExecutionBoundary", kind: "unsupported",
        message: expect.stringMatching(/Url initialization.*host/) });
    });
  }
}

test("only proven writable inherited fields allow direct Url initialization", () => {
  const file = "/app/url.cjs";
  const body = 'const u = url.parse("http://a.test"); module.exports = u.host === "a.test" && u.hasOwnProperty("host");';
  withModuleFixture(source('Object.defineProperty(Object.prototype,"host",{value:3,writable:true});' + body), filename => {
    expect(nodeModuleObservation(filename)).toEqual({ kind: "return", value: encoded(true) });
  });
  for (const known of [true, false]) {
    const initial = defineDataProperty(getObjectPrototype(), "host", ESNumber(3), {
      writable: known ? ESBoolean(true) : ESBoolean(), enumerable: ESBoolean(false), configurable: ESBoolean(false)
    }, nodeInitialExecutionContext);
    const [done] = createCommonJSLoader({ [file]: source(body) },
      { builtins: { url: createLegacyURLModel().module } }).load(file, initial);
    expect(done).toMatchObject(known ? { type: "boolean", value: true } :
      { type: "ExecutionBoundary", kind: "unsupported", message: expect.stringMatching(/Url initialization.*host/) });
  }
});
