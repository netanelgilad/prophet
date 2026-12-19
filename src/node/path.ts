import { markUnsupportedBoundaryObject, UnsupportedAnalysisError } from "../execution-context/analysis-failure";
import { invoke, readMember } from "../ASTResolvers";
import { isESFunction } from "../Function/Function";
import { withValue } from "../conversion/toString";
import { createHostFunction, HostModel } from "../effects";
import { createError } from "../error/Error";
import { bindNormal } from "../evaluate";
import { TExecutionContext } from "../execution-context/ExecutionContext";
import { BranchResult } from "../execution-context/branches";
import { ESObject, TESObject } from "../Object";
import { ESString } from "../string/String";
import { Any, ESNumber, isESBoolean, isESNull, isESNumber, isESString, isUndefined, ThrownValue, Undefined } from "../types";
import { withStringArgument } from "./arguments";

function unsupported(detail: string): never {
  throw new UnsupportedAnalysisError(`POSIX path analysis is not yet supported: ${detail}`);
}

// Lexical POSIX normalization, independent of the machine running Prophet.
// Only '/' separates segments; backslashes, NUL and UTF-16 code units remain
// ordinary text. This neither consults a filesystem nor establishes containment.
function normalizePath(path: string): string {
  if (path === "") return ".";
  const absolute = path[0] === "/";
  const trailing = path[path.length - 1] === "/";
  const segments: string[] = [];
  for (const segment of path.split("/")) {
    if (segment === "" || segment === ".") continue;
    if (segment === "..") {
      if (segments.length && segments[segments.length - 1] !== "..") segments.pop();
      else if (!absolute) segments.push(segment);
    } else segments.push(segment);
  }
  const joined = segments.join("/");
  if (!joined) return absolute ? "/" : trailing ? "./" : ".";
  return (absolute ? "/" : "") + joined + (trailing ? "/" : "");
}

// Pinned POSIX relative compares resolved text starting just past the
// assumed root. Do not normalize again: even a replacement resolve or a
// raw cwd returned by the fast path participates in this comparison.
function relativePath(from: string, to: string): string {
  if (from === to) return "";
  let common = 1;
  while (common < from.length && common < to.length && from[common] === to[common]) common++;
  if (common === from.length && common < to.length) {
    if (to[common] === "/") return to.slice(common + 1);
    if (common === 1) return to.slice(1);
  }
  const ancestor = common === to.length && common < from.length && (from[common] === "/" || common === 1);
  const boundary = ancestor ? common : Math.max(0, from.lastIndexOf("/", common - 1));
  const parents = from.length > boundary ? from.slice(boundary + 1).split("/").map(() => "..").join("/") : "";
  return parents + to.slice(boundary);
}

// Both parse and extname inspect the last nonempty POSIX component without
// resolving dot segments or consulting mutable path and String methods.
function pathTail(path: string) {
  let end = path.length;
  while (end > 0 && path[end - 1] === "/") end--;
  const separator = end > 0 ? path.lastIndexOf("/", end - 1) : -1;
  const base = path.slice(separator + 1, end);
  const dot = base.lastIndexOf(".");
  return { separator, base, extension: dot > 0 && base !== ".." ? base.slice(dot) : "" };
}

function parsePath(path: string) {
  const root = path[0] === "/" ? "/" : "";
  const { separator, base, extension } = pathTail(path);
  // Only parse treats the second dot immediately after a single root slash
  // as an extension. extname("/..") is empty on the same pinned release.
  const ext = base === ".." && separator === 0 ? "." : extension;
  return ESObject({
    root: ESString(root),
    dir: ESString(separator > 0 ? path.slice(0, separator) : root),
    base: ESString(base),
    ext: ESString(ext),
    name: ESString(base.slice(0, base.length - ext.length))
  });
}

function withPath(value: Any, context: TExecutionContext,
  continuation: (path: string, context: TExecutionContext) => BranchResult): BranchResult {
  return withStringArgument("path", value, context, (input, branch) => {
    if (typeof input.value !== "string") return unsupported("open symbolic path string");
    return continuation(input.value, branch);
  });
}

