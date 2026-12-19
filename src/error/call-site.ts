import { tuple } from "@deaven/tuple";
import { ESBoolean } from "../boolean/ESBoolean";
import { markUnsupportedBoundaryObject, UnsupportedAnalysisError } from "../execution-context/analysis-failure";
import { TExecutionContext } from "../execution-context/ExecutionContext";
import { defineDataProperty } from "../execution-context/Heap";
import { CapturedSite, SourceSite } from "../execution-context/source-sites";
import { ESBuiltinFunction } from "../Function/Function";
import { ESObject, TESObject } from "../Object";
import { ESString } from "../string/String";
import { Any, ESNull, ESNumber, WithProperties } from "../types";

// Only positions verified against synchronous, non-eval CommonJS calls
// reach this model. Function names can be inferred or replaced by V8.
const queries: { [name: string]: (site: SourceSite) => Any } = {
  getFileName: site => ESString(site.file),
  getLineNumber: site => ESNumber(site.line),
  getColumnNumber: site => ESNumber(site.column),
  isEval: () => ESBoolean(false),
  getFunctionName: site => {
    if (!site.wrapper) throw new UnsupportedAnalysisError("CallSite function names outside CommonJS wrappers");
    return ESNull;
  }
};

function method(name: string, query: (site: SourceSite) => Any) {
  const fn = ESBuiltinFunction(function*(self, _args, context) {
    const slots = (self as WithProperties).hostSlots;
    if (!slots || !Object.prototype.hasOwnProperty.call(slots, "node.callSite")) {
      throw new UnsupportedAnalysisError("CallSite method requires a genuine receiver");
    }
    const site = slots["node.callSite"] as CapturedSite;
    if ("opaque" in site) throw new UnsupportedAnalysisError("CallSite metadata for an opaque loader frame");
    return tuple(query(site), context);
  });
  Object.assign(fn.properties, { name: ESString(name), length: ESNumber(0) });
  return markUnsupportedBoundaryObject(Object.assign(fn, {
    unknownProperties: "CallSite method metadata",
    modeledInheritedProperties: ["call"],
    unmodeledPropertyWrites: ["name", "length", "call"],
    unmodeledOwnPropertyInspection: "CallSite method descriptors"
  }));
}

// Methods are shared across captures and retries, and are inherited,
// non-enumerable and read-only. Keep the descriptor state in the VM heap.
let prototype: TESObject | undefined;
export function installCallSitePrototype(context: TExecutionContext) {
  if (!prototype) {
    prototype = markUnsupportedBoundaryObject(Object.assign(ESObject(undefined, "unmodeled"), {
      unknownProperties: "CallSite prototype",
      modeledInheritedProperties: ["hasOwnProperty"],
      unmodeledOwnPropertyInspection: "CallSite prototype descriptors"
    }));
    for (const name of Object.keys(queries)) prototype.properties[name] = method(name, queries[name]);
  }
  const descriptor = { writable: ESBoolean(false), configurable: ESBoolean(false), enumerable: ESBoolean(false) };
  for (const name of Object.keys(queries)) {
    context = defineDataProperty(prototype, name, prototype.properties[name], descriptor, context);
  }
  return context;
}

export function createCallSite(site: CapturedSite) {
  if (!prototype) throw new UnsupportedAnalysisError("Missing CallSite prototype");
  return markUnsupportedBoundaryObject(Object.assign(ESObject(undefined, "host-data"), {
    prototype, hostSlots: Object.freeze({ "node.callSite": site })
  }));
}
