import { ExecutionBudgetError, markUnsupportedBoundaryObject, UnsupportedAnalysisError } from "../execution-context/analysis-failure";
import { invoke, readMember } from "../ASTResolvers";
import { coerceToBoolean, ESBoolean } from "../boolean/ESBoolean";
import { isObjectValue, withValue } from "../conversion/toString";
import { createHostFunction } from "../effects";
import { createError } from "../error/Error";
import { bindNormal } from "../evaluate";
import { TExecutionContext } from "../execution-context/ExecutionContext";
import { BranchResult, evaluateBranches } from "../execution-context/branches";
import { dataAttributes, getProperties, writeProperty } from "../execution-context/Heap";
import { isESFunction } from "../Function/Function";
import { instanceOf } from "../Function/instanceof";
import { ESObject, isESObject, TESObject } from "../Object";
import { getObjectPrototype, prototypeOf } from "../Object/prototype";
import { registerOrdinaryNames } from "../Object/ordinary-names";
import { hasInstanceSymbol } from "../Object/wellKnownSymbols";
import { createOpaqueHostFunction } from "./opaque";
import { ESString, getStringPrototype } from "../string/String";
import { resolveBoolean, strictEquality } from "../symbolic";
import { Any, ESNull, ESNumber, isArray, isESBoolean, isESNull, isESNumber, isESString, isUndefined,
  TESBoolean, ThrownValue, Undefined } from "../types";
import { withStringArgument } from "./arguments";
import { createWarningModel } from "./warnings";

const deprecation = '`url.parse()` behavior is not standardized and prone to ' +
  'errors that have security implications. Use the WHATWG URL API ' +
  'instead. CVEs are not issued for `url.parse()` vulnerabilities.';

function unsupported(detail: string): never {
  throw new UnsupportedAnalysisError(`Legacy URL analysis is not yet supported: ${detail}`);
}

function knownPrimitive(value: Any) {
  return isUndefined(value) || isESNull(value) || isESBoolean(value) || isESNumber(value) || isESString(value);
}

function callable(value: Any) {
  if (isESFunction(value) && value.function && typeof value.function.implementation === "function") return true;
  if (knownPrimitive(value) || isESObject(value) || isArray(value)) return false;
  return unsupported("unknown callback callability");
}

const fieldNames = ["protocol", "slashes", "auth", "host", "port", "hostname",
  "hash", "search", "query", "pathname", "path", "href"];

