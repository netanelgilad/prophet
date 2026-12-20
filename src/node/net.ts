import { invoke, readMember } from "../ASTResolvers";
import { isESFunction } from "../Function/Function";
import { getFunctionPrototype } from "../Function/prototype";
import { ESObject, TESObject, isESObject } from "../Object";
import { withKeyOrder } from "../Object/enumeration";
import { getObjectPrototype, prototypeOf } from "../Object/prototype";
import { ESBoolean } from "../boolean/ESBoolean";
import { withValue } from "../conversion/toString";
import { createHostFunction, HostModel } from "../effects";
import { createError } from "../error/Error";
import { bindNormal, mapCompletions } from "../evaluate";
import { TExecutionContext } from "../execution-context/ExecutionContext";
import { captureExecutionBoundary, withAnalysisFailureContext, markUnsupportedBoundaryObject, UnsupportedAnalysisError } from "../execution-context/analysis-failure";
import { BranchResult, evaluateBranches } from "../execution-context/branches";
import { dataAttributes, getProperties, getPropertyKeys, ownPropertyPresence, writeProperty } from "../execution-context/Heap";
import { JobQueue } from "../jobs";
import { ExternalEvents } from "../external-events";
import { strictEquality } from "../symbolic";
import { ESString } from "../string/String";
import { Any, ESNull, ESNumber, TESBoolean, isESBoolean, isESNull, isESNumber, isESString, isUndefined, ThrownValue, Undefined } from "../types";
import { canonicalIPv4, classifyIP } from "./ip";
import { createEventEmitterModel } from "./events";
import { createEmptyWritableState, endEmptyWritable, completeEmptyWritableFinal, finishEmptyWritable } from "./writable-end";
import { createFreshReadableState, startEmptyReadable } from "./readable-start";

export type NetModelOptions = {
  nextTick: JobQueue;
  submit?: HostModel;
  externalEvents?: ExternalEvents;
  completion?: HostModel;
};
// Fresh at the reached submission, never at API entry or mere observation.
export const symbolicTCPSubmission: HostModel = (_call, context) => [ESBoolean(), context];
// Callback flags are conservative independent facts, not an assertion that
// every combination is physically reachable on the admitted POSIX transport.
export const symbolicTCPCompletion: HostModel = (_call, context) =>
  [ESObject({ success: ESBoolean(), readable: ESBoolean(), writable: ESBoolean() }), context];

function unsupported(detail: string): never {
  throw new UnsupportedAnalysisError(`Node net analysis is not yet supported: ${detail}`);
}
function operation(name: string, model: HostModel) {
  return markUnsupportedBoundaryObject(Object.assign(createHostFunction(name, (call, context) =>
    captureExecutionBoundary(context, () => model(call, context))), {
    nonConstructible: false, unmodeledConstruct: "Node net operation construction",
    unknownProperties: "Node net function metadata", modeledInheritedProperties: ["call"],
    unmodeledPropertyWrites: ["call"], unmodeledOwnPropertyInspection: "Node net function descriptors"
  }));
}
function change(object: TESObject, fields: { [name: string]: Any }, context: TExecutionContext) {
  for (const name of Object.keys(fields)) context = writeProperty(object, name, fields[name], context);
  return context;
}
function requirePristineDefaults(context: TExecutionContext) {
  // Conditional intrinsic changes are conservatively outside this host domain.
  if (context.value.heap && context.value.heap.has(getObjectPrototype())) {
    unsupported("altered or conditional Object.prototype defaults");
  }
}
function durationErrorText(value: number) {
  const text = String(value);
  if (!Number.isInteger(value) || Math.abs(value) <= 2 ** 32) return text;
  // Node24's ERR_OUT_OF_RANGE groups the number's entire string in threes,
  // including exponent notation. This is error compatibility, not formatting
  // of a mathematical decimal expansion; number strings have bounded length.
  let end = text.length, suffix = "";
  const start = text[0] === "-" ? 1 : 0;
  for (; end >= start + 4; end -= 3) suffix = "_" + text.slice(end - 3, end) + suffix;
  return text.slice(0, end) + suffix;
}

