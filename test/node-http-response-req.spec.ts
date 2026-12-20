import { evaluateCode, isForkedCompletion, nodeInitialExecutionContext } from "../src";
import { ESBoolean } from "../src/boolean/ESBoolean";
import { ExecutionContext, setVariablesInScope, TExecutionContext } from "../src/execution-context/ExecutionContext";
import { defineDataProperty, getProperties } from "../src/execution-context/Heap";
import { createHTTPModel } from "../src/node/http";
import { ESString } from "../src/string/String";
import { getObjectPrototype } from "../src/Object/prototype";
import { Any, Undefined, WithProperties } from "../src/types";
import { assertPinnedNode, nodeModuleObservation, withModuleFixture } from "./commonjs/oracle";

beforeAll(assertPinnedNode);

function native(body: string) {
  const source = `
    const http = require("node:http");
    const req = new http.IncomingMessage(null);
    req.method = "GET";
    req.url = "/first";
    const res = new http.ServerResponse(req);
    ${body}
    module.exports = proof;
  `;
  withModuleFixture(source, file => {
    expect(nodeModuleObservation(file)).toEqual({ kind: "return", value: { type: "boolean", value: true } });
  });
}

function listen(body: string, inputs: Record<string, Any> = {}) {
  const model = createHTTPModel();
  const [done, context] = evaluateCode(`
    const server = http.createServer(function(req, res) { ${body} });
    server.listen(0);
  `, setVariablesInScope(nodeInitialExecutionContext, { http: model.module, ...inputs }));
  expect(done === Undefined).toBe(true);
  const server = context.value.scope.server;
  const [, ready] = model.completeListen(server, context);
  const send = (current: TExecutionContext, url = "/first", method = "GET") =>
    model.deliverRequest(server, { method: ESString(method), url: ESString(url) }, current);
  return { model, ready, send };
}

test("pinned detached ServerResponse starts with an own request link, without a reverse link", () => {
  native(`
    const d = Object.getOwnPropertyDescriptor(res, "req");
    const attached = d.value === req && d.enumerable && d.writable && d.configurable &&
      !("res" in req) && !("req" in http.ServerResponse.prototype);
    const proof = attached && delete res.req && !("req" in res);
  `);
});

test("the response starts with this arrival's request and exposes later changes through the same object", () => {
  const body = `
    const same = "req" in res && res.req === req && res.req.method === "GET";
    res.req.marker = req.url;
    res.req = req;
    const proof = same && req.marker === req.url && res.req.marker === req.marker;
  `;
  native(body);
  const { ready, send } = listen(body + "res.checked = proof;");
  const first = send(ready);
  expect(first.result[0] === Undefined).toBe(true);
  const second = send(first.result[1], "/second");
  expect(second.result[0] === Undefined).toBe(true);
  expect(first.request === second.request).toBe(false);
  expect(first.response === second.response).toBe(false);
  for (const event of [first, second]) {
    const fields = getProperties(event.response, second.result[1]);
    expect(fields.req === event.request).toBe(true);
    expect(fields.checked).toMatchObject({ value: true });
    expect(getProperties(event.request, second.result[1]).marker)
      .toMatchObject({ value: event === first ? "/first" : "/second" });
  }
});

for (const method of ["GET", "HEAD"]) {
  test(method + " body suppression remains tied to the original request after replacement", () => {
    const { model, ready, send } = listen(`
      res.req = { method: req.method === "GET" ? "HEAD" : "GET" };
      res.end("hello");
    `);
    const { result, response } = send(ready, "/", method);
    expect(result[0] === Undefined).toBe(true);
    expect(model.inspectResponse(response, result[1]).body).toMatchObject({ value: method === "HEAD" ? "" : "hello" });
  });
}

test("finish observes the latest link without changing the context at end", () => {
  const body = `
    res.once("finish", function() { this.checked = this.req === null && req.url === "/first"; });
    res.end("done");
  `;
  const { model, ready, send } = listen(body);
  const { result, response, request } = send(ready);
  expect(result[0] === Undefined).toBe(true);
  const [done, updated] = evaluateCode("response.req = null;", setVariablesInScope(result[1], { response }));
  expect(done === Undefined).toBe(true);
  const [finished, after] = model.completeResponse(response, updated);
  expect(finished === response).toBe(true);
  expect(getProperties(response, after).checked).toMatchObject({ value: true });
  expect(getProperties(response, updated).checked).toBeUndefined();
  expect(getProperties(response, result[1]).req === request).toBe(true);
});

test("conditional replacement preserves branch-local request mutations and link identity", () => {
  const body = `
    const other = { marker: "old" };
    if (flag) res.req = other;
    res.req.marker = "new";
    const proof = flag ? res.req === other && other.marker === "new" && req.marker === undefined :
      res.req === req && req.marker === "new" && other.marker === "old";
  `;
  for (const flag of [true, false]) native("const flag = " + flag + ";" + body);
  const { ready, send } = listen(body + "res.checked = proof;", { flag: ESBoolean() });
  const { response, result } = send(ready);
  expect(result[0] === Undefined).toBe(true);
  expect(getProperties(response, result[1]).checked).toMatchObject({ value: true });
});

