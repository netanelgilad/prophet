import { execFileSync } from "child_process";
import { resolve } from "path";

// Each case must load its entry before the evaluator or any VM test helper.
for (const entry of [
  "execution-context/Heap", "Function/boxing", "boolean/ESBoolean", "string/String", "string/match",
  "number/Number", "Object/ObjectConstructor", "ASTResolvers", "index"
]) {
  test(entry + " can initialize first without losing intrinsic registrations", () => {
    jest.resetModules();
    const first = require("../src/" + entry);
    const { evaluateCode, nodeInitialExecutionContext } = require("../src");
    const { writeMapData } = require("../src/execution-context/Heap");
    if (entry === "execution-context/Heap") expect(first.writeMapData).toBe(writeMapData);
    const [, prior] = evaluateCode("const m = new Map(), key = {}, value = {};", nodeInitialExecutionContext);
    const { m, key, value } = prior.value.scope;
    const stored = writeMapData(m, { kind: "entries", entries: [{ key, value }] }, prior);
    const [result, after] = evaluateCode(`
      function box() { return this; }
      const s = box.call("ok");
      const proof = s[1] === "k" && s.length === 2 &&
        "abc3".match(3).index === 3 && s.match("k")[0] === "k" &&
        Object.getPrototypeOf("ok") === String.prototype &&
        Object.getPrototypeOf(1) === Number.prototype &&
        Object.getPrototypeOf(false) === Boolean.prototype &&
        m.get(key) === value && m.set(s, 7).get(s) === 7;
    `, stored);
    expect(result).toMatchObject({ type: "undefined" });
    expect(after.value.scope.proof).toMatchObject({ value: true });
    const [boundary] = evaluateCode("String.prototype.repeat;", after);
    expect(boundary).toMatchObject({ kind: "unsupported" });
  });
}

test("a fresh CLI process retains indexed strings and boxed receiver identity", () => {
  const { assertPinnedNode, withModuleFixture, nodeModuleObservation } = require("./commonjs/oracle");
  const { decodeGraph } = require("./decode-cli-graph");
  assertPinnedNode();
  withModuleFixture(`
    function box() { return this; }
    const key = box.call("ok");
    const m = new Map().set(key, key[1]);
    module.exports = m.get(key) === "k" && !m.has(box.call("ok"));
  `, (filename: string) => {
    expect(nodeModuleObservation(filename)).toEqual({ kind: "return", value: { type: "boolean", value: true } });
    const output = execFileSync(process.env.PROPHET_NODE_BINARY || process.execPath,
      [resolve("bin/prophet.js"), "--", filename],
      { encoding: "utf8", timeout: 30000, env: { ...process.env, NODE_OPTIONS: "", NODE_PATH: "" } });
    expect(decodeGraph(JSON.parse(output)).completion).toMatchObject({ type: "boolean", value: true });
  });
}, 40000);