/** A POSIX IPv4 socket prefix with optional bounded completion exploration; no native transport. */
export function createNetModel(events: ReturnType<typeof createEventEmitterModel>, options: NetModelOptions): { module: TESObject } {
  if (!options || !options.nextTick || typeof options.nextTick.enqueue !== "function") {
    throw new Error("Net next-tick environment must supply a job queue");
  }
  if (options.submit !== undefined && typeof options.submit !== "function") throw new Error("Net submission environment must be a model function");
  if (options.externalEvents !== undefined && (!options.externalEvents || typeof options.externalEvents.register !== "function")) {
    throw new Error("Net completion environment must supply an external-event registry");
  }
  if (options.completion !== undefined && typeof options.completion !== "function") throw new Error("Net completion environment must be a model function");
  if (options.completion !== undefined && !options.externalEvents) throw new Error("Net completion model requires an external-event registry");
  const nextTick = options.nextTick, submitModel = options.submit || symbolicTCPSubmission;
  const externalEvents = options.externalEvents, completionModel = options.completion || symbolicTCPCompletion;
  const sockets = new WeakMap<object, TESObject>();
  const timers = new WeakMap<object, TESObject>();
  const writables = new WeakMap<object, TESObject>();
  const shutdowns = new WeakMap<object, TESObject>();
  const readables = new WeakMap<object, TESObject>();
  const reads = new WeakMap<object, TESObject>();
  const lifecycle = ["connectionAttempt", "connect", "ready", "error", "close", "connectionAttemptFailed", "prefinish", "finish"];
  const socketState = (socket: Any) => sockets.get(socket) || unsupported("receiver is not a socket from this environment");
  const submit = operation("net.socket.submit", (call, context) =>
    mapCompletions(submitModel(call, context), (result, after) => withValue(result, after, (selected, branch) => {
      if (!isESBoolean(selected)) throw new Error("Net submission model must return a Boolean value");
      return [selected, branch];
    })));
  const initiate = operation("net.socket.initiate", (call, context) => {
    const state = socketState(call.receiver);
    return withValue(getProperties(state, context).phase, context, (phase, branch) => {
      if (isESString(phase) && phase.value === "closing") return [Undefined, branch];
      if (!isESString(phase) || phase.value !== "queued") return unsupported("initiation requires queued state");
      const fields = getProperties(state, branch), args = [fields.address, fields.port, ESNumber(4)];
      const entering = writeProperty(state, "phase", ESString("initiating"), branch);
      return bindNormal(events.emit(call.receiver, "connectionAttempt", args, entering), (_ignored, emitted) =>
        bindNormal(invoke(submit, args, emitted, call.receiver), (outcome, after) => {
          if (!isESBoolean(outcome)) throw new Error("Net submission model must return a Boolean value");
          const retained = writeProperty(state, "submissionAccepted", outcome, after);
          return evaluateBranches(outcome, retained,
            accepted => {
              const pending = change(state, { phase: ESString("submitted"), completionPending: ESBoolean(true) }, accepted);
              return externalEvents ? externalEvents.register(ESObject({ eligible: completionEligible,
                deliver: complete, receiver: call.receiver }), pending) : [Undefined, pending];
            },
            rejected => {
              const stopped = writeProperty(state, "phase", ESString("submission-failed"), rejected);
              return captureExecutionBoundary(stopped, () => unsupported("immediate submission failure cleanup/error lifecycle"));
            });
        }));
    });
  });
  const cancelArm = (timer: TESObject, context: TExecutionContext): BranchResult =>
    withValue(getProperties(timer, context).arm, context, (arm, branch) => {
      if (isUndefined(arm)) return [Undefined, branch];
      if (!isESObject(arm)) throw new Error("Invalid internal net timeout arm");
      return [Undefined, writeProperty(arm, "active", ESBoolean(false), branch)];
    });
  const completionError = (): never => { throw new Error("Net completion model must return a closed Boolean record {success, readable, writable}"); };
  const completion = operation("net.socket.completion", (call, context) =>
    mapCompletions(completionModel(call, context), (result, after) => withValue(result, after, (record, branch) => {
      if (!isESObject(record) || dataAttributes(record, branch) || record.ownPropertyModel !== "enumerable-data" || record.unknownProperties ||
          record.unmodeledOwnPropertyInspection || record.unmodeledPrototype || record.propertyAccess || record.wellKnownSymbols ||
          (record.unmodeledPropertyReads && record.unmodeledPropertyReads.length) || Object.getOwnPropertySymbols(record.properties).length) return completionError();
      const prototype = prototypeOf(record, branch);
      if (prototype !== getObjectPrototype() && !isESNull(prototype)) return completionError();
      const properties = getProperties(record, branch);
      // Trusted model records still must honor their declared data-property
      // domain. Inspect descriptors without executing native getter values.
      for (const key of Reflect.ownKeys(properties)) {
        const descriptor = Object.getOwnPropertyDescriptor(properties, key)!;
        if (typeof key !== "string" || !descriptor.enumerable ||
            !Object.prototype.hasOwnProperty.call(descriptor, "value")) return completionError();
      }
      return withKeyOrder(getPropertyKeys(record, branch), branch, (orderedKeys, selected) => {
        const keys = Array.from(new Set([...orderedKeys, ...Object.keys(properties)]));
        const names = ["success", "readable", "writable"];
        const checkExtras = (index: number, current: TExecutionContext): BranchResult => {
          if (index === keys.length) return checkFields(0, current);
          return names.includes(keys[index]) ? checkExtras(index + 1, current) :
            evaluateBranches(ownPropertyPresence(record, keys[index], current), current,
              completionError, absent => checkExtras(index + 1, absent));
        };
        const checkFields = (index: number, current: TExecutionContext): BranchResult => {
          if (index === names.length) {
            const fields = getProperties(record, current);
            // Snapshot the three VM facts in a model-owned record. Boolean
            // identities remain shared with the returned environment record.
            return [ESObject({ success: fields.success, readable: fields.readable, writable: fields.writable }), current];
          }
          const name = names[index];
          return evaluateBranches(ownPropertyPresence(record, name, current), current, present => {
            const descriptor = Object.getOwnPropertyDescriptor(getProperties(record, present), name);
            if (!descriptor || !Object.prototype.hasOwnProperty.call(descriptor, "value") || !descriptor.enumerable ||
                !isESBoolean(descriptor.value)) return completionError();
            return checkFields(index + 1, present);
          }, completionError);
        };
        return checkExtras(0, selected);
      });
    })));
  const eligibleCompletion = (socket: Any, context: TExecutionContext): BranchResult => {
    const fields = getProperties(socketState(socket), context);
    const checks = [strictEquality(fields.phase, ESString("submitted"), context.value.knowledge),
      strictEquality(fields.submissionAccepted, ESBoolean(true), context.value.knowledge),
      strictEquality(fields.completionPending, ESBoolean(true), context.value.knowledge),
      strictEquality(getProperties(socket as TESObject, context).destroyed, ESBoolean(false), context.value.knowledge)];
    const check = (index: number, current: TExecutionContext): BranchResult => index === checks.length
      ? [ESBoolean(true), current] : evaluateBranches(checks[index], current,
        yes => check(index + 1, yes), no => [ESBoolean(false), no]);
    return check(0, context);
  };
  const completionEligible = operation("net.socket.completionEligible", (call, context) => eligibleCompletion(call.receiver, context));
  const refreshTimer = (socket: Any, context: TExecutionContext): BranchResult => {
    const timer = timers.get(socket)!;
    return withValue(getProperties(timer, context).arm, context, (arm, branch) => {
      if (isUndefined(arm)) return [Undefined, branch];
      if (!isESObject(arm)) throw new Error("Invalid internal net timeout arm");
      const fields = getProperties(arm, branch);
      return evaluateBranches(fields.active as TESBoolean, branch, active => {
        const canceled = writeProperty(arm, "active", ESBoolean(false), active);
        const refreshed = ESObject({ active: ESBoolean(true), delay: fields.delay, refed: ESBoolean(false) });
        return [Undefined, writeProperty(timer, "arm", refreshed, canceled)];
      }, inactive => [Undefined, inactive]);
    });
  };
  const complete = operation("net.socket.complete", (call, context) =>
    bindNormal(eligibleCompletion(call.receiver, context), (eligible, checked) => evaluateBranches(eligible as TESBoolean, checked, pending => {
      const socket = call.receiver as TESObject, state = socketState(socket);
      requirePristineDefaults(pending);
      if (prototypeOf(socket, context) !== getObjectPrototype() || socket.propertyAccess || socket.unmodeledPrototype || socket.wellKnownSymbols) {
        return unsupported("completion requires the original socket property domain");
      }
      const endpoint = getProperties(state, pending);
      return bindNormal(invoke(completion, [endpoint.address, endpoint.port, ESNumber(4)], pending, socket), (outcome, delivered) =>
        withValue(outcome, delivered, (record, selected) => {
          const fields = getProperties(record as TESObject, selected);
          const consumed = change(state, { completion: record, completionPending: ESBoolean(false) },
            writeProperty(socket, "connecting", ESBoolean(false), selected));
          return evaluateBranches(fields.success as TESBoolean, consumed, success => {
            const connected = writeProperty(state, "phase", ESString("connected"), success);
            return evaluateBranches(fields.readable as TESBoolean, connected, readable =>
              evaluateBranches(fields.writable as TESBoolean, readable, writable =>
                bindNormal(refreshTimer(socket, writable), (_refreshed, refreshed) =>
                  bindNormal(events.emit(socket, "connect", [], refreshed), (_connected, afterConnect) =>
                    bindNormal(events.emit(socket, "ready", [], afterConnect), (_ready, afterReady) =>
                      bindNormal(invoke(read, [ESNumber(0)], afterReady, socket), (_read, finished) => [Undefined, finished])))),
                () => unsupported("partial writable completion requires socket end")),
              () => unsupported("partial readable completion requires socket push(null)/read"));
          }, failed => {
            const stopped = writeProperty(state, "phase", ESString("connection-failed"), failed);
            return captureExecutionBoundary(stopped, () => unsupported("connection completion failure Error construction and lifecycle"));
          });
        }));
    }, () => unsupported("completion requires an admitted pending socket"))));
  // Callback branches may merge before the native read. Validate current
  // intrinsic values/presence per branch, preserving an untouched sibling.
  const readDefaults = (context: TExecutionContext, proceed: (context: TExecutionContext) => BranchResult): BranchResult => {
    const intrinsics = [getObjectPrototype(), getFunctionPrototype()];
    const inspect = (index: number, current: TExecutionContext): BranchResult => {
      if (index === intrinsics.length) return proceed(current);
      const intrinsic = intrinsics[index], actual = getProperties(intrinsic, current), original = intrinsic.properties as { [name: string]: Any };
      const names = Array.from(new Set([...Object.keys(actual), ...Object.keys(original)]));
      const check = (at: number, branch: TExecutionContext): BranchResult => {
        if (at === names.length) return inspect(index + 1, branch);
        const name = names[at], expected = Object.prototype.hasOwnProperty.call(original, name);
        return evaluateBranches(strictEquality(ownPropertyPresence(intrinsic, name, branch), ESBoolean(expected), branch.value.knowledge), branch,
          present => expected ? evaluateBranches(strictEquality(actual[name], original[name], present.value.knowledge), present,
            same => check(at + 1, same), () => unsupported("altered intrinsic prototype defaults at socket read")) : check(at + 1, present),
          () => unsupported("altered intrinsic prototype defaults at socket read"));
      };
      return check(0, current);
    };
    return inspect(0, context);
  };
  const readStart = operation("net.socket.readStart", (call, context) => {
    // Fresh readable live POSIX TCP + nonnull native callbacks entail return0.
    // This registers desired input; no bytes, EOF or eventual delivery is known.
    return [ESNumber(0), writeProperty(reads.get(call.receiver)!, "pending", ESBoolean(true), context)];
  });
  const read = operation("net.socket.read", (call, context) => {
    const socket = call.receiver as TESObject, state = socketState(socket);
    return readDefaults(context, pristine => {
      if (prototypeOf(socket, context) !== getObjectPrototype() || socket.propertyAccess || socket.unmodeledPrototype || socket.wellKnownSymbols) {
        return unsupported("read requires the original socket property domain");
      }
      const readable = readables.get(socket)!, transport = reads.get(socket)!;
      const fields = getProperties(state, pristine), publicFields = getProperties(socket, pristine);
      const stream = getProperties(readable, pristine), native = getProperties(transport, pristine);
      const checks: Array<[Any, Any]> = [[fields.phase, ESString("connected")], [fields.submissionAccepted, ESBoolean(true)],
        [fields.completionPending, ESBoolean(false)], [fields.closePending, ESBoolean(false)],
        [publicFields.connecting, ESBoolean(false)], [publicFields.destroyed, ESBoolean(false)],
        [stream.constructed, ESBoolean(true)], [stream.sync, ESBoolean(true)], [stream.length, ESNumber(0)],
        [stream.highWaterMark, ESNumber(65536)], [stream.flowing, ESNull],
        [native.handleReading, ESBoolean(false)], [native.pending, ESBoolean(false)]];
      for (const name of ["reading", "needReadable", "ended", "endEmitted", "paused", "emittedReadable", "readableListening", "resumeScheduled", "readingMore"]) {
        checks.push([stream[name], ESBoolean(false)]);
      }
      return withValue(fields.completion, pristine, (record, selected) => {
        if (!isESObject(record)) return unsupported("read requires fresh full-duplex completion facts");
        const completed = getProperties(record, selected);
        const selectedChecks = checks.concat(["success", "readable", "writable"].map(name => [completed[name], ESBoolean(true)] as [Any, Any]));
        const check = (index: number, current: TExecutionContext): BranchResult => {
          if (index === selectedChecks.length) return startEmptyReadable(readable,
            entering => invoke(readStart, [], writeProperty(transport, "handleReading", ESBoolean(true), entering), socket), current);
          return evaluateBranches(strictEquality(selectedChecks[index][0], selectedChecks[index][1], current.value.knowledge), current,
            valid => check(index + 1, valid), () => unsupported("read requires a fresh live unpaused empty readable"));
        };
        return check(0, selected);
      });
    });
  });
  const shutdownEligibleState = (socket: Any, context: TExecutionContext): BranchResult => {
    const pending = getProperties(shutdowns.get(socket)!, context).pending;
    const fields = getProperties(socketState(socket), context);
    const checks = [[pending, ESBoolean(true)], [fields.closePending, ESBoolean(false)],
      [getProperties(socket as TESObject, context).destroyed, ESBoolean(false)]];
    const check = (index: number, current: TExecutionContext): BranchResult => index === checks.length
      ? [ESBoolean(true), current] : evaluateBranches(strictEquality(checks[index][0], checks[index][1], current.value.knowledge), current,
        yes => check(index + 1, yes), no => [ESBoolean(false), no]);
    return check(0, context);
  };
  const shutdownEligible = operation("net.socket.shutdownEligible", (call, context) => shutdownEligibleState(call.receiver, context));
  const finish = operation("net.socket.finish", (call, context) => {
    const socket = call.receiver as TESObject, writable = writables.get(socket)!;
    return evaluateBranches(strictEquality(getProperties(writable, context).finishPending, ESBoolean(true), context.value.knowledge), context,
      pending => bindNormal(finishEmptyWritable(socket, writable, entering => withAnalysisFailureContext(entering, () => events.emit(socket, "finish", [], entering)), pending),
        (_ignored, emitted) => {
          // Native autoDestroy follows finish listeners. The admitted readable
          // remains open; unknown/ended readable state cannot be treated as open.
          const readable = getProperties(readables.get(socket)!, emitted);
          return evaluateBranches(strictEquality(readable.endEmitted, ESBoolean(false), emitted.value.knowledge), emitted,
            open => [Undefined, open], () => unsupported("finished writable requires open readable autoDestroy handling"));
        }), () => unsupported("finish requires its pending runtime job"));
  });
  const shutdownComplete = operation("net.socket.shutdownComplete", (call, context) =>
    bindNormal(shutdownEligibleState(call.receiver, context), (eligible, checked) => evaluateBranches(eligible as TESBoolean, checked,
      pending => {
        const socket = call.receiver as TESObject, writable = writables.get(socket)!;
        const before = getProperties(writable, pending);
        // Callback arrival and final callback entry precede onFinish admission.
        // afterShutdown ignores native status: this is not syscall success.
        const consumed = writeProperty(shutdowns.get(socket)!, "pending", ESBoolean(false), pending);
        const entered = writeProperty(writable, "finalPending", ESBoolean(false), consumed);
        const checks: Array<[Any, Any]> = ["constructed", "ending", "ended", "finalCalled", "finalPending"].map(name => [before[name], ESBoolean(true)] as [Any, Any]);
        for (const name of ["prefinished", "finished", "finishPending"]) checks.push([before[name], ESBoolean(false)]);
        const check = (index: number, current: TExecutionContext): BranchResult => index === checks.length
          ? completeEmptyWritableFinal(writable, entering => withAnalysisFailureContext(entering, () => events.emit(socket, "prefinish", [], entering)),
            emitted => nextTick.enqueue(finish, [], emitted, socket), current)
          : evaluateBranches(strictEquality(checks[index][0], checks[index][1], current.value.knowledge), current,
            valid => check(index + 1, valid), () => unsupported("shutdown final callback requires pending empty writable finalization"));
        return check(0, entered);
      }, () => unsupported("shutdown completion requires a live pending transport request"))));
  const shutdown = operation("net.socket.shutdown", (call, context) => {
    // The guarded fresh POSIX full-duplex domain entails uv_shutdown return0:
    // the handle is writable, not shut/shutting/closing. This retains a request;
    // shutdown(2) and its status remain unknown; its final callback is a future arrival.
    const pending = writeProperty(shutdowns.get(call.receiver)!, "pending", ESBoolean(true), context);
    return externalEvents ? bindNormal(externalEvents.register(ESObject({ eligible: shutdownEligible,
      deliver: shutdownComplete, receiver: call.receiver }), pending), (_ignored, registered) => [ESNumber(0), registered])
      : [ESNumber(0), pending];
  });
  const end = operation("net.socket.end", (call, context) => {
    if (call.args.length !== 0) return unsupported("end requires no arguments");
    const state = socketState(call.receiver), socket = call.receiver as TESObject;
    requirePristineDefaults(context);
    // Socket.end dynamically uses Duplex.prototype.end.call. Conditional or
    // changed intrinsic lookup is outside this host prefix before any mutation.
    if (context.value.heap && context.value.heap.has(getFunctionPrototype())) {
      return unsupported("altered or conditional Function.prototype defaults at socket end");
    }
    if (prototypeOf(socket, context) !== getObjectPrototype() || socket.propertyAccess || socket.unmodeledPrototype || socket.wellKnownSymbols) {
      return unsupported("end requires the original socket property domain");
    }
    const writable = writables.get(socket)!, shutdownState = shutdowns.get(socket)!;
    const fields = getProperties(state, context), publicFields = getProperties(socket, context);
    const stream = getProperties(writable, context);
    const checks: Array<[Any, Any]> = [[fields.phase, ESString("connected")],
      [fields.submissionAccepted, ESBoolean(true)], [fields.completionPending, ESBoolean(false)],
      [fields.closePending, ESBoolean(false)], [publicFields.connecting, ESBoolean(false)],
      [publicFields.destroyed, ESBoolean(false)], [publicFields.writable, ESBoolean(true)],
      [publicFields.writableEnded, ESBoolean(false)], [publicFields.writableFinished, ESBoolean(false)],
      [stream.constructed, ESBoolean(true)], [getProperties(shutdownState, context).pending, ESBoolean(false)]];
    for (const name of ["ending", "ended", "finalCalled", "finalPending", "prefinished", "finished"]) {
      checks.push([stream[name], ESBoolean(false)]);
    }
    return withValue(fields.completion, context, (record, selected) => {
      if (!isESObject(record)) return unsupported("end requires a fresh full-duplex connected writable");
      const completed = getProperties(record, selected);
      const selectedChecks = checks.concat(["success", "readable", "writable"].map(name =>
        [completed[name], ESBoolean(true)] as [Any, Any]));
      const check = (index: number, current: TExecutionContext): BranchResult => {
        if (index === selectedChecks.length) return endEmptyWritable(socket, writable,
          entering => invoke(shutdown, [], entering, socket), current);
        return evaluateBranches(strictEquality(selectedChecks[index][0], selectedChecks[index][1], current.value.knowledge), current,
          valid => check(index + 1, valid), () => unsupported("end requires the first end of a fresh full-duplex live writable"));
      };
      return check(0, selected);
    });
  });
  const setTimeout = operation("net.socket.setTimeout", (call, context) => {
    if (call.args.length !== 1) return unsupported("setTimeout requires exactly one duration argument");
    const state = socketState(call.receiver), socket = call.receiver as TESObject;
    requirePristineDefaults(context);
    if (prototypeOf(socket, context) !== getObjectPrototype() || socket.propertyAccess || socket.unmodeledPrototype || socket.wellKnownSymbols) {
      return unsupported("setTimeout requires the original socket property domain");
    }
    return withValue(getProperties(state, context).phase, context, (phase, branch) => {
      if (!isESString(phase) || phase.value !== "queued") return unsupported("setTimeout requires a queued socket before initiation");
      return withValue(call.args[0], branch, (duration, selected) => {
        if (!isESNumber(duration) || typeof duration.value !== "number") return unsupported("setTimeout requires a concrete numeric duration");
        const number = duration.value;
        const invalid = number < 0 || !Number.isFinite(number);
        if (!invalid && (!Number.isInteger(number) || number > 2147483647)) {
          return unsupported("fractional and overflow timeout scheduling");
        }
        // Native setStreamTimeout assigns the public property before numeric
        // validation. A caught invalid duration must leave the old arm active.
        const assigned = writeProperty(socket, "timeout", duration, selected);
        if (invalid) {
          const error = createError("RangeError", ESString(`The value of "msecs" is out of range. It must be a non-negative finite number. Received ${durationErrorText(number)}`));
          error.properties.code = ESString("ERR_OUT_OF_RANGE");
          return [ThrownValue(error), assigned];
        }
        const timer = timers.get(socket)!;
        return bindNormal(cancelArm(timer, assigned), (_ignored, cleared) => {
          if (number === 0) return [socket, cleared];
          // Each arm is an abstract scheduling occurrence. Native Timeout
          // objects may be reused; no timestamp or elapsed time is inferred.
          const arm = ESObject({ active: ESBoolean(true), delay: duration, refed: ESBoolean(false) });
          return [socket, writeProperty(timer, "arm", arm, cleared)];
        });
      });
    });
  });
  const destroy = operation("net.socket.destroy", (call, context) => {
    if (call.args.length !== 0) return unsupported("destroy requires no arguments");
    const state = socketState(call.receiver);
    return withValue(getProperties(state, context).phase, context, (phase, branch) => {
      if (!isESString(phase) || phase.value !== "queued") return unsupported("destroy requires a queued socket before initiation");
      return bindNormal(cancelArm(timers.get(call.receiver)!, branch), (_ignored, cleared) => {
        const closing = change(state, { phase: ESString("closing"), completionPending: ESBoolean(false), closePending: ESBoolean(true) }, cleared);
        return [call.receiver, change(call.receiver as TESObject, { connecting: ESBoolean(false), destroyed: ESBoolean(true), writable: ESBoolean(false) }, closing)];
      });
    });
  });
  const create = (address: Any, port: Any, callback: Any, context: TExecutionContext): BranchResult => {
    const socket = markUnsupportedBoundaryObject(Object.assign(ESObject({ connecting: ESBoolean(true), destroyed: ESBoolean(false), destroy, setTimeout, end, timeout: Undefined,
      writable: ESBoolean(true), writableEnded: ESBoolean(false), writableFinished: ESBoolean(false) }), {
      unknownProperties: "Node net Socket API", unmodeledOwnPropertyInspection: "Node net Socket descriptors",
      unmodeledPropertyWrites: ["connecting", "destroyed", "destroy", "setTimeout", "timeout", "end", "writable", "writableEnded", "writableFinished"]
    }));
    const state = ESObject(), timer = ESObject({ arm: Undefined });
    const writable = createEmptyWritableState(), shutdownState = ESObject({ pending: ESBoolean(false) });
    const readable = createFreshReadableState(), readState = ESObject({ handleReading: ESBoolean(false), pending: ESBoolean(false) });
    sockets.set(socket, state);
    timers.set(socket, timer);
    writables.set(socket, writable);
    shutdowns.set(socket, shutdownState);
    readables.set(socket, readable);
    reads.set(socket, readState);
    socket.hostSlots = Object.freeze({ "node.net.socket": state, "node.net.timeout": timer,
      "node.stream.writable": writable, "node.net.shutdown": shutdownState,
      "node.stream.readable": readable, "node.net.read": readState });
    const attached = events.attach(socket, context, { allowedRegistrations: lifecycle, restrictedEvents: lifecycle });
    const initialized = change(state, { phase: ESString("queued"), address, port, submissionAccepted: Undefined,
      completionPending: ESBoolean(false), closePending: ESBoolean(false), completion: Undefined }, attached);
    const registered: BranchResult = isUndefined(callback) ? [socket, initialized] : events.register(socket, "connect", callback, true, initialized);
    return bindNormal(registered, (_ignored, ready) => bindNormal(nextTick.enqueue(initiate, [], ready, socket), (_job, queued) => [socket, queued]));
  };
  const endpoint = (object: TESObject, callback: Any, context: TExecutionContext): BranchResult =>
    bindNormal(readMember(object, "host", context), (host, afterHost) => withValue(host, afterHost, (address, branch) => {
      // Node validates a nonempty host string before the numeric port, but
      // routes a hostname through DNS only after valid port admission.
      if (!isESString(address) || typeof address.value !== "string" || !address.value || address.value.includes("\0")) {
        return unsupported("host requires a concrete nonempty non-NUL string");
      }
      return bindNormal(readMember(object, "port", branch), (port, afterPort) => withValue(port, afterPort, (number, selected) => {
        if (!isESNumber(number) || typeof number.value !== "number") return unsupported("port requires a concrete number");
        if (!Number.isInteger(number.value) || number.value < 0 || number.value > 65535) {
          const error = createError("RangeError", ESString(`Port should be >= 0 and < 65536. Received type number (${number.value}).`));
          error.properties.code = ESString("ERR_SOCKET_BAD_PORT");
          return [ThrownValue(error), selected];
        }
        if (!canonicalIPv4(address.value as string)) return unsupported("only canonical IPv4 endpoints are modeled");
        return create(address, ESNumber(number.value === 0 ? 0 : number.value), callback, selected);
      }));
    }));
  const admitOptions = (value: Any, callback: Any, branch: TExecutionContext): BranchResult => {
    if (!isESObject(value) || dataAttributes(value, branch) || value.ownPropertyModel !== "enumerable-data" || value.unknownProperties ||
        value.unmodeledOwnPropertyInspection || value.unmodeledPrototype || value.propertyAccess ||
        (value.unmodeledPropertyReads && value.unmodeledPropertyReads.length) || value.wellKnownSymbols ||
        Object.getOwnPropertySymbols(value.properties).length) return unsupported("options require closed enumerable data properties");
    requirePristineDefaults(branch);
    return withValue(prototypeOf(value, branch), branch, (prototype, afterPrototype) => {
      if (!isESNull(prototype) && prototype !== getObjectPrototype()) return unsupported("options prototype requires ordinary or null prototype");
      return withKeyOrder(getPropertyKeys(value, afterPrototype), afterPrototype, (keys, afterKeys) => {
        const inspect = (index: number, current: TExecutionContext): BranchResult => {
          if (index === keys.length) return evaluateBranches(ownPropertyPresence(value, "host", current), current,
            hostPresent => evaluateBranches(ownPropertyPresence(value, "port", hostPresent), hostPresent,
              ready => endpoint(value, callback, ready), () => unsupported("missing own port")), () => unsupported("missing own host"));
          const key = keys[index];
          if (key === "host" || key === "port") return inspect(index + 1, current);
          return evaluateBranches(ownPropertyPresence(value, key, current), current,
            () => unsupported("additional connect options"), absent => inspect(index + 1, absent));
        };
        return inspect(0, afterKeys);
      });
    });
  };
  const connect = operation("net.connect", (call, context) => {
    if (call.args.length < 1 || call.args.length > 3) return unsupported("connect requires options or an explicit port and host");
    return withValue(call.args[0], context, (first, branch) => {
      const positional = isESNumber(first);
      if (positional ? call.args.length < 2 : call.args.length > 2) return unsupported("connect requires options or an explicit port and host");
      return withValue(call.args[positional ? 2 : 1] || Undefined, branch, (callback, ready) => {
        if (!isUndefined(callback) && !isESFunction(callback)) return unsupported("connect callback requires a function");
        // Normalize only inside this model; the public call retains its original
        // arguments/origin and creates no synthetic second net.connect effect.
        return admitOptions(positional ? ESObject({ port: first, host: call.args[1] }) : first, callback, ready);
      });
    });
  });
  function classifier(name: "isIP" | "isIPv4" | "isIPv6") {
    const method = operation("net." + name, (call, context) => classifyIP(name, call.args[0] || Undefined, context));
    Object.assign(method.properties, { name: ESString(name), length: ESNumber(1) });
    method.modeledInheritedProperties.push("apply");
    method.unmodeledPropertyWrites.push("name", "length", "apply");
    return method;
  }
  return { module: markUnsupportedBoundaryObject(Object.assign(ESObject({
    connect, createConnection: connect,
    isIP: classifier("isIP"), isIPv4: classifier("isIPv4"), isIPv6: classifier("isIPv6")
  }, "unmodeled"), {
    unknownProperties: "Node net module API", unmodeledOwnPropertyInspection: "Node net module descriptors"
  })) };
}