// Recognize a bounded authority syntax, without claiming DNS, port validity,
// or transport availability. Preserve the port text even for default ports.
// Leave credentials, IDNA, unusual delimiters and host repair to a later model.
function httpAuthority(input: string) {
  if (/[^\x20-\x7e]|\\/.test(input)) return unsupported("HTTP URL characters");
  const match = /^(https?:)\/\/([a-z0-9.-]{1,255})(?::([0-9]{1,5}))?(?=[/?#]|$)/i.exec(input);
  if (!match) return unsupported("HTTP URL authority");
  const hostname = match[2].toLowerCase();
  for (const label of hostname.split(".")) {
    if (!/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(label) || label.startsWith("xn--")) {
      return unsupported("HTTP URL host label");
    }
  }
  const port = match[3] || null;
  return { protocol: match[1].toLowerCase(), hostname, port, host: hostname + (port ? ":" + port : ""),
    suffix: input.slice(match[0].length) };
}

// This is a subset of pinned Node's legacy algorithm, not WHATWG
// URL parsing. In particular its fast path skips escaping, while its slow path
// escapes a fixed ASCII set, preserving percent sequences and UTF-16 units.
function parseLegacyURL(input: string, slashesDenoteHost: boolean) {
  const whitespace = (index: number) => input.charCodeAt(index) < 33 ||
    input.charCodeAt(index) === 0xa0 || input.charCodeAt(index) === 0xfeff;
  let first = 0, last = input.length;
  while (first < last && whitespace(first)) first++;
  while (last > first && whitespace(last - 1)) last--;
  let rest = input.slice(first, last);
  const split = rest.search(/[?#]/);
  const before = split < 0 ? rest : rest.slice(0, split);
  const hasAt = before.includes("@");
  rest = before.replace(/\\/g, "/") + (split < 0 ? "" : rest.slice(split));
  const fields: { [name: string]: string | null } = {};
  fieldNames.forEach(name => { fields[name] = null; });

  if (!slashesDenoteHost && !rest.includes("#") && !hasAt) {
    const simple = /^(\/\/?(?!\/)[^?\s]*)(\?[^\s]*)?$/.exec(rest);
    if (simple) {
      fields.path = fields.href = rest;
      fields.pathname = simple[1];
      if (simple[2]) { fields.search = simple[2]; fields.query = simple[2].slice(1); }
      return fields;
    }
  }
  let prefix = "";
  if (/^https?:/i.test(rest)) {
    if (rest !== input) return unsupported("HTTP URL normalization");
    const authority = httpAuthority(rest);
    fields.protocol = authority.protocol;
    fields.hostname = authority.hostname;
    fields.port = authority.port;
    fields.host = authority.host;
    prefix = authority.protocol + "//" + authority.host;
    rest = authority.suffix;
  } else if (/^[a-z0-9.+-]+:/i.test(rest)) {
    return unsupported("protocol URLs");
  } else if ((slashesDenoteHost || /^\/\/[^@/]+@[^@/]+/.test(rest)) && rest.slice(0, 2) === "//") {
    return unsupported("authority URLs");
  }
  const escapes: { [character: string]: string } = {
    "\t": "%09", "\n": "%0A", "\r": "%0D", " ": "%20", '"': "%22", "'": "%27",
    "<": "%3C", ">": "%3E", "\\": "%5C", "^": "%5E", "`": "%60",
    "{": "%7B", "|": "%7C", "}": "%7D"
  };
  rest = rest.replace(/[\t\n\r "'<>\\^`{|}]/g, character => escapes[character]);
  const hash = rest.indexOf("#");
  if (hash >= 0) { fields.hash = rest.slice(hash); rest = rest.slice(0, hash); }
  const question = rest.indexOf("?");
  if (question >= 0) {
    fields.search = rest.slice(question); fields.query = rest.slice(question + 1);
    rest = rest.slice(0, question);
  }
  if (rest || prefix) fields.pathname = rest || "/";
  if (fields.pathname || fields.search) fields.path = (fields.pathname || "") + (fields.search || "");
  fields.href = prefix + (fields.path || "") + (fields.hash || "");
  return fields;
}

/** A scoped legacy URL module sharing one process warning environment. */
export function createLegacyURLModel(warnings = createWarningModel()) {
  const state = ESObject({ warned: ESBoolean(false) });
  // A fresh model owns one intrinsic constructor, even if user code later
  // replaces the module export. Direct, stateful prototype parsing is separate
  // from the fresh-receiver path implemented by the module-level parser.
  const originalParse = createOpaqueHostFunction("Url.prototype.parse");
  Object.assign(originalParse.properties, { name: ESString("parse"), length: ESNumber(3) });
  originalParse.unmodeledPropertyWrites = ["name", "length", "call"];
  const prototype = markUnsupportedBoundaryObject(Object.assign(ESObject({ parse: originalParse }, "unmodeled"), {
    prototype: getObjectPrototype(),
    unknownProperties: "Node Url prototype API", modeledPrototype: true,
    modeledInheritedProperties: ["hasOwnProperty"],
    unmodeledOwnPropertyInspection: "Node Url prototype descriptors"
  }));
  // Node 24.21.0 Url.prototype inherits directly from Object.prototype.
  // Keep native methods and legacy Object names behind existing API guards.
  // Other reads can fall through to the live Object.prototype. This grants
  // neither prototype extensions nor authority to model the native methods.
  const reserved = new Set(["constructor", "parse", "format", "resolve", "resolveObject", "parseHost",
    "hasOwnProperty", "isPrototypeOf", "propertyIsEnumerable", "toLocaleString", "toString", "valueOf",
    "__proto__", "__defineGetter__", "__defineSetter__", "__lookupGetter__", "__lookupSetter__"]);
  registerOrdinaryNames(prototype, key => !reserved.has(key), false);
  // The native constructor assigns every field before the parser is read.
  // A direct heap initialization is only sound for inherited writable data.
  function checkInitialization(current: TExecutionContext) {
    for (const parent of [prototype, getObjectPrototype()]) {
      const attributes = dataAttributes(parent, current);
      if (!attributes) continue;
      for (const name of fieldNames) {
        const descriptor = attributes.get(name);
        if (descriptor && resolveBoolean(descriptor.writable, current.value.knowledge) !== true) {
          return unsupported("Url initialization with inherited descriptor for " + name);
        }
      }
    }
  }
  function initialize(receiver: TESObject, current: TExecutionContext) {
    for (const name of fieldNames) current = writeProperty(receiver, name, ESNull, current);
    return current;
  }
  const Url = markUnsupportedBoundaryObject(Object.assign(createHostFunction("url.Url", (call, current) => {
    const receiver = call.receiver;
    if (isUndefined(receiver) || isESNull(receiver)) {
      const target = isUndefined(receiver) ? "undefined" : "null";
      return [ThrownValue(createError("TypeError", ESString("Cannot set properties of " + target + " (setting 'protocol')"))), current];
    }
    // Ordinary construction provides a fresh receiver. Do not initialize
    // arbitrary caller-supplied objects without modeling their setters.
    if (!isESObject(receiver) || receiver.prototype !== prototype || prototypeOf(receiver, current) !== prototype || receiver.ownPropertyModel !== "enumerable-data" ||
        receiver.propertyAccess || receiver.unknownProperties || Object.keys(getProperties(receiver, current)).length) {
      return unsupported("Url initialization on a non-fresh receiver");
    }
    checkInitialization(current);
    return [Undefined, initialize(receiver, current)];
  }), {
    nonConstructible: false, modeledPrototype: true, knownAbsentOwnSymbols: [hasInstanceSymbol],
    unknownProperties: "Node Url constructor API", modeledInheritedProperties: ["call"],
    unmodeledOwnPropertyInspection: "Node Url constructor descriptors",
    unmodeledPropertyWrites: ["name", "length", "prototype", "call"]
  }));
  Object.assign(Url.properties, { name: ESString("Url"), length: ESNumber(0), prototype });
  Object.assign(prototype.properties, { constructor: Url });

  // Bound or interpreted replacements can re-enter url.parse without
  // advancing the VM's statement budget. Count only live synchronous
  // overrides, releasing each slot even when a callback throws or stops.
  let overrideDepth = 0;
  const parseFresh = (value: Any, args: ReadonlyArray<Any>, branch: TExecutionContext): BranchResult => {
    checkInitialization(branch);
    return bindNormal(readMember(prototype, "parse", branch), (method, after) =>
      withValue(method, after, (selected, ready) => {
        if (selected !== originalParse) {
          if (!callable(selected)) {
            return [ThrownValue(createError("TypeError", ESString("urlObject.parse is not a function"))), ready];
          }
          if (overrideDepth >= 8) throw new ExecutionBudgetError("Url.prototype.parse exceeds 8 nested overrides");
          const receiver = Object.assign(ESObject(), { prototype });
          const initialized = initialize(receiver, ready);
          overrideDepth++;
          try {
            return bindNormal(invoke(selected, [value, args[1] || Undefined, args[2] || Undefined], initialized, receiver),
              (_ignored, done) => [receiver, done]);
          } finally {
            overrideDepth--;
          }
        }
        // Node may inspect a rejected object to build its argument diagnostic.
        // Keep this uncertainty local to the selected input and parser.
        if (!knownPrimitive(value)) return unsupported("object or unknown argument diagnostics");
        return withStringArgument("url", value, ready, (input, afterString) =>
          evaluateBranches(coerceToBoolean(args[1] || Undefined, afterString.value.knowledge), afterString,
            () => unsupported("query-string object parsing"), afterQuery =>
              evaluateBranches(coerceToBoolean(args[2] || Undefined, afterQuery.value.knowledge), afterQuery,
                after => parseString(input.value, true, after), after => parseString(input.value, false, after))));
      }));
  };
  const parseInput = (args: ReadonlyArray<Any>, context: TExecutionContext): BranchResult =>
    withValue(args[0] || Undefined, context, (value, branch) => {
      if (!isObjectValue(value)) return parseFresh(value, args, branch);
      // Node accepts derived instances too, before reading the parser or flags.
      return bindNormal(instanceOf(value, Url, branch), (match, after) =>
        evaluateBranches(match as TESBoolean, after, yes => [value, yes], no => parseFresh(value, args, no)));
    });
  const parseString = (input: unknown, host: boolean, context: TExecutionContext): BranchResult => {
    if (typeof input !== "string") return unsupported("open symbolic URL string");
    // These methods are dynamic in Node's JS implementation. charCodeAt and
    // slice now exist and must retain their intrinsic identities. Never
    // ignore an interpreted replacement's effects.
    return bindNormal(readMember(getStringPrototype(), "charCodeAt", context), (charCodeAt, afterCharCode) => {
      if (resolveBoolean(strictEquality(charCodeAt, getStringPrototype().properties.charCodeAt), afterCharCode.value.knowledge) !== true) {
        return unsupported("modified String.prototype.charCodeAt");
      }
      return bindNormal(readMember(getStringPrototype(), "slice", afterCharCode), (slice, afterRead) => {
        if (resolveBoolean(strictEquality(slice, getStringPrototype().properties.slice), afterRead.value.knowledge) !== true) {
          return unsupported("modified String.prototype.slice");
        }
        const fields = parseLegacyURL(input, host);
        const properties: { [name: string]: Any } = {};
        fieldNames.forEach(name => { properties[name] = fields[name] === null ? ESNull : ESString(fields[name]!); });
        if (fields.protocol) properties.slashes = ESBoolean(true);
        const result = Object.assign(ESObject(properties), { prototype });
        if (!fields.protocol) return [result, afterRead];
        // Node lowercases both the protocol and hostname with this method.
        return bindNormal(readMember(getStringPrototype(), "toLowerCase", afterRead), (lower, afterLower) => {
          if (resolveBoolean(strictEquality(lower, getStringPrototype().properties.toLowerCase), afterLower.value.knowledge) !== true) {
            return unsupported("modified String.prototype.toLowerCase");
          }
          return [result, afterLower];
        });
      });
    });
  };
  const parse = Object.assign(createHostFunction("url.parse", (call, context) =>
    evaluateBranches(getProperties(state, context).warned as TESBoolean, context,
      branch => parseInput(call.args, branch), fresh => {
        const filename = fresh.value.sourceFile;
        if (!filename || filename.startsWith("node:")) return unsupported("warning eligibility requires a known source filename");
        if (/[\\/]node_modules[\\/]/.test(filename)) return parseInput(call.args, fresh);
        // The once flag is consumed before mutable emitWarning is called, even
        // when that replacement throws or input validation later fails.
        const marked = writeProperty(state, "warned", ESBoolean(true), fresh);
        return bindNormal(readMember(warnings.process, "emitWarning", marked), (method, afterRead) =>
          bindNormal(withValue(method, afterRead, (callee, branch) => callable(callee)
            ? invoke(callee, [ESString(deprecation), ESString("DeprecationWarning"), ESString("DEP0169")], branch, warnings.process)
            : [ThrownValue(createError("TypeError", ESString("process.emitWarning is not a function"))), branch]),
          (_ignored, afterWarning) => parseInput(call.args, afterWarning)));
      })), {
    nonConstructible: false,
    unmodeledConstruct: "Legacy url.parse construction is not yet supported",
    unknownProperties: "Node url.parse function API", modeledInheritedProperties: ["call"],
    unmodeledOwnPropertyInspection: "Node url.parse descriptors",
    unmodeledPropertyReads: ["caller", "arguments"],
    unmodeledPropertyWrites: ["name", "length", "caller", "arguments"]
  });
  markUnsupportedBoundaryObject(parse);
  Object.assign(parse.properties, { name: ESString("urlParse"), length: ESNumber(3) });
  const module = Object.assign(ESObject({ parse, Url }), {
    unknownProperties: "Node URL module API", unmodeledOwnPropertyInspection: "Node URL module descriptors",
    hostSlots: Object.freeze({ "node.url.deprecation": state })
  });
  markUnsupportedBoundaryObject(module);
  return { module, state, process: warnings.process, warnings };
}
