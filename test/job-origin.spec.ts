import { evaluateCode, isExecutionBoundary, isForkedCompletion, nodeInitialExecutionContext } from "../src";
import { ESBoolean } from "../src/boolean/ESBoolean";
import { encodeGraph } from "../src/cli/graph";
import { createHostFunction, effectPaths } from "../src/effects";
import { mergeContexts } from "../src/execution-context/branches";
import { ExecutionContext, setVariablesInScope, TExecutionContext } from "../src/execution-context/ExecutionContext";
import { getArrayElements, getProperties } from "../src/execution-context/Heap";
import { createJobQueue } from "../src/jobs";
import { TESObject } from "../src/Object";
import { resolveBoolean } from "../src/symbolic";
import { Any, isThrownValue, Undefined } from "../src/types";

function setup(inputs: Record<string, Any> = {}) {
  const queue = createJobQueue();
  const defer = createHostFunction("defer", (call, context) =>
    queue.enqueue(call.args[0], call.args.slice(1), context));
  const log = createHostFunction("log", (_call, context) => [Undefined, context]);
  const context = setVariablesInScope(ExecutionContext({
    ...nodeInitialExecutionContext.value, sourceFile: "/scheduler.cjs"
  }), { defer, log, ...inputs });
  return { queue, context };
}

function execute(source: string, context: TExecutionContext) {
  const [done, after] = evaluateCode(source, context);
  expect(done).toBe(Undefined);
  return after;
}

function pending(state: TESObject, context: TExecutionContext) {
  return getArrayElements(getProperties(state, context).pending as any, context) as TESObject[];
}

function calls(context: TExecutionContext) {
  return effectPaths(context.value.effects, context.value.knowledge)[0].events
    .filter(event => event.kind === "call").map(event => event.call);
}

test("FIFO delivery retains a separate frozen origin per enqueue and the actual callback source", () => {
  const { queue, context } = setup();
  const declared = execute("function callback() { log('later'); }",
    ExecutionContext({ ...context.value, sourceFile: "/callback.cjs" }));
  const before = execute(`
    function schedule() { defer(callback); defer(callback); }
    schedule(); log('returned');
  `, ExecutionContext({ ...declared.value, sourceFile: "/scheduler.cjs" }));
  const registration = calls(before);
  expect(registration.map(call => call.operation)).toEqual(["defer", "defer", "log"]);
  const jobs = pending(queue.state, before);
  expect(jobs).toHaveLength(2);
  const origins = jobs.map(job => job.hostSlots && job.hostSlots.scheduledBy);
  expect(origins[0]).toBeDefined();
  expect(origins[0]).not.toBe(origins[1]);
  for (const origin of origins) {
    expect(Object.isFrozen(origin)).toBe(true);
    expect(Object.keys(origin!).sort()).toEqual(["activation", "sourceFile"]);
  }
  const [done, after] = queue.drain(before, 2);
  expect(done).toBe(Undefined);
  const observed = calls(execute("log('after');", after));
  for (const index of [0, 1]) {
    const call = observed[index + 3];
    expect(call.operation).toBe("log");
    expect(call.origin.scheduledBy).toBe(origins[index]);
    expect(call.origin.scheduledBy!.activation).toBe(registration[index].origin.activation);
    expect(call.origin.scheduledBy!.sourceFile).toBe("/scheduler.cjs");
    expect(call.origin.sourceFile).toBe("/callback.cjs");
    expect(call.origin.activation!.target).toBe(before.value.scope.callback);
    expect(call.origin.activation!.parent).toBeUndefined();
    expect(effectPaths(after.value.effects)[0].events.filter(e => e.call === call)
      .map(e => e.kind)).toEqual(["call", "return"]);
  }
  expect(observed[3].origin.activation).not.toBe(observed[4].origin.activation);
  expect(observed[5].origin).not.toHaveProperty("scheduledBy");
  expect(after.value).not.toHaveProperty("scheduledBy");
  expect(pending(queue.state, before)[0]).toBe(jobs[0]);
  expect(pending(queue.state, after)).toHaveLength(0);
});

test("nested enqueue links the scheduling callback to its earlier cause without reviving a caller", () => {
  const { queue, context } = setup();
  const before = execute(`
    function second() { log('second'); }
    function first() { defer(second); log('first'); }
    function outer() { defer(first); }
    outer();
  `, context);
  const [done, after] = queue.drain(before, 2);
  expect(done).toBe(Undefined);
  const [outer, nested, first, second] = calls(after);
  expect(first.origin.scheduledBy).toBeDefined();
  expect(first.origin.scheduledBy).toBe(nested.origin.scheduledBy);
  expect(first.origin.scheduledBy!.activation).toBe(outer.origin.activation);
  expect(second.origin.scheduledBy!.parent).toBe(first.origin.scheduledBy);
  expect(second.origin.scheduledBy!.activation).toBe(first.origin.activation);
  expect(second.origin.activation!.parent).toBeUndefined();
  expect(second.origin.activation!.target).toBe(before.value.scope.second);
});

