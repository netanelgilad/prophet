import { execFileSync } from "child_process";
import { mkdtempSync, realpathSync, rmdirSync, unlinkSync, writeFileSync } from "fs";
import { tmpdir } from "os";
import { join } from "path";
import { createCommonJSLoader, evaluateCommonJS, nodeInitialExecutionContext } from "../src";
import { ESObject } from "../src/Object";
import { ESBoolean } from "../src/boolean/ESBoolean";
import { createHostFunction } from "../src/effects";
import { ExecutionContext, TExecutionContext } from "../src/execution-context/ExecutionContext";
import { synchronousSites } from "../src/execution-context/source-sites";
import { isThrownValue, Undefined } from "../src/types";
import { assertPinnedNode } from "./commonjs/oracle";

function hook(limit = 32) {
  const observations: ReturnType<typeof synchronousSites>[] = [];
  let saved: TExecutionContext | undefined;
  const probe = createHostFunction("probe", (_, context) => {
    saved = context;
    observations.push(synchronousSites(context, limit));
    return [Undefined, context];
  });
  const initial = ExecutionContext({ ...nodeInitialExecutionContext.value, global: ESObject({
    ...nodeInitialExecutionContext.value.global.properties, probe, guard: ESBoolean()
  }) });
  return { initial, observations, saved: () => saved! };
}

function compare(source: string) {
  assertPinnedNode();
  const directory = realpathSync(mkdtempSync(join(tmpdir(), "prophet-sites-")));
  const filename = join(directory, "entry.cjs");
  writeFileSync(filename, source);
  try {
    const native = execFileSync(process.env.PROPHET_NODE_BINARY || process.execPath,
      ["--no-global-search-paths", "-e", `
        const observations = [];
        Error.prepareStackTrace = (_, sites) => sites;
        global.probe = function probe() {
          const target = {};
          Error.captureStackTrace(target, probe);
          observations.push(target.stack.filter(site => site.getFileName() === process.argv[1])
            .map(site => ({ file: site.getFileName(), line: site.getLineNumber(),
              column: site.getColumnNumber(), wrapper: site.getFunctionName() === null })));
        };
        require(process.argv[1]);
        process.stdout.write(JSON.stringify(observations));
      `, filename], { encoding: "utf8", env: { ...process.env, NODE_OPTIONS: "", NODE_PATH: "" } });
    const { initial, observations, saved } = hook();
    const [result, after] = evaluateCommonJS(source, filename, initial);
    expect(isThrownValue(result)).toBe(false);
    expect(observations.length).toBeGreaterThan(0);
    expect(observations.map(value => value.sites)).toEqual(JSON.parse(native));
    expect(observations.every(value => value.tail === "commonjs")).toBe(true);
    expect(synchronousSites(saved(), 32)).toEqual({ sites: [], tail: "unknown" });
    expect(after.value.activation).toBeUndefined();
  } finally {
    unlinkSync(filename);
    rmdirSync(directory);
  }
}

test("direct calls retain native positions through nested calls, returns and caught throws", () => {
  compare(`#!/usr/bin/env node\r\n"use strict";
    function getStack() { var obj = { capture: probe }; obj.capture(); }
    function depd() { getStack(); throw 2; }
    function factory() { return depd; }
    try { factory()("express"); } catch (e) { probe(); }
    getStack();
    probe();
  `);
  compare("var obj = { capture: probe }; obj. /* ok */ capture();\nobj\n.capture();");
  compare("\ufeffprobe();\r\n'😀'; probe();");
});

test("each symbolic caller gets its own site and the depth bound never fabricates a tail", () => {
  const source = "function f(){probe();}\nif (guard) f();\nelse f();";
  const { initial, observations } = hook();
  evaluateCommonJS(source, "/entry.cjs", initial);
  expect(observations.map(o => o.sites.map(s => s.line))).toEqual([[1, 2], [1, 3]]);
  const bounded = hook(1);
  evaluateCommonJS(source, "/entry.cjs", bounded.initial);
  expect(bounded.observations.map(o => [o.sites.length, o.tail])).toEqual([[1, "limit"], [1, "limit"]]);
  expect(() => synchronousSites(initial, Infinity)).toThrow();
});

test("indirect calls, eval and computed references never borrow the nearest call position", () => {
  const { initial, observations } = hook();
  evaluateCommonJS(`function f(){probe();} f.call(null);
    var obj = { method: probe }; obj["method"]();
    eval("probe()");
    probe();`, "/entry.cjs", initial);
  expect(observations.map(o => [o.sites.length, o.tail])).toEqual([
    [1, "unknown"], [0, "unknown"], [0, "unknown"], [1, "commonjs"]
  ]);
});

test("parentheses, escaped spellings and separated chains stop at uncertain source positions", () => {
  const { initial, observations } = hook();
  evaluateCommonJS(String.raw`
    function factory() { return probe; }
    (probe)();
    var obj = { capture: probe };
    (obj.capture)();
    pr\u006fbe();
    factory() /* gap */ ();
    obj. /* ok */ capture();
  `, "/entry.cjs", initial);
  expect(observations.map(o => [o.sites.length, o.tail])).toEqual([
    [0, "unknown"], [0, "unknown"], [0, "unknown"], [0, "unknown"], [1, "commonjs"]
  ]);
});

test("nested require stops at the inner wrapper, escaped functions retain their own file", () => {
  const { initial, observations } = hook();
  const loader = createCommonJSLoader({
    "/entry.cjs": "var f = require('./child.cjs'); f();",
    "/child.cjs": "probe(); module.exports = function f(){ probe(); };"
  });
  loader.load("/entry.cjs", initial);
  expect(observations.map(o => o.sites.map(s => s.file))).toEqual([
    ["/child.cjs"], ["/child.cjs", "/entry.cjs"]
  ]);
  expect(observations.every(o => o.tail === "commonjs")).toBe(true);
});

test("host failures clear live sites, including when the started context escapes", () => {
  let saved: TExecutionContext | undefined;
  const stop = createHostFunction("stop", (_, context) => {
    saved = context;
    expect(synchronousSites(context, 0)).toEqual({ sites: [], tail: "limit" });
    expect(synchronousSites(context, 32).tail).toBe("commonjs");
    throw new Error("stop model");
  });
  const initial = ExecutionContext({ ...nodeInitialExecutionContext.value, global: ESObject({
    ...nodeInitialExecutionContext.value.global.properties, stop
  }) });
  expect(() => evaluateCommonJS("stop();", "/entry.cjs", initial)).toThrow("stop model");
  expect(synchronousSites(saved!, 32)).toEqual({ sites: [], tail: "unknown" });
  for (const limit of [-1, 1.5, 33, NaN]) expect(() => synchronousSites(saved!, limit)).toThrow(RangeError);
});
