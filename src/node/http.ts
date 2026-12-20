import { createOpaqueBuiltinModule, createOpaqueHostFunction } from "./opaque";
import { invoke, readMember } from "../ASTResolvers";
import { isESFunction } from "../Function/Function";
import { getFunctionPrototype } from "../Function/prototype";
import { Array as ESArray } from "../array/Array";
import { ESObject, TESObject } from "../Object";
import { withEnumerableOwnProperties, withKeyOrder } from "../Object/enumeration";
import { registerOrdinaryNames } from "../Object/ordinary-names";
import { checkResponseRequestWrite, createIncomingMessage, createServerResponse } from "./incoming-message";
import { isResponseExtension } from "./response-properties";
import { isRequestExtension } from "./request-properties";
import { getObjectPrototype } from "../Object/prototype";
import { coerceToBoolean, ESBoolean } from "../boolean/ESBoolean";
import { ordinarySpreadElements } from "../array/spread";
import { readWellKnownSymbol, toPrimitiveSymbol } from "../Object/wellKnownSymbols";
import { captureExecutionBoundary, ExecutionBudgetError, markUnsupportedBoundaryObject, UnsupportedAnalysisError } from "../execution-context/analysis-failure";
import { isObjectValue, toString, withValue } from "../conversion/toString";
import { createHostFunction, HostModel } from "../effects";
import { createError } from "../error/Error";
import { bindNormal } from "../evaluate";
import { TExecutionContext } from "../execution-context/ExecutionContext";
import { JobQueue } from "../jobs";
import { ExternalEvents } from "../external-events";
import { BranchResult, evaluateBranches } from "../execution-context/branches";
import { getProperties, getPropertyKeys, ownPropertyPresence, removeProperty, writeProperty } from "../execution-context/Heap";
import { ESString, TESString } from "../string/String";
import { resolveBoolean, strictEquality } from "../symbolic";
import { Any, ESNumber, ESNull, TESBoolean, isArray, isESNumber, isESNull, isESString, isUndefined,
  ThrownValue, Undefined } from "../types";
import { createEventEmitterModel } from "./events";
import { withHTTPChunk, appendHTTPChunk, consumeHTTPBody } from "./http-body";
import { createHTTPStatusCodes } from "./http-status-codes";
import { headerError, invalidHeaderText, mergeStoredHeaders, overlayRawHeaders, serializeResponseHeaders, withHeaderText } from "./http-headers";

// Capture the public entry point after argument evaluation. The opaque call
// stops before overload validation, DNS, connection, delivery or callbacks.
function clientExports(protocol: "http" | "https") {
  return {
    get: createOpaqueHostFunction(protocol + ".get"),
    request: createOpaqueHostFunction(protocol + ".request")
  };
}

export function createHTTPSModule() {
  const module = createOpaqueBuiltinModule("https");
  const client = clientExports("https");
  Object.assign(module.properties, client);
  module.unmodeledPropertyWrites = Object.keys(client);
  return module;
}

export type IncomingRequestInput = {
  method: TESString;
  url: TESString;
  headers?: Record<string, string>;
};

export type HTTPModelOptions = {
  // A bind attempt returns null on success or the Error later emitted by Node.
  // The supplied transition must model the environment, never bind a real port.
  bind?: HostModel;
  // Shared Node next-tick FIFO. Omission keeps explicit embedding delivery.
  nextTick?: JobQueue;
  externalEvents?: ExternalEvents;
  // Materialize only on selected arrivals; shared facts belong in VM values.
  // No host-side ordinal: exploration can visit several sibling histories.
  requestInput?: () => IncomingRequestInput;
};

function unsupported(detail: string): never {
  throw new Error(`HTTP analysis is not yet supported: ${detail}`);
}

function operation(name: string, model: HostModel) {
  return Object.assign(createHostFunction(name, model), {
    // Node's JS methods have their own construction/metadata semantics. Do not
    // accidentally inherit our generic builtin's non-constructor TypeError.
    nonConstructible: false,
    unmodeledConstruct: "HTTP operation construction is not yet supported",
    unknownProperties: "Node HTTP function metadata",
    unmodeledOwnPropertyInspection: "Node HTTP function descriptors"
  });
}

// Only the two public server setup operations have audited apply semantics.
// Resolve the inherited function live, including replacements on Function.prototype.
function startupOperation(name: string, model: HostModel) {
  return markUnsupportedBoundaryObject(Object.assign(operation(name, model), {
    modeledInheritedProperties: ["apply"],
    unmodeledPropertyWrites: ["apply"]
  }));
}

function unsupportedStartup(detail: string): never {
  throw new UnsupportedAnalysisError("HTTP analysis is not yet supported: " + detail);
}

function change(object: TESObject, properties: { [name: string]: Any }, context: TExecutionContext) {
  let result = context;
  for (const name of Object.keys(properties)) result = writeProperty(object, name, properties[name], result);
  return result;
}