test("the outer queue's origin is restored after a different queue drains an independently scheduled job", () => {
  const other = createJobQueue();
  const queueOther = createHostFunction("other", (call, ctx) => other.enqueue(call.args[0], [], ctx));
  const drainOther = createHostFunction("drainOther", (_call, ctx) => other.drain(ctx, 1));
  const { queue, context } = setup({ queueOther, drainOther });
  const before = execute(`
    function register() { queueOther(function child() { log('inner'); }); }
    function schedule() { defer(function outer() { log('before'); drainOther(); log('after'); }); }
    register(); schedule();
  `, context);
  const [done, after] = queue.drain(before, 1);
  expect(done).toBe(Undefined);
  const [otherCall, defer, start, drain, inner, end] = calls(after);
  expect(inner.origin.scheduledBy).toBeDefined();
  expect(inner.origin.scheduledBy!.activation).toBe(otherCall.origin.activation);
  expect(inner.origin.scheduledBy!.parent).toBeUndefined();
  expect(start.origin.scheduledBy!.activation).toBe(defer.origin.activation);
  expect(drain.origin.scheduledBy).toBe(start.origin.scheduledBy);
  expect(end.origin.scheduledBy).toBe(start.origin.scheduledBy);
  expect(inner.origin.activation!.parent).toBe(start.origin.activation);
  expect(after.value.scheduledBy).toBeUndefined();
});

test("identical callbacks from different symbolic schedules retain their own causes after a join", () => {
  const flag = ESBoolean();
  const { queue, context } = setup({ flag });
  const before = execute(`
    function shared() { log('shared'); }
    function yes() { defer(shared); }
    function no() { defer(shared); }
    if (flag) yes(); else no();
  `, context);
  const [done, after] = queue.drain(before, 2);
  expect(done).toBe(Undefined);
  expect(resolveBoolean(flag, after.value.knowledge)).toBeUndefined();
  const routes = effectPaths(after.value.effects);
  expect(routes).toHaveLength(2);
  for (const route of routes) {
    const selected = resolveBoolean(flag, route.knowledge);
    expect(selected).toBeDefined();
    const [schedule, callback] = route.events.filter(event => event.kind === "call").map(e => e.call);
    expect(callback.origin.scheduledBy).toBeDefined();
    expect(callback.origin.scheduledBy!.activation).toBe(schedule.origin.activation);
    expect(schedule.origin.activation!.target).toBe(after.value.scope[selected ? "yes" : "no"]);
  }
  expect(after.value).not.toHaveProperty("scheduledBy");
});

test("guest throw clears the origin while an analysis stop keeps its active job and graph alias", () => {
  const { queue, context } = setup({ flag: ESBoolean() });
  const before = execute(`
    function schedule() { defer(function child() { log('start'); if (flag) throw 2; debugger; }); }
    schedule(); defer(log);
  `, context);
  const jobs = pending(queue.state, before);
  const [result] = queue.drain(before, 2);
  if (!isForkedCompletion(result)) throw new Error("Expected throw and stop");
  const [thrown, failed] = result.consequent, [stop, active] = result.alternate;
  expect(isThrownValue(thrown)).toBe(true);
  expect(isExecutionBoundary(stop)).toBe(true);
  expect(failed.value).not.toHaveProperty("scheduledBy");
  expect(getProperties(queue.state, failed).active).toBe(Undefined);
  expect(active.value.scheduledBy).toBeDefined();
  expect(active.value.scheduledBy).toBe(jobs[0].hostSlots!.scheduledBy);
  expect(getProperties(queue.state, active).active).toBe(jobs[0]);
  for (const ctx of [failed, active]) {
    expect(pending(queue.state, ctx)[0]).toBe(jobs[1]);
    expect(calls(ctx)[2].origin.scheduledBy).toBe(active.value.scheduledBy);
  }
  const graph = encodeGraph({ active, origin: active.value.scheduledBy, call: calls(active)[2].origin,
    slots: jobs[0].hostSlots });
  for (const key of ["active", "slots", "call"]) {
    const node = graph.nodes.find(n => n.id === (graph.roots[key] as {ref:string}).ref)!;
    expect(node.entries).toContainEqual(["scheduledBy", graph.roots.origin]);
  }
});

test("an undelivered head has no active cause and unknown source is not borrowed from the drain", () => {
  const { queue, context } = setup();
  const [, pendingJob] = queue.enqueue(context.value.scope.log, [],
    ExecutionContext({ ...context.value, sourceFile: undefined }));
  const before = ExecutionContext({ ...pendingJob.value, sourceFile: "/drain.cjs" });
  const [stop, checkpoint] = queue.drain(before, 0);
  expect(stop).toMatchObject({type:"ExecutionBoundary", kind:"budget"});
  expect(checkpoint.value).not.toHaveProperty("scheduledBy");
  expect(calls(checkpoint)).toHaveLength(0);
  const [done, after] = queue.drain(before, 1);
  expect(done).toBe(Undefined);
  expect(calls(after)[0].origin.scheduledBy).toEqual({});
  expect(calls(after)[0].origin.sourceFile).toBe("/drain.cjs");
});

test("a join cannot silently choose one of two active job origins", () => {
  const { context } = setup();
  const withOrigin = () => ExecutionContext({ ...context.value, scheduledBy: Object.freeze({}) });
  expect(() => mergeContexts(ESBoolean(), context, withOrigin(), withOrigin())).toThrow(/job origin/i);
});
