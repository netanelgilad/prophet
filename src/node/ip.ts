import { withBoundedString } from "../conversion/bounded-string";
import { ESBoolean } from "../boolean/ESBoolean";
import { UnsupportedAnalysisError } from "../execution-context/analysis-failure";
import { BranchResult } from "../execution-context/branches";
import { TExecutionContext } from "../execution-context/ExecutionContext";
import { ownPropertyPresence } from "../execution-context/Heap";
import { resolveBoolean } from "../symbolic";
import { getRegExpPrototype } from "../regexp/RegExp";
import { intrinsicExecLayout } from "../regexp/exec";
import { Any, ESNumber } from "../types";

export function canonicalIPv4(host: string) {
  return host.length <= 15 && /^(0|[1-9][0-9]{0,2})(\.(0|[1-9][0-9]{0,2})){3}$/.test(host) &&
    host.split(".").every(part => Number(part) <= 255);
}

// A dotted tail counts as two words. A single :: must supply at least
// one missing word. Scope suffixes use Node's ASCII zone alphabet.
function ipv6(text: string): boolean {
  const zone = text.indexOf("%");
  if (zone >= 0 && (zone === text.length - 1 || /[^a-zA-Z0-9.:-]/.test(text.slice(zone + 1)))) return false;
  let address = zone < 0 ? text : text.slice(0, zone);
  if (address.length > 45 || !address.includes(":")) return false;
  if (address.includes(".")) {
    const start = address.lastIndexOf(":") + 1;
    if (!canonicalIPv4(address.slice(start))) return false;
    address = address.slice(0, start) + "0:0";
  }
  const sides = address.split("::");
  if (sides.length > 2) return false;
  let count = 0;
  for (const side of sides) {
    if (!side) continue;
    for (const word of side.split(":")) {
      if (!/^[0-9a-fA-F]{1,4}$/.test(word)) return false;
      count++;
    }
  }
  return sides.length === 2 ? count < 8 : count === 8;
}

// Node tests IPv4 first and calls the IPv6 predicate only on failure.
// A user conversion can mutate its receiver, return a new string or throw
// on the second attempt. Keep the original argument and the updated heap.
export function classifyIP(name: "isIP" | "isIPv4" | "isIPv6", input: Any, context: TExecutionContext): BranchResult {
  function check(after: TExecutionContext) {
    const prototype = getRegExpPrototype();
    if (!intrinsicExecLayout(prototype, after) ||
        resolveBoolean(ownPropertyPresence(prototype, "exec", after), after.value.knowledge) !== true) {
      throw new UnsupportedAnalysisError("net." + name + " requires the original RegExp execution protocol");
    }
  }
  return withBoundedString("net." + name, input, context, (text, after) => {
    check(after);
    if (name === "isIPv6") return [ESBoolean(ipv6(text)), after];
    const v4 = canonicalIPv4(text);
    if (name === "isIPv4") return [ESBoolean(v4), after];
    if (v4) return [ESNumber(4), after];
    return withBoundedString("net.isIP", input, after, (second, ready) => {
      check(ready);
      return [ESNumber(ipv6(second) ? 6 : 0), ready];
    });
  });
}