/**
 * Explicit Node HTTP boundary for one declared successful transport schedule.
 * No native HTTP object, socket, timer, or callback queue runs during analysis.
 * In the primary process, omitted-host binding is attempted during listen;
 * success/error notification is deferred. Explicit-host binding runs on delivery.
 * A supplied next-tick queue schedules startup callbacks; otherwise the embedding
 * delivers them explicitly. An optional external-event registry supplies automatic
 * first-request delivery after startup; embeddings can also deliver explicitly. Wire dispatch
 * (for example CONNECT/upgrade) is not modeled. Binding
 * outcomes come from the supplied environment. Cluster workers, overlapping
 * pending retries and other schedules need compatible models.
 * The body schedule queues writes until synchronous end consumes all bytes;
 * Buffer mutations before end remain visible, and finish is delivered later.
 * Other flush times, partial transport/failure and callbacks are not modeled.
 * A normal write's Boolean result stays unknown without socket capacity facts.
 */
export function createHTTPModel(events = createEventEmitterModel(), options: HTTPModelOptions = {}) {
  if (options.bind !== undefined && typeof options.bind !== "function") {
    throw new Error("HTTP bind environment must be a model function");
  }
  if (options.nextTick !== undefined && (!options.nextTick || typeof options.nextTick.enqueue !== "function")) {
    throw new Error("HTTP next-tick environment must supply a job queue");
  }
  if (options.externalEvents !== undefined && (!options.externalEvents ||
      typeof options.externalEvents.register !== "function")) {
    throw new Error("HTTP external-event environment must supply a registry");
  }
  if (options.requestInput !== undefined && typeof options.requestInput !== "function") {
    throw new Error("HTTP request input environment must be a function");
  }
  const requestInput = options.requestInput;
  const nextTick = options.nextTick;
  const externalEvents = options.externalEvents;
  // Omission preserves the explicitly successful-bind domain of older embeddings.
  // The CLI supplies a symbolic transition instead of assuming availability.
  const bind = operation("http.server.bind", options.bind === undefined
    ? ((_call, context) => [ESNull, context]) : options.bind);
  // Node's default-reason lookup closes over this original table. Entry writes
  // remain visible, while replacing the module export does not replace it.
  const statusCodes = createHTTPStatusCodes();
  const unsupportedServerEvents = ["connection", "close", "drop", "checkContinue",
    "checkExpectation", "clientError", "connect", "upgrade", "timeout"];
  const serverEvents = { restrictedEvents: ["listening", "request", "error", ...unsupportedServerEvents],
    unsupportedRegistrations: unsupportedServerEvents, internalListenerCounts: { listening: 1 } };
  const unsupportedResponseEvents = ["prefinish", "close", "error", "drain", "pipe", "unpipe", "timeout"];
  const responseEvents = { restrictedEvents: ["finish", ...unsupportedResponseEvents],
    unsupportedRegistrations: unsupportedResponseEvents, internalListenerCounts: { finish: 1 } };
  // These maps contain immutable resource identities only. All registration and
  // lifecycle state is in the persistent VM heap, never mutable host closures.
  const servers = new WeakMap<object, TESObject>();
  const responses = new WeakMap<object, TESObject>();

  const serverState = (server: Any) => {
    const state = servers.get(server);
    if (!state) return unsupported("receiver is not a server from this HTTP environment");
    return state;
  };
  const responseState = (response: Any) => {
    const state = responses.get(response);
    if (!state) return unsupported("receiver is not a response from this HTTP environment");
    return state;
  };
  const requireState = (state: TESObject, expected: string, context: TExecutionContext, reject = unsupported) => {
    if (resolveBoolean(strictEquality(getProperties(state, context).phase || Undefined,
      ESString(expected), context.value.knowledge), context.value.knowledge) !== true) {
      reject(`delivery requires the known '${expected}' state`);
    }
  };

  const retainOutcome = (server: Any, pending: TESObject, outcome: Any, context: TExecutionContext): BranchResult => {
    const result = withValue(outcome, context, (selected, branch) => {
      if (!isESNull(selected) && !(selected as { errorData?: boolean }).errorData) {
        return unsupported("bind environment must return null or an Error value");
      }
      const bound = ESBoolean(isESNull(selected));
      const retained = writeProperty(pending, "outcome", selected, branch);
      const current = writeProperty(serverState(server), "bound", bound, retained);
      const updated = writeProperty(server as TESObject, "listening", bound, current);
      return [server, updated];
    });
    // Both binding outcomes schedule the same notification job. Keep its
    // identity shared and select the retained outcome only at delivery.
    return nextTick ? bindNormal(result, (_value, after) =>
      bindNormal(nextTick.enqueue(notification, [server, pending], after), (_ignored, queued) => [server, queued]))
      : result;
  };

  const listen = startupOperation("http.server.listen", (call, context) => {
    const state = servers.get(call.receiver);
    if (!state) return unsupportedStartup("receiver is not a server from this HTTP environment");
    const failure = (name: "Error" | "RangeError", code: string, message: string,
      branch: TExecutionContext): BranchResult => {
      const error = createError(name, ESString(message));
      error.properties.code = ESString(code);
      return [ThrownValue(error), branch];
    };
    const start = (args: Any[], branch: TExecutionContext): BranchResult => {
      const port = args[0];
      const explicitHost = args.length >= 2 && isESString(args[1]) && args[1].value === "127.0.0.1";
      const callback = args[explicitHost ? 2 : 1] || Undefined;
      if (!port || !isESNumber(port) || typeof port.value !== "number") {
        return unsupportedStartup("listen requires a concrete numeric port; unknown numbers and other port forms");
      }
      const portNumber = port.value;
      if (args.length > (explicitHost ? 3 : 2) ||
          (!isUndefined(callback) && !isESFunction(callback)) ||
          (!explicitHost && args.length > 1 && !isESFunction(args[1]))) {
        return unsupportedStartup("listen overloads other than (port[, callback]) or (port, '127.0.0.1'[, callback])");
      }
      // Node builds ordinary normalized options. Inherited options can alter
      // binding, even when this public call supplies only a numeric port.
      const defaults = getProperties(getObjectPrototype(), branch);
      if (["host", "_handle", "handle", "fd", "backlog", "reusePort", "exclusive", "ipv6Only", "signal", "blockList"]
        .some(name => Object.prototype.hasOwnProperty.call(defaults, name))) {
        return unsupportedStartup("inherited listen options on Object.prototype");
      }
      const validate = (after: TExecutionContext): BranchResult => {
        if (!Number.isInteger(portNumber) || portNumber < 0 || portNumber > 65535) {
          return failure("RangeError", "ERR_SOCKET_BAD_PORT",
            `options.port should be >= 0 and < 65536. Received type number (${portNumber}).`, after);
        }
        const port = ESNumber(portNumber | 0), host = explicitHost ? args[1] : Undefined;
        const pending = ESObject({ port, host, outcome: Undefined, delivered: ESBoolean(false) });
        const starting = change(state, { phase: ESString("starting"), bound: ESBoolean(false),
          port, host, pending }, after);
        // Hostless Node attempts binding inline; explicit-host lookup is deferred.
        if (explicitHost) return nextTick
          ? bindNormal(nextTick.enqueue(lookup, [call.receiver, pending], starting), (_value, queued) => [call.receiver, queued])
          : [call.receiver, starting];
        return bindNormal(invoke(bind, [port, host], starting, call.receiver), (outcome, current) =>
          retainOutcome(call.receiver, pending, outcome, current));
      };
      const afterRegistration = (after: TExecutionContext): BranchResult => {
        if (isUndefined(callback)) return validate(after);
        // net.listen also attempts Number(callback) as a possible backlog.
        // Ordinary functions convert to NaN. Custom conversion can execute
        // arbitrary code; do not erase those effects until it is modeled.
        return bindNormal(readMember(callback, "valueOf", after), (valueOf, afterValueOf) =>
          bindNormal(readMember(callback, "toString", afterValueOf), (toString, afterToString) => {
            if (valueOf !== getObjectPrototype().properties.valueOf ||
                toString !== getFunctionPrototype().properties.toString) {
              return unsupportedStartup("custom listen callback backlog conversion");
            }
            return validate(afterToString);
          }));
      };
      // Registration precedes port validation. A callback from a failed call
      // stays registered and can run after a later successful retry.
      return isUndefined(callback) ? afterRegistration(branch) :
        bindNormal(events.register(call.receiver, "listening", callback, true, branch),
          (_value, after) => afterRegistration(after));
    };
    // Node checks an existing handle before registering another callback or
    // validating its port. Pending explicit-host lookup has no handle yet.
    const bound = getProperties(state, context).bound;
    if (!bound) return unsupportedStartup("server state is not initialized in this context");
    return evaluateBranches(bound as TESBoolean, context,
      branch => failure("Error", "ERR_SERVER_ALREADY_LISTEN", "Listen method has been called more than once without closing.", branch),
      branch => {
        requireState(state, "created", branch, unsupportedStartup);
        const select = (index: number, args: Any[], current: TExecutionContext): BranchResult =>
          index === call.args.length ? start(args, current) :
            withValue(call.args[index], current, (value, after) => select(index + 1, args.concat(value), after));
        return select(0, [], branch);
      });
  });

  // The setHeader store keeps raw values under lowercased names, exactly as
  // pinned against Node 24.21.0: strings and array string elements are
  // character-validated eagerly while numbers, booleans, null, arrays and
  // plain objects store unvalidated. Serialization happens at writeHead.
  const storedHeaders = (response: Any, context: TExecutionContext): TESObject =>
    getProperties(responseState(response), context).stored as TESObject;

  const headersSentError = (context: TExecutionContext, verb: string): BranchResult => {
    const error = createError("Error", ESString(`Cannot ${verb} headers after they are sent to the client`));
    error.properties.code = ESString("ERR_HTTP_HEADERS_SENT");
    return [ThrownValue(error), context];
  };

  const withUnsentHeaders = (response: Any, context: TExecutionContext, verb: string,
    continuation: (context: TExecutionContext) => BranchResult): BranchResult =>
    evaluateBranches(getProperties(responseState(response), context).headerStored as TESBoolean, context,
      sent => headersSentError(sent, verb),
      open => continuation(open));

  // setHeader name handling: concrete strings and numbers validate as tokens
  // (numbers stringify into the message, as pinned); anything else defers.
  const withSetHeaderName = (value: Any, context: TExecutionContext,
    continuation: (name: string, context: TExecutionContext, original: string) => BranchResult): BranchResult =>
    withValue(value, context, (resolved, branch) => {
      let text: string;
      if (isESString(resolved) && typeof resolved.value === "string") text = resolved.value;
      else if (isESNumber(resolved) && typeof resolved.value === "number") text = String(resolved.value);
      else return unsupported("symbolic or object header name conversion");
      if (!isESString(resolved) || !/^[!#$%&'*+\-.^_`|~0-9A-Za-z]+$/.test(text)) {
        return headerError("ERR_INVALID_HTTP_TOKEN", `Header name must be a valid HTTP token ["${text}"]`, branch);
      }
      return continuation(text.toLowerCase(), branch, text);
    });

  // Read-side name handling: a non-string name is a TypeError, but an invalid
  // token string simply answers absent, both pinned against Node 24.21.0.
  const withReadHeaderName = (value: Any, context: TExecutionContext,
    continuation: (name: string, context: TExecutionContext) => BranchResult): BranchResult =>
    withValue(value, context, (resolved, branch) => {
      if (isESString(resolved) && typeof resolved.value !== "string") throw new UnsupportedAnalysisError("Open symbolic HTTP header names are not yet supported");
      if (!isESString(resolved)) {
        const error = createError("TypeError", ESString('The "name" argument must be of type string'));
        error.properties.code = ESString("ERR_INVALID_ARG_TYPE");
        return [ThrownValue(error), branch];
      }
      return continuation((resolved.value as string).toLowerCase(), branch);
    });

  const validateSetHeaderValue = (name: string, value: Any, context: TExecutionContext,
    continuation: (value: Any, context: TExecutionContext) => BranchResult): BranchResult =>
    withValue(value, context, (resolved, branch) => {
      if (isUndefined(resolved)) {
        return headerError("ERR_HTTP_INVALID_HEADER_VALUE", `Invalid value "undefined" for header "${name}"`, branch);
      }
      const validateText = (input: Any, current: TExecutionContext, done: (after: TExecutionContext) => BranchResult): BranchResult => {
        const convert = (ready: TExecutionContext): BranchResult => bindNormal(toString(input, ready), (text, after) =>
          withValue(text, after, (selected, branch) => {
            if (!isESString(selected) || typeof selected.value !== "string") throw new UnsupportedAnalysisError("Open symbolic HTTP header values are not yet supported");
            if (selected.value.length > 65536) throw new ExecutionBudgetError("HTTP header value exceeds 65536 UTF-16 units");
            if (invalidHeaderText(selected.value)) return headerError("ERR_INVALID_CHAR", `Invalid character in header content ["${name}"]`, branch);
            return done(branch);
          }));
        if (!isObjectValue(input)) return convert(current);
        return bindNormal(readWellKnownSymbol(input, toPrimitiveSymbol, current), (hook, afterHook) =>
          withValue(hook, afterHook, (selected, ready) => {
            if (!isUndefined(selected) && !isESNull(selected)) throw new UnsupportedAnalysisError("Custom HTTP header Symbol.toPrimitive conversion is not yet supported");
            return convert(ready);
          }));
      };
      if (isArray(resolved)) {
        const own = getProperties(resolved as TESObject, branch);
        if (Object.prototype.hasOwnProperty.call(own, "toString") || Object.prototype.hasOwnProperty.call(own, "join")) throw new UnsupportedAnalysisError("Custom HTTP header array conversion is not yet supported");
        const elements = ordinarySpreadElements(resolved, branch);
        const visit = (index: number, current: TExecutionContext): BranchResult => {
          if (index === elements.length) return continuation(resolved, current);
          return withValue(elements[index], current, (item, selected) => {
            if (isObjectValue(item)) throw new UnsupportedAnalysisError("Effectful or nested HTTP header array values are not yet supported");
            return validateText(item, selected, after => visit(index + 1, after));
          });
        };
        return visit(0, branch);
      }
      return validateText(resolved, branch, after => continuation(resolved, after));
    });

  const setHeader = operation("http.response.setHeader", (call, context) =>
    withUnsentHeaders(call.receiver, context, "set", branch =>
      withSetHeaderName(call.args[0] || Undefined, branch, (name, named, original) =>
        validateSetHeaderValue(original, call.args[1] || Undefined, named, (value, validated) => {
          // Pinned: setHeader returns the response itself for chaining, and
          // the first setHeader lazily creates the store writeHead merges into.
          const stored = writeProperty(storedHeaders(call.receiver, validated), name, value, validated);
          return [call.receiver, change(responseState(call.receiver) as TESObject, { storeCreated: ESBoolean(true) }, stored)];
        }))));

  const getHeader = operation("http.response.getHeader", (call, context) =>
    withReadHeaderName(call.args[0] || Undefined, context, (name, named) => {
      const stored = storedHeaders(call.receiver, named);
      return evaluateBranches(ownPropertyPresence(stored, name, named), named,
        present => readMember(stored, name, present),
        absent => [Undefined, absent]);
    }));

  const hasHeader = operation("http.response.hasHeader", (call, context) =>
    withReadHeaderName(call.args[0] || Undefined, context, (name, named) => {
      const stored = storedHeaders(call.receiver, named);
      return evaluateBranches(ownPropertyPresence(stored, name, named), named,
        present => [ESBoolean(true), present],
        absent => [ESBoolean(false), absent]);
    }));

  const removeHeader = operation("http.response.removeHeader", (call, context) =>
    withUnsentHeaders(call.receiver, context, "remove", branch =>
      withReadHeaderName(call.args[0] || Undefined, branch, (name, named) =>
        [Undefined, removeProperty(storedHeaders(call.receiver, named), name, named)])));

  const getHeaderNames = operation("http.response.getHeaderNames", (call, context) =>
    withKeyOrder(getPropertyKeys(storedHeaders(call.receiver, context), context), context,
      (keys, after) => [ESArray(keys.map(name => ESString(name))), after]));

  const getHeaders = operation("http.response.getHeaders", (call, context) =>
    withEnumerableOwnProperties(storedHeaders(call.receiver, context), context, (source, keys, branch) => {
      // Pinned: getHeaders answers a null-prototype copy with the raw values.
      const result = Object.assign(ESObject(Object.create(null)), { prototype: ESNull });
      const copy = (index: number, current: TExecutionContext): BranchResult => {
        if (index === keys.length) return [result, current];
        return evaluateBranches(ownPropertyPresence(source, keys[index], current), current,
          present => bindNormal(readMember(source, keys[index], present), (value, afterRead) =>
            copy(index + 1, writeProperty(result, keys[index], value, afterRead))),
          absent => copy(index + 1, absent));
      };
      return copy(0, branch);
    }));

  const writeHead = operation("http.response.writeHead", (call, context) => {
    const state = responseState(call.receiver);
    return evaluateBranches(getProperties(state, context).headerStored as TESBoolean, context,
      branch => {
        const error = createError("Error", ESString("Cannot write headers after they are sent to the client"));
        error.properties.code = ESString("ERR_HTTP_HEADERS_SENT");
        return [ThrownValue(error), branch];
      }, branch => {
        requireState(state, "open", branch);
        return withValue(call.args[0] || Undefined, branch, (status, afterStatus) => {
          if (!isESNumber(status) || typeof status.value !== "number") {
            return unsupported("symbolic or nonnumeric statusCode conversion");
          }
          const code = status.value | 0;
          if (code < 100 || code > 999) {
            const error = createError("RangeError", ESString(`Invalid status code: ${status.value}`));
            error.properties.code = ESString("ERR_HTTP_INVALID_STATUS_CODE");
            return [ThrownValue(error), afterStatus];
          }
          if (code < 200) return unsupported("informational response completion");
          const commitMerged = (headers: Any, text: string, current: TExecutionContext): BranchResult => {
            const committed = change(state, { headerStored: ESBoolean(true), statusCode: ESNumber(code),
              statusMessage: ESString(text), headers }, current);
            return [call.receiver, change(call.receiver as TESObject, { headersSent: ESBoolean(true) }, committed)];
          };
          const commit = (message: Any, headers: Any, current: TExecutionContext): BranchResult => {
            // These public assignments precede reason/header validation and
            // must survive a catchable error even though no header is stored.
            const assigned = change(call.receiver as TESObject, {
              statusCode: ESNumber(code), statusMessage: message
            }, current);
            return withHeaderText(message, assigned, (text, afterMessage) => {
              if (invalidHeaderText(text)) return headerError("ERR_INVALID_CHAR", "Invalid character in statusMessage", afterMessage);
              // Node only ever clears _hasBody; a 204/304 header failure still
              // suppresses a later retry's body. Invalid reason fails earlier.
              const beforeHeaders = code === 204 || code === 304
                ? change(state, { bodySuppressed: ESBoolean(true) }, afterMessage) : afterMessage;
              const serialize = (prepared: TExecutionContext): BranchResult =>
                bindNormal(serializeResponseHeaders(headers, prepared), (serialized, afterHeaders) =>
                  bindNormal(mergeStoredHeaders(getProperties(state, afterHeaders).stored, serialized as TESObject, afterHeaders),
                    (merged, afterMerge) => commitMerged(merged, text, afterMerge)));
              return evaluateBranches(getProperties(state, beforeHeaders).storeCreated as TESBoolean, beforeHeaders,
                created => bindNormal(overlayRawHeaders(storedHeaders(call.receiver, created), headers, created,
                  (key, raw, current) => withSetHeaderName(ESString(key), current, (name, named, original) =>
                    validateSetHeaderValue(original, raw, named, (value, validated) =>
                      [Undefined, writeProperty(storedHeaders(call.receiver, validated), name, value, validated)]))),
                  (_stored, overlaid) => serialize(overlaid)),
                neverCreated => serialize(neverCreated));
            });
          };
          return withValue(call.args[1] || Undefined, afterStatus, (reason, afterReason) => {
            const third = call.args[2] || Undefined;
            if (isESString(reason)) return commit(reason, third, afterReason);
            return withValue(third, afterReason, (last, afterThird) => {
              const headers = isUndefined(last) || isESNull(last) ? reason : last;
              return bindNormal(readMember(call.receiver, "statusMessage", afterThird), (existing, afterExisting) =>
                evaluateBranches(coerceToBoolean(existing, afterExisting.value.knowledge), afterExisting,
                  leaf => commit(existing, headers, leaf),
                  leaf => bindNormal(readMember(statusCodes, String(code), leaf), (fallback, afterFallback) =>
                    evaluateBranches(coerceToBoolean(fallback, afterFallback.value.knowledge), afterFallback,
                      found => commit(fallback, headers, found),
                      missing => commit(ESString("unknown"), headers, missing)))));
            });
          });
        });
      });
  });

  const withHeaders = (response: TESObject, context: TExecutionContext,
    continuation: (context: TExecutionContext) => BranchResult): BranchResult =>
    evaluateBranches(getProperties(responseState(response), context).headerStored as TESBoolean, context,
      continuation, branch => bindNormal(invoke(writeHead,
        [getProperties(response, branch).statusCode], branch, response), (_value, after) => continuation(after)));

  const queueChunk = (response: TESObject, chunk: Any, context: TExecutionContext,
    continuation: (suppressed: boolean, context: TExecutionContext) => BranchResult): BranchResult => {
    const state = responseState(response);
    const properties = getProperties(state, context);
    const ignored = (branch: TExecutionContext) => continuation(true, branch);
    return evaluateBranches(properties.bodySuppressed as TESBoolean, context, ignored,
      branch => evaluateBranches(properties.head as TESBoolean, branch, ignored,
        after => continuation(false, change(state, {
          chunks: appendHTTPChunk(getProperties(state, after).chunks, chunk)
        }, after))));
  };

  const write = operation("http.response.write", (call, context) => {
    const response = call.receiver as TESObject;
    const state = responseState(response);
    if (call.args.length > 1) return unsupported("write encoding/callback overloads");
    // Invalid chunks synchronously throw even after end. A valid post-end
    // write instead schedules an error, which requires a later queue model.
    return withHTTPChunk(call.args[0] || Undefined, context, (chunk, branch) => {
      requireState(state, "open", branch);
      return withHeaders(response, branch, after => queueChunk(response, chunk, after,
        (suppressed, queued) => [suppressed ? ESBoolean(true) : ESBoolean(), queued]));
    });
  });

  const end = operation("http.response.end", (call, context) => {
    const response = call.receiver as TESObject;
    const state = responseState(response);
    if (call.args.length > 1) return unsupported("end encoding/callback overloads");
    const finishBody = (current: TExecutionContext): BranchResult =>
      consumeHTTPBody(getProperties(state, current).chunks, current, (body, bodyBytes, consumed) => {
        const ended = change(state, { phase: ESString("ended"), body, bodyBytes }, consumed);
        return [response, change(response, { writableEnded: ESBoolean(true) }, ended)];
      });
    return withValue(call.args[0] || Undefined, context, (data, branch) => {
      if (isESFunction(data)) return unsupported("end callback overload");
      // Node only validates a truthy payload. Empty repeated end returns the
      // response, while truthy repeated end needs deferred error delivery.
      return evaluateBranches(coerceToBoolean(data, branch.value.knowledge), branch,
        present => {
          requireState(state, "open", present);
          return withHTTPChunk(data, present, (chunk, valid) => withHeaders(response, valid,
            after => queueChunk(response, chunk, after, (_suppressed, queued) => finishBody(queued))));
        }, absent => withValue(getProperties(state, absent).phase, absent, (phase, selected) => {
          if (isESString(phase) && ["ended", "finished"].includes(phase.value as string)) return [response, selected];
          requireState(state, "open", selected);
          return withHeaders(response, selected, finishBody);
        }));
    });
  });

  const createServer = startupOperation("http.createServer", (call, context) => {
    if (call.args.length > 1) return unsupportedStartup("createServer options overloads");
    return withValue(call.args[0] || Undefined, context, (listener, branch) => {
      if (!isESFunction(listener) && !isUndefined(listener)) return unsupportedStartup("createServer options and non-function listeners");
      const server = Object.assign(ESObject({ listening: ESBoolean(false), listen }), {
        unknownProperties: "Node HTTP server API",
        unmodeledOwnPropertyInspection: "Node HTTP server descriptors",
        unmodeledPropertyWrites: ["listening"]
      });
      const state = ESObject();
      markUnsupportedBoundaryObject(server);
      servers.set(server, state);
      server.hostSlots = Object.freeze({ "node.http.server": state });
      const created = change(state, { phase: ESString("created"), bound: ESBoolean(false), pending: Undefined }, events.attach(server, branch, serverEvents));
      const registered: BranchResult = isUndefined(listener) ? [server, created]
        : events.register(server, "request", listener, false, created);
      return externalEvents ? bindNormal(registered, (_value, after) =>
        bindNormal(externalEvents.register(ESObject({ eligible: requestEligible,
          deliver: incomingRequest, receiver: server }), after), (_ignored, retained) => [server, retained])) : registered;
    });
  });

  // Event delivery is also an explicit traced host transition. It goes through
  // the same invocation/completion machinery as calls made by application code.
  const listening = operation("http.server.listening", (call, context) => withValue(call.args[0], context, (server, branch) => {
    const state = serverState(server);
    requireState(state, "starting", branch);
    const pending = call.args[1] as TESObject;
    const consumed = writeProperty(pending, "delivered", ESBoolean(true), branch);
    const ready = change(server as TESObject, { listening: ESBoolean(true) },
      change(state, { phase: ESString("listening"), bound: ESBoolean(true), pending: Undefined }, consumed));
    return bindNormal(events.emit(server, "listening", [], ready), (_value, after) => [server, after]);
  }));

  const listenError = operation("http.server.error", (call, context) => withValue(call.args[0], context, (server, branch) => {
    const state = serverState(server);
    requireState(state, "starting", branch);
    const pending = call.args[2] as TESObject;
    const consumed = writeProperty(pending, "delivered", ESBoolean(true), branch);
    // A failed handle is gone before error notification. A listener may retry;
    // earlier once-listening callbacks remain registered for that later success.
    const failed = change(server as TESObject, { listening: ESBoolean(false) },
      change(state, { phase: ESString("created"), bound: ESBoolean(false), pending: Undefined }, consumed));
    return bindNormal(events.emit(server, "error", [call.args[1]], failed), (_value, after) => [server, after]);
  }));

  const deliverNotification = (server: Any, pending: TESObject, context: TExecutionContext): BranchResult =>
    withValue(getProperties(pending, context).outcome, context, (outcome, branch) => {
      if (isUndefined(outcome)) return unsupported("listen notification before binding completes");
      return isESNull(outcome) ? invoke(listening, [server, pending], branch)
        : invoke(listenError, [server, outcome, pending], branch);
    });

  const notification = operation("http.server.notify", (call, context) =>
    deliverNotification(call.args[0], call.args[1] as TESObject, context));

  // The supported explicit IPv4 literal follows dns.lookup's nextTick fast
  // path. Binding here appends a SEPARATE notification behind existing ticks.
  const lookup = operation("http.server.lookup", (call, context) => {
    const server = call.args[0], pending = call.args[1] as TESObject;
    requireState(serverState(server), "starting", context);
    const fields = getProperties(pending, context);
    return bindNormal(invoke(bind, [fields.port, fields.host], context, server), (outcome, after) =>
      retainOutcome(server, pending, outcome, after));
  });

  const completeListen = (server: Any, context: TExecutionContext): BranchResult => {
    if (nextTick) return unsupported("manual listen delivery while a next-tick queue owns the attempt");
    return withValue(server, context, (target, branch) => {
      const state = serverState(target);
      requireState(state, "starting", branch);
      return withValue(getProperties(state, branch).pending, branch, (pendingValue, current) => {
        const pending = pendingValue as TESObject;
        const deliver = (ready: TExecutionContext): BranchResult => deliverNotification(target, pending, ready);
        return withValue(getProperties(pending, current).outcome, current, (outcome, selected) => {
          if (!isUndefined(outcome)) return deliver(selected);
          const fields = getProperties(pending, selected);
          return bindNormal(invoke(bind, [fields.port, fields.host], selected, target), (value, afterBind) =>
            bindNormal(retainOutcome(target, pending, value, afterBind), (_value, retained) => deliver(retained)));
        });
      });
    });
  };

  const requestEvent = operation("http.server.request", (call, context) => withValue(call.args[0], context, (server, branch) => {
    const state = serverState(server);
    requireState(state, "listening", branch);
    const response = call.args[2] as TESObject;
    const current = change(responseState(response), { phase: ESString("open") }, branch);
    // The listener retains its normal lexical environment identity. Invocation
    // uses THIS context, including changes since it was registered.
    return bindNormal(events.emit(server, "request", [call.args[1], response], current), (_ignored, after) => [Undefined, after]);
  }));

  const finish = operation("http.response.finish", (call, context) => withValue(call.args[0], context, (response, branch) => {
    const state = responseState(response);
    requireState(state, "ended", branch);
    const completed = change(response as TESObject, { writableFinished: ESBoolean(true) },
      change(state, { phase: ESString("finished") }, branch));
    return bindNormal(events.emit(response, "finish", [], completed), (_ignored, after) => [response, after]);
  }));

  const requestEligible = operation("http.server.requestEligible", (call, context) =>
    [strictEquality(getProperties(serverState(call.receiver), context).phase || Undefined,
      ESString("listening"), context.value.knowledge), context]);
  const incomingRequest = operation("http.server.incomingRequest", (call, context) =>
    // This is a parsed-event overapproximation, not a wire parser. Allocate
    // inputs only on the arrival branch. Omission preserves independent strings.
    deliverRequest(call.receiver, requestInput === undefined
      ? { method: ESString(), url: ESString() } : requestInput(), context).result);

  const { IncomingMessage, prototype: requestPrototype } = createIncomingMessage();
  const { ServerResponse, prototype: responsePrototype } = createServerResponse();

  function deliverRequest(server: Any, input: IncomingRequestInput, context: TExecutionContext) {
      if (!isESString(input.method) || !isESString(input.url)) unsupported("request method and URL must be strings");
      // Leave the modeled URL cache absent until guest code assigns it.
      // An own undefined value would change the result of the in operator.
      // A delivered request carries only declared headers: pinned Node
      // 24.21.0 answers an ordinary Object.prototype-linked object whose own
      // names are the lowercased dispatched headers (none for a raw dispatch
      // carrying none). Ordinary lookup of absent keys (sirv's
      // accept-encoding and range probes) yields undefined natively, so the
      // headers object is deliberately NOT boundary-marked.
      const headerProperties: Record<string, Any> = Object.create(null);
      for (const [name, value] of Object.entries(input.headers || {})) {
        if (name !== name.toLowerCase() || !/^[!#$%&'*+\-.^_`|~0-9a-z]+$/.test(name) || typeof value !== "string") {
          throw new UnsupportedAnalysisError("Parsed HTTP request headers require lowercase token names and concrete string values");
        }
        headerProperties[name] = ESString(value);
      }
      const request = Object.assign(ESObject({ method: input.method, url: input.url,
        headers: ESObject(headerProperties) }), {
        prototype: requestPrototype,
        modeledPrototype: true,
        modeledInheritedProperties: ["constructor"],
        unknownProperties: "Node HTTP incoming request API",
        unmodeledOwnPropertyInspection: "Node HTTP incoming request descriptors"
      });
      markUnsupportedBoundaryObject(request);
      registerOrdinaryNames(request, isRequestExtension, true);
      const response = Object.assign(ESObject({ statusCode: ESNumber(200), statusMessage: Undefined,
        writableEnded: ESBoolean(false), writableFinished: ESBoolean(false),
        headersSent: ESBoolean(false), writeHead, write, end,
        getHeader, setHeader, getHeaderNames, getHeaders, hasHeader, removeHeader
      }), {
        prototype: responsePrototype,
        modeledPrototype: true,
        modeledInheritedProperties: ["constructor"],
        unknownProperties: "Node HTTP response API",
        unmodeledOwnPropertyInspection: "Node HTTP response descriptors",
        unmodeledPropertyWrites: ["writableEnded", "writableFinished", "headersSent", "writeHead"]
      });
      markUnsupportedBoundaryObject(response);
      registerOrdinaryNames(response, isResponseExtension, true);
      const state = ESObject({ head: strictEquality(input.method, ESString("HEAD"), context.value.knowledge),
        body: Undefined, bodyBytes: Undefined, chunks: ESNull, statusCode: Undefined, statusMessage: Undefined, headers: Undefined,
        headerStored: ESBoolean(false), bodySuppressed: ESBoolean(false), storeCreated: ESBoolean(false),
        stored: Object.assign(ESObject(Object.create(null)), { prototype: ESNull }) });
      responses.set(response, state);
      response.hostSlots = Object.freeze({ "node.http.response": state });
      const result = captureExecutionBoundary(context, () => {
        checkResponseRequestWrite(responsePrototype, context);
        // Rebinding this public data property does not change the method
        // captured for HEAD by the native constructor.
        const linked = writeProperty(response, "req", request, context);
        const initialized = events.attach(response, linked, responseEvents);
        // Select a conditional parsed URL once for the entire listener dispatch.
        // Keep the original value on the request and share the two identities.
        return withValue(input.url, initialized, (_url, branch) =>
          invoke(requestEvent, [server, request, response], branch));
      });
      return { request, response, result };
  }

  // Node 24.21.0 exposes a mutable array shared by the HTTP module
  // aliases. Allocate it per model so another launch sees the original list.
  const methods = ESArray([
    "ACL", "BIND", "CHECKOUT", "CONNECT", "COPY", "DELETE", "GET", "HEAD",
    "LINK", "LOCK", "M-SEARCH", "MERGE", "MKACTIVITY", "MKCALENDAR", "MKCOL",
    "MOVE", "NOTIFY", "OPTIONS", "PATCH", "POST", "PROPFIND", "PROPPATCH",
    "PURGE", "PUT", "QUERY", "REBIND", "REPORT", "SEARCH", "SOURCE",
    "SUBSCRIBE", "TRACE", "UNBIND", "UNLINK", "UNLOCK", "UNSUBSCRIBE"
  ].map(name => ESString(name)));

  return {
    module: markUnsupportedBoundaryObject(Object.assign(ESObject({ createServer, ...clientExports("http"),
      IncomingMessage, ServerResponse, METHODS: methods, STATUS_CODES: statusCodes }), {
      unknownProperties: "Node HTTP module API",
      unmodeledPropertyWrites: ["IncomingMessage", "ServerResponse"]
    })),
    eventsModule: events.module,
    completeListen,
    deliverRequest,
    completeResponse(response: Any, context: TExecutionContext): BranchResult {
      return invoke(finish, [response], context);
    },
    // Read-only embedding projection of consumed bytes; Undefined before end,
    // an unknown array for open text, or a conditional/concrete numeric array.
    inspectResponseBytes(response: Any, context: TExecutionContext): Any {
      return getProperties(responseState(response), context).bodyBytes;
    },
    inspectResponse(response: Any, context: TExecutionContext): { body: Any; statusCode: Any; statusMessage: Any; headers: Any } {
      const properties = getProperties(responseState(response), context);
      return { body: properties.body, statusCode: properties.statusCode,
        statusMessage: properties.statusMessage, headers: properties.headers };
    }
  };
}
