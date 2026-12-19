import { ESTree } from "cherow";
import { Any } from "../types";
import { InterpretedActivation, TExecutionContext } from "./ExecutionContext";

type Position = { file: string; line: number; column: number };
export type SourceSite = Position & { wrapper: boolean };
export type CapturedSite = SourceSite | { opaque: true };
type Prefix = { nestedLoader?: true; sites: SourceSite[]; tail: "commonjs" | "unknown" | "limit" };

// AST identity, rather than the current filename alone, excludes eval and
// Function bodies compiled while a module is executing.
const positions = new WeakMap<ESTree.CallExpression, Position>();
// Only the initial invocation of a required wrapper has this ancestry.
// A later call to the same function object has no such guarantee.
const pendingLoad = new WeakSet<Any>();
const loaderActivations = new WeakSet<InterpretedActivation>();
const wrappers = new WeakSet<Any>();
export function registerModuleSites(wrapper: ESTree.FunctionExpression, target: Any, file: string,
  body: string, bom: boolean, nested = false) {
  if (nested) pendingLoad.add(target);
  wrappers.add(target);
  const lines = body.split(/\r\n|[\n\r\u2028\u2029]/);
  function register(call: ESTree.CallExpression) {
    const callee = call.callee;
    const location = callee.loc;
    // V8 treats (f)() differently from f(). Require an ungrouped
    // callee and a matching source token, including its original spelling.
    if (!call.loc || !location || call.loc.start.line !== location.start.line ||
        call.loc.start.column !== location.start.column) return;
    const name = callee.type === "Identifier" ? callee :
      callee.type === "MemberExpression" && !callee.computed && callee.property.type === "Identifier"
        ? callee.property : undefined;
    const point = name && name.loc ? name.loc.start :
      callee.type === "CallExpression" ? location.end : undefined;
    if (!point) return;
    // The synthetic wrapper contributes a single line. V8 reports one-based
    // UTF-16 columns. Only accept immediately chained calls at a known '('.
    const line = point.line - 1;
    const text = lines[line - 1];
    if (!text || point.column < 0 || point.column >= text.length) return;
    if (name ? text.slice(point.column, location.end.column) !== name.name : text[point.column] !== "(") return;
    positions.set(call, { file, line, column: point.column + 1 + (bom && line === 1 ? 1 : 0) });
  }
  const work: object[] = [wrapper];
  while (work.length) {
    const node = work.pop()!;
    if ((node as ESTree.Node).type === "CallExpression") register(node as ESTree.CallExpression);
    for (const child of Object.values(node)) {
      if (child && typeof child === "object") work.push(child);
    }
  }
}

// A fresh dispatch context is shared only with the selected implementation.
// Forward a position only across that exact call edge, never via thisValue,
// scheduler ancestry, a reused function identity or a guessed native frame.
const pending = new WeakMap<TExecutionContext, { target: Any; position: Position }>();
const incoming = new WeakMap<InterpretedActivation, Position>();
const live = new WeakMap<TExecutionContext, Position>();

export function startSourceCall(context: TExecutionContext, target: Any, call?: ESTree.CallExpression) {
  const position = call && positions.get(call);
  if (position && !context.value.interceptCall && context.value.activation &&
      position.file === context.value.activation.sourceFile) pending.set(context, { target, position });
}

function takePosition(context: TExecutionContext, target: Any) {
  const edge = pending.get(context);
  if (!edge || edge.target !== target) return;
  pending.delete(context);
  return edge.position;
}

export function enterSourceFunction(context: TExecutionContext, activation: InterpretedActivation) {
  if (pendingLoad.delete(activation.target)) loaderActivations.add(activation);
  const position = takePosition(context, activation.target);
  if (position) incoming.set(activation, position);
}

export function withHostSite<T>(context: TExecutionContext, target: Any, started: TExecutionContext, run: () => T): T {
  const position = takePosition(context, target);
  if (!position) return run();
  live.set(started, position);
  try { return run(); } finally { live.delete(started); }
}

// This is a bounded prefix of actual synchronous source calls. Reaching a
// module wrapper leaves a loader tail of unknown length and content.
export function synchronousSites(context: TExecutionContext, limit: number): Prefix {
  if (!Number.isSafeInteger(limit) || limit < 0 || limit > 32) throw new RangeError("Invalid source site limit");
  const sites: SourceSite[] = [];
  let position = live.get(context);
  let activation = context.value.activation;
  while (sites.length < limit) {
    if (!position || !activation) return { sites, tail: "unknown" };
    const wrapper = wrappers.has(activation.target);
    sites.push({ ...position, wrapper });
    if (wrapper) return loaderActivations.has(activation)
      ? { sites, tail: "commonjs", nestedLoader: true } : { sites, tail: "commonjs" };
    position = incoming.get(activation);
    activation = activation.parent;
  }
  return { sites, tail: "limit" };
}
