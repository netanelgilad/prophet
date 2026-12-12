import { readMember } from "../ASTResolvers";
import { ESBoolean } from "../boolean/ESBoolean";
import { ordinaryNumberHint, toNumber } from "../conversion/toNumber";
import { isObjectValue, withValue } from "../conversion/toString";
import { createError } from "../error/Error";
import { bindNormal } from "../evaluate";
import { ExecutionBudgetError } from "../execution-context/analysis-failure";
import { BranchResult, evaluateBranches } from "../execution-context/branches";
import { TExecutionContext } from "../execution-context/ExecutionContext";
import { ownPropertyPresence } from "../execution-context/Heap";
import { prototypeOf } from "../Object/prototype";
import { readSymbolProtocol } from "../Object/symbol-protocol";
import { toPrimitiveSymbol } from "../Object/wellKnownSymbols";
import { ESString } from "../string/String";
import { resolveBoolean, strictEquality } from "../symbolic";
import { Any, ESNumber, isArray, isESBoolean, isESNull, isESNumber, isESString, isUndefined,
  TESBoolean, ThrownValue, Undefined, WithProperties } from "../types";
import { ArrayValue } from "./Array";
import { arrayBoundary, hasDefaultArrayPrototypeIndexedLookup } from "./prototype";

const operation = "Array.indexOf";
const primitive = (v: Any) => isESNumber(v) || isESString(v) || isUndefined(v) || isESNull(v) || isESBoolean(v);

// Both LengthOfArrayLike and fromIndex use the number hint. Coercion can
// change the receiver, so capture the length before converting fromIndex.
function numeric(value: Any, context: TExecutionContext): BranchResult {
  return withValue(value, context, (v, branch) => {
    if (primitive(v)) return toNumber(v, branch);
    if ((v as {type:string}).type !== "object" || (v as {stringData?: boolean}).stringData) {
      return arrayBoundary("indexOf exotic numeric conversion");
    }
    return bindNormal(readSymbolProtocol(v, toPrimitiveSymbol, branch, operation), (method, next) =>
      withValue(method, next, (hook, ready) => {
        if (!isUndefined(hook) && !isESNull(hook)) return arrayBoundary("indexOf custom primitive conversion");
        return ordinaryNumberHint(v, ready, (result, after) => {
          if (!primitive(result)) return arrayBoundary("indexOf unclassified numeric primitive");
          return toNumber(result, after);
        }, 0, (object, key, current) => readMember(object, key, current, { operation }));
      }));
  });
}

function integer(value: Any, context: TExecutionContext,
  next: (number: number, after: TExecutionContext) => BranchResult): BranchResult {
  return bindNormal(numeric(value, context), (number, after) =>
    withValue(number, after, (n, ready) => {
      if (!isESNumber(n) || typeof n.value !== "number") return arrayBoundary("indexOf open length or position");
      return next(Math.trunc(n.value) || 0, ready);
    }));
}

function matches(element: Any, search: Any, context: TExecutionContext): BranchResult {
  return withValue(element, context, (v, branch) => {
    if (!primitive(v) && !isObjectValue(v)) return arrayBoundary("indexOf unclassified element");
    return [strictEquality(v, search, branch.value.knowledge), branch];
  });
}

// HasProperty followed by Get for ordinary data. A hole only becomes a
// miss after all reachable prototype objects establish own absence.
function atIndex(receiver: Any, name: string, search: Any, context: TExecutionContext,
  seen: Any[] = []): BranchResult {
  return withValue(receiver, context, (value, branch) => {
    if (isESNull(value)) return [ESBoolean(false), branch];
    if (!isObjectValue(value) || seen.includes(value)) return arrayBoundary("indexOf invalid or cyclic prototype");
    if (seen.length >= 128) throw new ExecutionBudgetError("Array.indexOf prototype traversal exceeds 128 objects");
    // Joined finite arrays keep per-key presence even if the layouts differ.
    const object = value as WithProperties;
    if (!object.properties || (object.propertyAccess && !hasDefaultArrayPrototypeIndexedLookup(value)) ||
        (object.unmodeledPropertyReads && object.unmodeledPropertyReads.includes(name)) ||
        (isArray(value) && (value as ArrayValue).shape.kind !== 'elements')) {
      return arrayBoundary("indexOf unmodeled indexed presence");
    }
    return evaluateBranches(ownPropertyPresence(object, name, branch), branch,
      present => bindNormal(readMember(value, name, present, { operation }),
        (element, ready) => matches(element, search, ready)),
      absent => {
        if (object.unknownProperties || object.unmodeledPrototype || isArray(value) && !object.modeledPrototype) {
          return arrayBoundary("indexOf unresolved inherited index");
        }
        return atIndex(prototypeOf(value), name, search, absent, seen.concat([value]));
      });
  });
}

function scan(receiver: Any, search: Any, start: number, length: number, context: TExecutionContext,
  budget: { remaining: number }, forks = 0): BranchResult {
  // Charge visited positions, not declared length. A sparse, long receiver
  // can still yield an immediate match or a short suffix without allocation.
  let current = context;
  for (let i = start; i < length; i++) {
    if (budget.remaining-- <= 0) throw new ExecutionBudgetError("Array.indexOf exceeds 4096 positions");
    const result = isESString(receiver)
      ? matches(ESString((receiver.value as string).charAt(i)), search, current)
      : atIndex(receiver, String(i), search, current);
    if (isESBoolean(result[0])) {
      current = result[1];
      const known = resolveBoolean(result[0], current.value.knowledge);
      if (known === true) return [ESNumber(i), current];
      if (known === false) continue;
    }
    // Continue scanning only where the prefix did not match. Keep a
    // separate bound on nested conditional joins and partial completions.
    return bindNormal(result, (hit, after) => {
      if (forks >= 16) throw new ExecutionBudgetError("Array.indexOf exceeds 16 unresolved positions");
      return evaluateBranches(hit as TESBoolean, after,
        found => [ESNumber(i), found],
        miss => scan(receiver, search, i + 1, length, miss, budget, forks + 1));
    });
  }
  return [ESNumber(-1), current];
}

// https://tc39.es/ecma262/2025/multipage/indexed-collections.html#sec-array.prototype.indexof
export function indexOf(receiver: Any, args: Any[], context: TExecutionContext): BranchResult {
  const budget = { remaining: 4096 };
  return withValue(receiver, context, (object, branch) => {
    if (isESNull(object) || isUndefined(object)) return [ThrownValue(createError("TypeError", ESString())), branch];
    const visit = (length: number, current: TExecutionContext): BranchResult => {
      if (length === 0) return [ESNumber(-1), current];
      return integer(args[1] || Undefined, current, (position, ready) => {
        if (position >= length) return [ESNumber(-1), ready];
        const start = position < 0 ? Math.max(length + position, 0) : position;
        return withValue(args[0] || Undefined, ready, (search, after) => {
          if (!primitive(search) && !isObjectValue(search)) return arrayBoundary("indexOf unclassified search value");
          return scan(object, search, start, length, after, budget);
        });
      });
    };
    if (isESString(object) && typeof object.value === "string") return visit(object.value.length, branch);
    if (!isObjectValue(object) || (object as {stringData?:boolean}).stringData) {
      return arrayBoundary("indexOf primitive boxing or exotic receiver");
    }
    return bindNormal(readMember(object, "length", branch, { operation }), (length, after) =>
      integer(length, after, (n, ready) => visit(Math.min(Math.max(n, 0), Number.MAX_SAFE_INTEGER), ready)));
  });
}
