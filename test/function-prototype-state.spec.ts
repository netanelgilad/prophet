import { evaluateCode, nodeInitialExecutionContext, isForkedCompletion } from "../src";
import { ESBoolean } from "../src/boolean/ESBoolean";
import { encodeGraph } from "../src/cli/graph";
import { setVariablesInScope, TExecutionContext } from "../src/execution-context/ExecutionContext";
import { defineDataProperty, getProperties, removeProperty, writeFunctionPrototype } from "../src/execution-context/Heap";
import { assumeInContext, mergeContexts } from "../src/execution-context/branches";
import { getFunctionPrototype } from "../src/Function/prototype";
import { hasProperty, prototypeOf } from "../src/Object/prototype";
import { ESNumber, Undefined, WithProperties } from "../src/types";
import { decodeGraph } from "./decode-cli-graph";

function run(source: string, context: TExecutionContext) {
  const [value, after] = evaluateCode(source, context);
  expect(value).toBe(Undefined);
  return after;
}

// Only ordinary interpreted functions and acyclic concrete links are passed
// to the storage primitive. Public argument and cycle validation is separate.
function setup() {
  const flag = ESBoolean();
  const base = run(`
    function child(x) { return x; }
    function parent() {}
    function Kind() {}
    Kind.prototype = parent;
    const alias = child, original = child.prototype;
    parent.answer = 42;
    parent.handle = function() { return this === child; };
    child.label = "child";
  `, setVariablesInScope(nodeInitialExecutionContext, { flag }));
  const child = base.value.scope.child as WithProperties;
  const parent = base.value.scope.parent as WithProperties;
  const yes = assumeInContext(base, flag, true), no = assumeInContext(base, flag, false);
  return { child, parent, flag, base, yes, no };
}

test("function prototype writes preserve earlier snapshots and survive subsequent own writes and deletion", () => {
  const { child, parent, base } = setup();
  const linked = writeFunctionPrototype(child, parent, base);
  const changed = run(`
    alias.extra = 3;
    const inherited = alias.handle() && child.label === "child" && !child.hasOwnProperty("handle");
    alias.answer = 7;
    const proof = inherited && child.answer === 7 && parent.answer === 42 &&
      child instanceof Kind && child instanceof Function && new child() instanceof child &&
      child.prototype === original && child(9) === 9;
  `, linked);
  expect(changed.value.scope.proof).toMatchObject({ value: true });
  const deleted = removeProperty(child, "answer", changed);
  expect(run("const visible = alias.answer;", deleted).value.scope.visible).toMatchObject({ value: 42 });
  expect(prototypeOf(child, deleted)).toBe(parent);
  expect(prototypeOf(child, base)).toBe(getFunctionPrototype());
  expect(hasProperty(child, "answer", base)).toMatchObject({ value: false });
  expect(getProperties(child, linked).extra).toBeUndefined();
  const graph = decodeGraph(JSON.parse(JSON.stringify(encodeGraph({ child, parent,
    before: base.value.heap, after: deleted.value.heap }))));
  expect(graph.after.get(graph.child).functionPrototype).toBe(graph.parent);
  expect(graph.before.get(graph.child).functionPrototype).toBeUndefined();
});

test("one-sided prototype joins keep the implicit Function prototype and guard inherited state", () => {
  const { child, parent, flag, base, yes, no } = setup();
  const linked = mergeContexts(flag, base, writeFunctionPrototype(child, parent, yes), no);
  const after = run(`
    child.extra = 2;
    if (flag) parent.answer = 43;
    const member = child.answer;
    const present = "answer" in child;
    const proof = flag ? member === 43 && present && child instanceof Kind && alias.handle() :
      member === undefined && !present && !(child instanceof Kind) && child.call(null,3) === 3;
  `, linked);
  expect(after.value.scope.proof).toMatchObject({ value: true });
  expect(after.value.scope.present).toMatchObject({ type: "boolean", value: undefined });
  expect(hasProperty(child, "answer", after)).toMatchObject({ type: "boolean", value: undefined });
  const [done] = evaluateCode("const result = child.bind(null)(5);", linked);
  if (!isForkedCompletion(done)) throw Error("Expected custom bind boundary beside the default branch");
  expect(done.consequent[0]).toMatchObject({ type: "ExecutionBoundary", kind: "unsupported" });
  expect(done.alternate[1].value.scope.result).toMatchObject({ value: 5 });
});

test("opposing links in mutually exclusive branches never form a concrete cycle", () => {
  const { child, parent, flag, base, yes, no } = setup();
  const linked = mergeContexts(flag, base, writeFunctionPrototype(child, parent, yes),
    writeFunctionPrototype(parent, child, no));
  const after = run(`
    const absent = child.missing === undefined && !("missing" in parent);
    const proof = child instanceof Function && parent instanceof Function && absent &&
      (flag ? child.answer === 42 && parent.label === undefined :
        child.answer === undefined && parent.label === "child");
  `, linked);
  expect(after.value.scope.proof).toMatchObject({ value: true });
  expect(hasProperty(parent, "missing", linked)).toMatchObject({ value: false });
});

test("inherited descriptors reject writes only where the parent is present", () => {
  const { child, parent, flag, base, yes, no } = setup();
  const restricted = defineDataProperty(parent, "fixed", ESNumber(4), {
    writable: ESBoolean(false), configurable: ESBoolean(true), enumerable: ESBoolean(true)
  }, writeFunctionPrototype(child, parent, yes));
  const after = run(`
    "use strict";
    let rejected = false;
    try { child.fixed = 5; } catch (e) { rejected = e instanceof TypeError; }
    const proof = flag ? rejected && child.fixed === 4 && !child.hasOwnProperty("fixed") :
      !rejected && child.fixed === 5 && child.hasOwnProperty("fixed");
  `, mergeContexts(flag, base, restricted, no));
  expect(after.value.scope.proof).toMatchObject({ value: true });
});

test("replacing an existing parent preserves previous links only on the skipped path", () => {
  const { child, parent, flag, base } = setup();
  const first = writeFunctionPrototype(child, parent, base);
  const kind = base.value.scope.Kind as WithProperties;
  const alternate = writeFunctionPrototype(child, kind, assumeInContext(first, flag, false));
  const after = run(`
    parent[0] = 11;
    Kind[0] = 22;
    const copy = Array.prototype.slice.call(child);
    const proof = flag ? copy[0] === 11 && child.answer === 42 :
      copy[0] === 22 && child.answer === undefined;
    const open = copy[0] === 11;
  `, mergeContexts(flag, first, assumeInContext(first, flag, true), alternate));
  expect(after.value.scope.proof).toMatchObject({ value: true });
  expect(after.value.scope.open).toMatchObject({ value: undefined });
  expect(prototypeOf(child, first)).toBe(parent);
});

test("long acyclic function chains stop with a budget instead of exhausting the host stack", () => {
  const names = Array.from({ length: 300 }, (_, i) => "f" + i);
  let current = run(names.map(name => "function " + name + "() {}").join("\n"), nodeInitialExecutionContext);
  const functions = names.map(name => current.value.scope[name] as WithProperties);
  for (let i = 0; i < functions.length - 1; ++i) {
    current = writeFunctionPrototype(functions[i], functions[i + 1], current);
  }
  for (const code of ["f0.missing;", "f0 instanceof Function;", "'missing' in f0;"]) {
    expect(evaluateCode(code, current)[0]).toMatchObject({ type: "ExecutionBoundary", kind: "budget" });
  }
});
