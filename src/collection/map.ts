import { ESBoolean } from "../boolean/ESBoolean";
import { isObjectValue } from "../conversion/toString";
import { ExecutionBudgetError, UnsupportedAnalysisError } from "../execution-context/analysis-failure";
import { BranchResult, evaluateBranches } from "../execution-context/branches";
import { TExecutionContext } from "../execution-context/ExecutionContext";
import { writeMapData } from "../execution-context/Heap";
import { createIterator } from "../iterator";
import { createError } from "../error/Error";
import { ESString } from "../string/String";
import { isNonRegistrySymbol, symbolDescription } from "../Object/symbol-value";
import { choiceOf, strictEquality } from "../symbolic";
import { Any, ESNumber, isESBoolean, isESNull, isESNumber, isESString, isUndefined, ThrownValue, Undefined, WithProperties } from "../types";
import { emptyMapData, MapData, MapEntries } from "./map-data";

function sameValueZero(a: Any, b: Any) {
  if (isESNumber(a) && isESNumber(b) && a.value !== a.value && b.value !== b.value) return true;
  const equal = strictEquality(a, b).value;
  if (typeof equal !== "boolean") throw new UnsupportedAnalysisError("Unresolved Map key equality");
  return equal;
}

// Only branded receivers reach this operation. Split finite keys and stored
// alternatives under the same assumptions before consulting an entry list.
export function mapOperation(target: WithProperties, method: string, args: Any[], context: TExecutionContext,
  name: "Map" | "WeakMap" = "Map"): BranchResult {
  const prior = context.value.heap && context.value.heap.get(target);
  let remaining = 256;
  function visit(data: MapData, key: Any, branch: TExecutionContext, depth: number): BranchResult {
    if (depth > 32 || --remaining < 0) throw new ExecutionBudgetError(name + " exceeds 32 levels or 256 visits");
    if (data.kind === "choice") return evaluateBranches(data.condition, branch,
      yes => visit(data.consequent, key, yes, depth + 1),
      no => visit(data.alternate, key, no, depth + 1));
    const entries = data.entries;
    // Empty leaves may be shared by both brands at a branch join. Nonempty
    // entries must preserve their reachability semantics on every read.
    if (entries.length && (data.weak === true) !== (name === "WeakMap")) {
      throw new UnsupportedAnalysisError("Map storage does not match the receiver brand");
    }
    if (method === "get size") return [ESNumber(entries.length), branch];
    if (method === "keys" || method === "values" || method === "entries") {
      if (entries.length) throw new UnsupportedAnalysisError("Non-empty Map iteration");
      return [createIterator("Map"), branch];
    }
    const choice = choiceOf(key);
    if (choice) return evaluateBranches(choice.condition, branch,
      yes => visit(data, choice.consequent, yes, depth + 1),
      no => visit(data, choice.alternate, no, depth + 1));
    // Weak associations are observable only by presenting a live key. Retain
    // the association for such lookups without inferring GC or enumeration.
    if (name === "WeakMap" && !isObjectValue(key) && !isNonRegistrySymbol(key)) {
      if (!(isUndefined(key) || isESNull(key) || isESNumber(key) || isESString(key) || isESBoolean(key))) {
        throw new UnsupportedAnalysisError("Unclassified WeakMap key or symbol registry membership");
      }
      if (method === "set") return [ThrownValue(createError("TypeError", ESString())), branch];
      return [method === "get" ? Undefined : ESBoolean(false), branch];
    }
    if (isESBoolean(key) && typeof key.value !== "boolean") return evaluateBranches(key, branch,
      yes => visit(data, ESBoolean(true), yes, depth + 1),
      no => visit(data, ESBoolean(false), no, depth + 1));
    if (!(isObjectValue(key) || isUndefined(key) || isESNull(key) || isESBoolean(key) ||
          (isESNumber(key) && typeof key.value === "number") ||
          (isESString(key) && typeof key.value === "string") || symbolDescription(key) !== undefined)) {
      throw new UnsupportedAnalysisError("Open or unclassified Map key");
    }
    const index = entries.findIndex(entry => sameValueZero(entry.key, key));
    const write = (next: MapEntries) => writeMapData(target, name === "WeakMap"
      ? {kind:"entries", entries:next, weak:true} : {kind:"entries", entries:next}, branch);
    switch (method) {
      case "get": return [index < 0 ? Undefined : entries[index].value, branch];
      case "has": return [ESBoolean(index >= 0), branch];
      case "delete": return [ESBoolean(index >= 0), index < 0 ? branch : write(entries.filter((_, i) => i !== index))];
      case "set": {
        if (index < 0 && entries.length >= 256) throw new ExecutionBudgetError(name + " exceeds 256 entries");
        const next = entries.slice();
        const canonical = isESNumber(key) && Object.is(key.value, -0) ? ESNumber(0) : key;
        next[index < 0 ? next.length : index] = { key:index < 0 ? canonical : entries[index].key, value:args[1] || Undefined };
        return [target, write(next)];
      }
      default: throw new UnsupportedAnalysisError("Unmodeled Map method " + method);
    }
  }
  return visit(prior && prior.mapData || emptyMapData, args[0] || Undefined, context, 0);
}
