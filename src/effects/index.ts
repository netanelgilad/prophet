import { withHostSite } from "../execution-context/source-sites";
import { ESString } from "../string/String";
import { Any } from "../types";
import { ESBuiltinFunction } from "../Function/Function";
import { isReturnValue, isThrownValue } from "../types";
import { TExecutionContext } from "../execution-context/ExecutionContext";
import { BranchResult } from "../execution-context/branches";
import { mapCompletions } from "../evaluate";
import { HostCall as Call, HostEffect as Effect, EffectTrace as Trace, EffectPath as Path } from "./model";
import { appendEffect } from "./trace";
import { withAnalysisFailureContext } from "../execution-context/analysis-failure";

export { effectContext, effectPaths } from "./trace";
export type HostCall = Call;
export type HostEffect = Effect;
export type EffectTrace = Trace;
export type EffectPath = Path;

export type HostModel = (call: HostCall, context: TExecutionContext) => BranchResult;

// A model is an explicit synchronous VM transition. It must use persistent VM
// state and interpreted completions, never perform the real external operation.
// A host exception remains an analysis failure, not a program-visible throw.
export function createHostFunction(operation: string, model?: HostModel) {
  const fn = ESBuiltinFunction(function*(receiver, args, context) {
    if (!model) throw new Error(`Unmodeled host operation '${operation}'`);
    return traceOperation(operation, fn, receiver, args, context, model);
  });
  return fn;
}

// Host-backed properties can be observed without fabricating a guest function
// or changing the receiver's ordinary lookup and presence rules.
const observed = new WeakMap<object, string>();
type HostDelete = (key: string, context: TExecutionContext) => BranchResult;
type HostWrite = (key: string, value: Any, context: TExecutionContext) => BranchResult;
const mutations = new WeakMap<object, { remove: HostDelete; write: HostWrite }>();
export function observeHostProperties(target: Any, namespace: string, handlers?: { remove: HostDelete; write: HostWrite }) {
  if (handlers) mutations.set(target, handlers);
  observed.set(target, namespace);
}

// Dispatch by live host identity, including aliases. An unsupported removal
// retains its attempt without a fabricated Boolean result.
export function deleteHostProperty(target: Any, key: string, context: TExecutionContext): BranchResult | undefined {
  const handlers = mutations.get(target);
  if (!handlers) return undefined;
  return traceOperation(observed.get(target) + ".delete", target, target, [ESString(key)], context,
    (_call, started) => handlers.remove(key, started));
}

export function writeHostProperty(target: Any, key: string, value: Any, context: TExecutionContext): BranchResult | undefined {
  const handlers = mutations.get(target);
  if (!handlers) return undefined;
  return traceOperation(observed.get(target) + ".set", target, target, [ESString(key), value], context,
    (_call, started) => handlers.write(key, value, started));
}

export function withPropertyObservation(target: Any, kind: "get" | "has", key: string,
  context: TExecutionContext, lookup: (current: TExecutionContext) => BranchResult): BranchResult {
  const namespace = observed.get(target);
  if (namespace === undefined) return lookup(context);
  return traceOperation(namespace + "." + kind, target, target, [ESString(key)], context,
    (_call, started) => lookup(started));
}

// Enumeration can branch before its consumers run. Record the actual
// selected key list at each return, keeping a single shared attempt.
export function withKeyObservation(target: Any, context: TExecutionContext,
  enumerate: (started: TExecutionContext, finish: (keys: Any, after: TExecutionContext) => TExecutionContext) => BranchResult
): BranchResult {
  const namespace = observed.get(target);
  if (namespace === undefined) return enumerate(context, (_keys, after) => after);
  const { started, snapshot } = startOperation(namespace + ".keys", target, target, [], context);
  return withAnalysisFailureContext(started, () => enumerate(started, (keys, after) =>
    appendEffect({ ...snapshot(after), kind: "return", value: keys }, after)));
}

function startOperation(operation: string, target: Any, receiver: Any, args: Any[], context: TExecutionContext) {
  const call: HostCall = Object.freeze({ id: {}, operation, target, receiver,
    args: Object.freeze(args.slice()),
    origin: Object.freeze({ sourceFile: context.value.sourceFile, activation: context.value.activation,
      ...(context.value.scheduledBy && { scheduledBy: context.value.scheduledBy }) }) });
  const snapshot = (current: TExecutionContext) => ({ call,
    heap: current.value.heap, knowledge: current.value.knowledge || [] });
  const started = appendEffect({ ...snapshot(context), kind: "call" }, context);
  return {call, snapshot, started};
}

function traceOperation(operation: string, target: Any, receiver: Any, args: Any[],
  context: TExecutionContext, model: HostModel): BranchResult {
  const {call, snapshot, started} = startOperation(operation, target, receiver, args, context);
  return withAnalysisFailureContext(started, () => mapCompletions(
    withHostSite(context, target, started, () => model(call, started)), (completion, after) => {
    if (isReturnValue(completion)) throw new Error("Host models must return a value, not a ReturnValue completion");
    return [completion, appendEffect({ ...snapshot(after),
      kind: isThrownValue(completion) ? "throw" : "return",
      value: isThrownValue(completion) ? completion.value : completion
    }, after)];
  }));
}
