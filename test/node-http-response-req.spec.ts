import { evaluateCode, isForkedCompletion, nodeInitialExecutionContext } from "../src";
import { ESBoolean } from "../src/boolean/ESBoolean";
import { setVariablesInScope, TExecutionContext } from "../src/execution-context/ExecutionContext";
import { getProperties } from "../src/execution-context/Heap";
import { createHTTPModel } from "../src/node/http";
import { ESString } from "../src/string/String";
import { Any, Undefined } from "../src/types";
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
