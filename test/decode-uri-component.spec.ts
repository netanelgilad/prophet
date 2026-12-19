import { execFileSync } from "child_process";
import { evaluateCode, isForkedCompletion, nodeInitialExecutionContext } from "../src";
import { ESBoolean } from "../src/boolean/ESBoolean";
import { setVariablesInScope } from "../src/execution-context/ExecutionContext";
import { ESString } from "../src/string/String";
import { resolveBoolean } from "../src/symbolic";
import { Any, Undefined } from "../src/types";
import { assertPinnedNode, compareModule } from "./commonjs/oracle";

beforeAll(assertPinnedNode);

function run(source: string, inputs: Record<string, Any> = {}) {
  return evaluateCode(source, setVariablesInScope(nodeInitialExecutionContext, inputs));
}

test("decodeURIComponent decodes every reserved escape once and leaves literal plus alone", () => {
  expect(compareModule(`
    const encoded = "%3b%2F%3f%3A%40%26%3D%2b%24%2c%23";
    module.exports = decodeURIComponent(encoded + "+%252f") === ";/?:@&=+$,#+%2f" &&
      decodeURI(encoded) === encoded && decodeURIComponent !== decodeURI;
  `).loaded).toMatchObject({value: true});
});

test("function metadata, receiver independence, omitted argument and primitive conversions", () => {
  expect(compareModule(`
    let caught = false;
    try { new decodeURIComponent("x"); } catch (e) { caught = e instanceof TypeError; }
    module.exports = caught && decodeURIComponent.length === 1 && decodeURIComponent.name === "decodeURIComponent" &&
      decodeURIComponent.prototype === undefined && decodeURIComponent.call(null, "%2f") === "/" &&
      decodeURIComponent() === "undefined" && decodeURIComponent(null) === "null" &&
      decodeURIComponent(false) === "false" && decodeURIComponent(12) === "12";
  `).loaded).toMatchObject({value: true});
});

test("extra arguments run before string-hint lookup, fallback sees mutations and abrupt exits win", () => {
  expect(compareModule(`
    let log = "";
    function extra() { log += "a"; return {toString(){ throw "unused"; }}; }
    const input = {toString() {
      log += "s";
      input.valueOf = function() { log += "v"; return "%2F"; };
      return {};
    }, valueOf() { throw "stale"; }};
    const result = decodeURIComponent(input, extra());
    let caught = false;
    try { decodeURIComponent({toString(){throw "input";}, valueOf(){log = "wrong";}}); }
    catch(e) { caught = e === "input"; }
    module.exports = caught && result === "/" && log === "asv";
  `).loaded).toMatchObject({value: true});
});

test("all single bytes, UTF-8 boundaries, malformed sequences and raw UTF-16 agree with pinned Node", () => {
  const inputs = [
    ...Array.from({length: 256}, (_, i) => "%" + i.toString(16).padStart(2, "0")),
    "", "\ud800%00\udc00", "%C2%80", "%df%bf", "%e0%a0%80", "%ED%9F%BF", "%ee%80%80",
    "%ef%bb%bf", "%ef%bf%bf", "%F0%90%80%80", "%F4%8F%BF%BF", "%", "%A", "%g0", "%0G",
    "%C0%AF", "%C1%BF", "%c2%7f", "%C2A0", "%E0%80%AF", "%E0%A0", "%ED%A0%80",
    "%F0%80%80%AF", "%F0%90%80", "%F4%90%80%80", "%F5%80%80%80", "ok%41%ff"
  ];
  const source = `let answer;
    try { answer = decodeURIComponent(input); }
    catch (e) { if (!(e instanceof URIError)) throw e; answer = e.name + ":" + e.message; }`;
  const expected = JSON.parse(execFileSync(process.env.PROPHET_NODE_BINARY || process.execPath,
    ["--no-global-search-paths", "-e", `process.stdout.write(JSON.stringify(JSON.parse(process.argv[1]).map(input => {
      ${source} return answer;
    })))`, JSON.stringify(inputs)], {encoding: "utf8", timeout: 10000, env: {NODE_OPTIONS: "", NODE_PATH: ""}}));
  inputs.forEach((input, i) => {
    const [result, after] = run(source, {input: ESString(input)});
    expect(result).toBe(Undefined);
    expect(after.value.scope.answer).toMatchObject({value: expected[i]});
  });
});

test("conditional decoding correlates the caught URIError and decoded value with the original choice", () => {
  const [result, after] = run(`
    let visits = 0, answer = "", caught = false;
    const input = {toString(){ visits++; return selected ? "%2F" : "%ED%A0%80"; }};
    try { answer = decodeURIComponent(input); } catch(e) { caught = e instanceof URIError; }
    const proof = selected ? answer === "/" && !caught : answer === "" && caught;
  `, {selected: ESBoolean()});
  expect(result).toBe(Undefined);
  expect(after.value.scope.visits).toMatchObject({value: 1});
  expect(resolveBoolean(after.value.scope.proof as any, after.value.knowledge)).toBe(true);
  expect(resolveBoolean(after.value.scope.caught as any, after.value.knowledge)).toBeUndefined();
});

const boundaries: [string, {type:string}, string][] = [
  ["decodeURIComponent", ESString(), "unsupported"],
  ["decodeURIComponent", {type: "unclassified"}, "unsupported"],
  ["decodeURI", {type: "unclassified"}, "unsupported"],
  ["decodeURIComponent", ESString("x".repeat(65537)), "budget"]
];
for (const [decoder, candidate, kind] of boundaries) test(decoder + " retains converted prefix and sibling for " + kind + " " + candidate.type, () => {
  const [result] = run(`
    let log = "";
    const input = {toString(){ log = "converted"; return selected ? candidate : "%41"; }};
    try { log = ${decoder}(input); } catch(e) { log = "caught"; }
  `, {selected: ESBoolean(), candidate});
  if (!isForkedCompletion(result)) throw new Error("expected partial fork");
  expect(result.consequent[0]).toMatchObject({type: "ExecutionBoundary", kind, message: expect.stringContaining(decoder)});
  expect(result.consequent[1].value.scope.log).toMatchObject({value: "converted"});
  expect(result.alternate[0]).toBe(Undefined);
  expect(result.alternate[1].value.scope.log).toMatchObject({value: "A"});
});

test("component input limit counts source UTF-16 units before decoding", () => {
  const prefix = "x".repeat(65533);
  const [result, after] = run("const answer = decodeURIComponent(input);", {input: ESString(prefix + "%2F")});
  expect(result).toBe(Undefined);
  expect(after.value.scope.answer).toMatchObject({value: prefix + "/"});
});