for (const action of ["res.req.socket", "res.req.on('data', function() {})", "res.socket", "res.req.socket = 0",
  "Object.getOwnPropertyDescriptor(res, 'req')", "delete res.req",
  "Object.defineProperty(res, 'req', { value: 1 })"]) {
  test("keeps a successful end beside unsupported " + action, () => {
    const { model, ready, send } = listen(`
      if (flag) { res.req.marker = 1; ${action}; } else { res.end(res.req.url); }
    `, { flag: ESBoolean() });
    const { response, request, result } = send(ready);
    if (!isForkedCompletion(result[0])) throw Error("expected two listener outcomes");
    const { consequent, alternate } = result[0];
    expect(consequent[0]).toMatchObject({ kind: "unsupported" });
    expect(alternate[0] === Undefined).toBe(true);
    expect(getProperties(request, consequent[1]).marker).toMatchObject({ value: 1 });
    expect(getProperties(request, alternate[1]).marker).toBeUndefined();
    expect(model.inspectResponse(response, alternate[1]).body).toMatchObject({ value: "/first" });
  });
}

for (const writable of [true, false, undefined]) {
  test("response initialization checks inherited Object.prototype.req writable=" + writable, () => {
    if (writable !== undefined) {
      const source = `
        const http = require("node:http");
        const req = new http.IncomingMessage(null);
        Object.defineProperty(Object.prototype, "req", { value: "old", writable: ${writable}, configurable: true });
        try {
          module.exports = new http.ServerResponse(req).req === req && ${writable};
        } catch (e) {
          module.exports = e instanceof TypeError && !${writable};
        } finally { delete Object.prototype.req; }
      `;
      withModuleFixture(source, file => {
        expect(nodeModuleObservation(file)).toEqual({ kind: "return", value: { type: "boolean", value: true } });
      });
    }
    const { ready, send } = listen("res.checked = res.req === req;");
    const initial = defineDataProperty(getObjectPrototype(), "req", ESString("old"), {
      writable: ESBoolean(writable), configurable: ESBoolean(true), enumerable: ESBoolean(false)
    }, ready);
    const { response, result } = send(initial);
    if (writable) {
      expect(result[0] === Undefined).toBe(true);
      expect(getProperties(response, result[1]).checked).toMatchObject({ value: true });
    } else {
      expect(result[0]).toMatchObject({ kind: "unsupported", message: expect.stringMatching(/ServerResponse.req/) });
      expect(result[1] === initial).toBe(true);
      expect(getProperties(response, result[1]).checked).toBeUndefined();
    }
    expect(send(ready).result[0] === Undefined).toBe(true);
  });
}

for (const change of ["raw getter", "heap"]) {
  test("response initialization guards a modified native prefix: " + change, () => {
    const { ready, model, send } = listen("res.checked = true;");
    const prototype = (model.module.properties.ServerResponse as WithProperties).properties.prototype as WithProperties;
    let reads = 0;
    if (change === "raw getter") Object.defineProperty(prototype.properties, "req", { get() { reads++; } });
    const initial = change === "heap" ? defineDataProperty(prototype, "req", ESString("old"), {
      writable: ESBoolean(false), configurable: ESBoolean(true), enumerable: ESBoolean(false)
    }, ready) : ready;
    const { result } = send(initial);
    expect(reads).toBe(0);
    expect(result[0]).toMatchObject({ kind: "unsupported", message: expect.stringMatching(/ServerResponse.req/) });
    expect(result[1] === initial).toBe(true);
  });
}

test("a supplied host getter on the inherited writable flag is never executed", () => {
  const { ready, send } = listen("res.checked = true;");
  let reads = 0;
  const initial = defineDataProperty(getObjectPrototype(), "req", ESString("old"), {
    get writable() { reads++; return ESBoolean(true); },
    configurable: ESBoolean(true), enumerable: ESBoolean(false)
  }, ready);
  const { result } = send(initial);
  expect(reads).toBe(0);
  expect(result[0]).toMatchObject({ kind: "unsupported" });
  expect(result[1] === initial).toBe(true);
});

for (const problem of ["unbranded map", "missing descriptor", "unbacked presence", "host getter",
  "invalid presence", "getter choice", "stack-accessor", "filtered-stack-accessor",
  "arguments-accessor", "prototype-accessor", "undefined slot", "invalid flags"]) {
  test("rejects malformed inherited req storage before dispatch: " + problem, () => {
    const { ready, send } = listen("res.checked = true;");
    const parent = getObjectPrototype();
    const heap = new Map(ready.value.heap!);
    const properties = { ...parent.properties };
    const attributes = new Map<string, any>();
    const presence = {};
    let reads = 0;
    if (problem === "missing descriptor") {
      properties.req = ESString("old");
      attributes.set("req", undefined);
    }
    if (problem === "unbacked presence") Object.assign(presence, { req: ESBoolean(true) });
    if (problem === "invalid presence") Object.assign(presence, { req: ESString("yes") });
    if (problem === "host getter") Object.defineProperty(presence, "req", {
      enumerable: true, get() { reads++; return ESBoolean(true); }
    });
    if (problem === "getter choice") properties.req = {
      type: "choice", expression: { kind: "select", condition: ESBoolean(), consequent: ESString("old"),
        alternate: { type: "function-getter" } }
    } as any;
    if (problem.endsWith("-accessor")) properties.req = { type: problem } as any;
    if (problem === "undefined slot") Object.assign(properties, { req: undefined });
    if (problem === "invalid flags") {
      properties.req = ESString("old");
      attributes.set("req", { writable: ESBoolean(true) });
    }
    heap.set(parent, { properties, presence,
      attributes: problem === "unbranded map" ? Object.create(Map.prototype) : attributes });
    const initial = ExecutionContext({ ...ready.value, heap });
    const { result } = send(initial);
    expect(reads).toBe(0);
    expect(result[0]).toMatchObject({ kind: "unsupported" });
    expect(result[1] === initial).toBe(true);
  });
}
