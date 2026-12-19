import { evaluateCode, isForkedCompletion, nodeInitialExecutionContext } from "../src";
import { ESBoolean } from "../src/boolean/ESBoolean";
import { setVariablesInScope } from "../src/execution-context/ExecutionContext";
import { opaqueReference } from "../src/execution-context/opaque-reference";
import { ESObject } from "../src/Object";
import { toPrimitiveSymbol } from "../src/Object/wellKnownSymbols";
import { ESString } from "../src/string/String";
import { resolveBoolean } from "../src/symbolic";
import { Any, ESNumber, TESBoolean, Undefined } from "../src/types";
import { assertPinnedNode, compareModule } from "./commonjs/oracle";

beforeAll(assertPinnedNode);

function run(source: string, values: Record<string, Any> = {}) {
  return evaluateCode(source, setVariablesInScope(nodeInitialExecutionContext, values));
}

const reserved = ";/?:@&=+$,#";
const escaped = "%3B%2F%3F%3A%40%26%3D%2B%24%2C%23";
const ascii = Array.from({length: 128}, (_, i) => String.fromCharCode(i)).join("");
const boundaries = "\u0080\u07ff\u0800\ud7ff\ue000\uffff\ud800\udc00\udbff\udfff";
for (const name of ["encodeURI", "encodeURIComponent"]) {
  for (const [title, source] of [
    ["ASCII, Unicode scalar boundaries and reserved characters", `
      const text = ${JSON.stringify(ascii + boundaries)};
      const answer = f(text);
      module.exports = answer === ${JSON.stringify((name === "encodeURI" ? encodeURI : encodeURIComponent)(ascii + boundaries))} &&
        f("${reserved}") === "${name === "encodeURI" ? reserved : escaped}" &&
        f(" %2f") === "%20%252f" && f("") === "";
    `],
    ["metadata and nonconstructor", `
      let n = 0;
      try { new f(++n); } catch (e) { if (e instanceof TypeError) n++; }
      module.exports = n === 2 && f.length === 1 && f.name === "${name}" && f.prototype === undefined &&
        f.call(null, " ") === "%20" && f.apply(null, ["%"]) === "%25";
    `],
    ["primitive conversions", `
      module.exports = f() === "undefined" && f(null) === "null" && f(false) === "false" &&
        f(-0) === "0" && f(NaN) === "NaN" && f(Infinity) === "Infinity";
    `],
    ["argument order and current fallback", `
      let log = "";
      const input = { toString() {
        log += "s";
        this.valueOf = function() { log += "v"; return "a b"; };
        return {};
      }, valueOf() { throw "stale"; } };
      function extra() { log += "a"; return {toString() { throw "ignored"; }}; }
      module.exports = f(input, extra()) === "a%20b" && log === "asv";
    `],
    ["abrupt conversion and symbols", `
      let n = 0;
      try { f({toString(){throw "stop";}}); } catch (e) { if (e === "stop") n++; }
      try { f(Symbol("a")); } catch (e) { if (e instanceof TypeError) n++; }
      try { f({toString(){return Symbol.iterator;}}); } catch (e) { if (e instanceof TypeError) n++; }
      try { f({toString(){return {};}, valueOf(){return {};}}); } catch (e) { if (e instanceof TypeError) n++; }
      module.exports = n === 4;
    `]
  ]) test(name + " " + title, () => {
    expect(compareModule("const f = " + name + ";" + source).loaded).toMatchObject({value: true});
  });

  for (const text of ["\ud800", "a\udbff", "\udc00", "a\udfff", "\ud800\ud800", "\ud800x", "\ud800\udc00\udfff"]) {
    test(name + " rejects malformed " + JSON.stringify(text), () => {
      expect(compareModule(`
        let caught = false;
        try { ${name}(${JSON.stringify(text)}); } catch (e) { caught = e instanceof URIError && e.message === "URI malformed"; }
        module.exports = caught;
      `).loaded).toMatchObject({value: true});
    });
  }

  test(name + " correlates converted input with a URIError or a normal result", () => {
    const [done, ctx] = run(`
      let touched = false, caught = false, result = "";
      const x = { toString(){ touched = true; return selected ? "a b" : "\\uD800"; } };
      try { result = ${name}(x); } catch (e) { caught = e instanceof URIError; }
      const proof = selected ? !caught && result === "a%20b" : caught && result === "";
    `, {selected: ESBoolean()});
    expect(done).toBe(Undefined);
    expect(ctx.value.scope.touched).toMatchObject({value: true});
    expect(resolveBoolean(ctx.value.scope.proof as TESBoolean)).toBe(true);
    expect(resolveBoolean(ctx.value.scope.caught as TESBoolean)).toBeUndefined();
  });

  const opaque = opaqueReference(ESObject());
  const unknowns: Record<string, Any> = {
    open: ESString(), numeric: ESNumber(), segmented: ESString([ESString("a"), ESString()]),
    opaque, inherited: Object.assign(ESObject(), {prototype: opaque}),
    hook: Object.assign(ESObject(), {wellKnownSymbols: new Map([[toPrimitiveSymbol, ESNumber(1)]])}),
    missingKind: {}, method: ESObject({toString: {}, valueOf: ESNumber(1)})
  };
  for (const key of Object.keys(unknowns)) test(name + " preserves the normal branch beside " + key, () => {
    const [done] = run(`
      let log = "before";
      if (selected) { try { ${name}(input); log = "wrong"; } catch (e) { log = "caught"; } }
      else log = ${name}("a b");
    `, {input: unknowns[key], selected: ESBoolean()});
    if (!isForkedCompletion(done)) throw Error("expected guarded completion");
    expect(done.consequent[0]).toMatchObject({type: "ExecutionBoundary", kind: "unsupported"});
    expect(done.consequent[1].value.scope.log).toMatchObject({value: "before"});
    expect(done.alternate[1].value.scope.log).toMatchObject({value: "a%20b"});
  });

  test(name + " limits input after conversion and admits worst-case output at the limit", () => {
    const [done] = run(`
      let touched = false;
      const result = ${name}({toString(){ touched = true; return selected ? long : exact; }});
    `, {selected: ESBoolean(), long: ESString("x".repeat(65537)), exact: ESString("\u0800".repeat(65536))});
    if (!isForkedCompletion(done)) throw Error("expected budget sibling");
    expect(done.consequent[0]).toMatchObject({kind: "budget"});
    expect(done.consequent[1].value.scope.touched).toMatchObject({value: true});
    expect(done.alternate[1].value.scope.result).toMatchObject({value: "%E0%A0%80".repeat(65536)});
  });

  test(name + " preserves conversion effects before an unknown result", () => {
    const [done] = run(`
      let touched = false;
      const input = {toString(){ touched = true; return selected ? open : "%"; }};
      const result = ${name}(input);
    `, {selected: ESBoolean(), open: ESString()});
    if (!isForkedCompletion(done)) throw Error("expected guarded conversion");
    expect(done.consequent[0]).toMatchObject({kind: "unsupported"});
    expect(done.consequent[1].value.scope.touched).toMatchObject({value: true});
    expect(done.alternate[1].value.scope.result).toMatchObject({value: "%25"});
  });

  for (const op of ["f.length = 0", "f.call = null", "f.apply = null", "f.prototype = {}",
    "f.name = 'other'", "f.caller", "Object.keys(f)"]) {
    test(name + " preserves the other branch beside " + op, () => {
      const [done] = run(`
        const f = ${name};
        let result = "";
        if (selected) { ${op}; } else result = f("%");
      `, {selected: ESBoolean()});
      if (!isForkedCompletion(done)) throw Error("expected guarded metadata");
      expect(done.consequent[0]).toMatchObject({kind: "unsupported"});
      expect(done.alternate[1].value.scope.result).toMatchObject({value: "%25"});
    });
  }

  test(name + " bounds recursive conversions and resets after a stop", () => {
    const [done] = run(`const x = {toString(){return ${name}(x);}}; ${name}(x);`);
    expect(done).toMatchObject({kind: "budget"});
    const [after, ctx] = run(`const result = ${name}({toString(){return ${name}(" ");}});`);
    expect(after).toBe(Undefined);
    expect(ctx.value.scope.result).toMatchObject({value: "%2520"});
  });
}