function operation(name: string, length: number, model: HostModel) {
  const method = Object.assign(createHostFunction(`path.posix.${name}`, model), {
    unknownProperties: `Node path.posix.${name} function API`,
    modeledInheritedProperties: ["call"],
    unmodeledOwnPropertyInspection: "Node path function descriptors",
    unmodeledPropertyReads: ["caller", "arguments"],
    unmodeledPropertyWrites: ["name", "length", "caller", "arguments"]
  });
  markUnsupportedBoundaryObject(method);
  Object.assign(method.properties, { name: ESString(name), length: ESNumber(length) });
  return method;
}

/**
 * Node v24.21.0 POSIX join/normalize/parse/extname/resolve/relative. An embedding can register the same module
 * as path/posix and, in an explicitly POSIX environment, path. Open string
 * reasoning, other APIs, Win32 and complete descriptors remain separate gaps.
 * Assumes the intrinsic Array.prototype.push is unchanged: pinned join uses it
 * on its temporary array, and that intrinsic's mutation is not modeled yet.
 */
export function createPosixPathModel(options: { process?: TESObject } = {}) {
  // Node's path module captures the process object, but reads its current cwd
  // property whenever needed. Do not cache the method or its result.
  const process = options.process;
  const module = Object.assign(ESObject({ sep: ESString("/"), delimiter: ESString(":") }), {
    unknownProperties: "Node POSIX path API",
    unmodeledOwnPropertyInspection: "Node POSIX path descriptors"
  });
  markUnsupportedBoundaryObject(module);
  module.properties.posix = module;
  module.properties.normalize = operation("normalize", 1, (call, context) =>
    withPath(call.args[0] || Undefined, context, (path, branch) => [ESString(normalizePath(path)), branch]));
  module.properties.parse = operation("parse", 1, (call, context) =>
    withPath(call.args[0] || Undefined, context, (path, branch) => [parsePath(path), branch]));
  const extname = operation("extname", 1, (call, context) =>
    withValue(call.args[0] || Undefined, context, (value, branch) => {
      // Formatting a rejected object can run guest code. Keep unsupported
      // diagnostics local to this alternative, before assuming a guest throw.
      if (!isESString(value) && !isUndefined(value) && !isESNull(value) && !isESNumber(value) && !isESBoolean(value)) {
        return unsupported("extname argument diagnostics for this value kind");
      }
      return withPath(value, branch, (path, ready) => [ESString(pathTail(path).extension), ready]);
    }));
  // The inherited call alias is readable, but defining a shadow requires
  // metadata we do not model on this host function.
  extname.unmodeledPropertyWrites.push("call");
  module.properties.extname = extname;
  module.properties.resolve = operation("resolve", 0, (call, context) => {
    const cwd = (current: TExecutionContext,
      next: (path: string, after: TExecutionContext) => BranchResult): BranchResult => {
      if (!process) return unsupported("resolve requires a declared process.cwd environment");
      return bindNormal(readMember(process, "cwd", current), (method, afterRead) =>
        withValue(method, afterRead, (callee, branch) => {
          if (!isESFunction(callee)) return [ThrownValue(createError("TypeError", ESString("process.cwd is not a function"))), branch];
          return bindNormal(invoke(callee, [], branch, process), (returned, afterCall) =>
            withValue(returned, afterCall, (value, afterValue) => {
              // Node's internal string primitives can coerce non-string cwd
              // replacements with observable effects. Keep that separate gap.
              if (!isESString(value)) return unsupported("non-string cwd results and their coercion/error behavior");
              if (typeof value.value !== "string") return unsupported("open symbolic cwd result");
              return next(value.value, afterValue);
            }));
        }));
    };
    const finish = (path: string, absolute: boolean, current: TExecutionContext): BranchResult => {
      // An empty replacement cwd contributes a separator but does not make the
      // result absolute. The source of absoluteness is the selected argument/cwd.
      const normalized = normalizePath(absolute ? "/" + path : path.replace(/^\/+/, ""));
      return [ESString(normalized.length > 1 && normalized.endsWith("/") ? normalized.slice(0, -1) : normalized), current];
    };
    const collect = (index: number, tail: string, current: TExecutionContext): BranchResult => {
      let accumulated = tail;
      for (let position = index; position >= 0; position--) {
        const value = call.args[position];
        if (!isESString(value) || typeof value.value !== "string") {
          return withStringArgument(`paths[${position}]`, value, current, (path, branch) => {
            if (typeof path.value !== "string") return unsupported("open symbolic path string");
            const next = path.value.length ? path.value + "/" + accumulated : accumulated;
            return path.value[0] === "/" ? finish(next, true, branch) : collect(position - 1, next, branch);
          });
        }
        if (value.value.length) accumulated = value.value + "/" + accumulated;
        if (value.value[0] === "/") return finish(accumulated, true, current);
      }
      return cwd(current, (path, after) => finish(path + "/" + accumulated, path[0] === "/", after));
    };
    const fast = (current: TExecutionContext): BranchResult => cwd(current, (path, after) =>
      path[0] === "/" ? [ESString(path), after] : collect(call.args.length - 1, "", after));
    if (!call.args.length) return fast(context);
    if (call.args.length === 1) return withValue(call.args[0], context, (value, branch) =>
      isESString(value) && (value.value === "" || value.value === ".") ? fast(branch) : collect(0, "", branch));
    return collect(call.args.length - 1, "", context);
  });
  module.properties.relative = operation("relative", 2, (call, context) => {
    // Both inputs are validated before the identity shortcut. Re-read the
    // captured module's resolver on each call, including after guest mutation.
    const resolveOne = (path: Any, current: TExecutionContext): BranchResult =>
      bindNormal(readMember(module, "resolve", current), (method, afterRead) =>
        withValue(method, afterRead, (callee, branch) => isESFunction(callee)
          ? invoke(callee, [path], branch, module)
          : [ThrownValue(createError("TypeError", ESString("posix.resolve is not a function"))), branch]));
    return withStringArgument("from", call.args[0] || Undefined, context, (from, afterFrom) =>
      withStringArgument("to", call.args[1] || Undefined, afterFrom, (to, afterTo) => {
        if (typeof from.value !== "string" || typeof to.value !== "string") return unsupported("open symbolic path string");
        if (from.value === to.value) return [ESString(""), afterTo];
        return bindNormal(resolveOne(from, afterTo), (left, afterLeft) =>
          bindNormal(resolveOne(to, afterLeft), (right, afterRight) =>
            withValue(left, afterRight, (a, branch) => withValue(right, branch, (b, ready) => {
              if (!isESString(a) || typeof a.value !== "string" || !isESString(b) || typeof b.value !== "string") {
                return unsupported("relative requires concrete string resolve results");
              }
              return [ESString(relativePath(a.value, b.value)), ready];
            }))));
      }));
  });
  module.properties.join = operation("join", 0, (call, context) => {
    // All arguments are validated before reading normalize. Persistent branch
    // state and independent segment lists prevent symbolic choices leaking.
    const collect = (index: number, paths: string[], current: TExecutionContext): BranchResult => {
      // Keep long concrete argument lists iterative. Only a symbolic choice
      // needs a continuation, with a fresh list owned by each branch.
      const parts = paths.slice();
      for (let position = index; position < call.args.length; position++) {
        const value = call.args[position];
        if (!isESString(value) || typeof value.value !== "string") return withPath(value, current, (path, branch) =>
          collect(position + 1, path.length ? parts.concat([path]) : parts, branch));
        if (value.value.length) parts.push(value.value);
      }
      if (!parts.length) return [ESString("."), current];
      // Pinned Node calls the CURRENT method on its captured POSIX object.
      // Reassigning .posix or detaching join does not change that receiver.
      return bindNormal(readMember(module, "normalize", current), (method, afterRead) =>
        withValue(method, afterRead, (callee, branch) => isESFunction(callee)
          ? invoke(callee, [ESString(parts.join("/"))], branch, module)
          : [ThrownValue(createError("TypeError", ESString("posix.normalize is not a function"))), branch]));
    };
    return collect(0, [], context);
  });
  return { module };
}
