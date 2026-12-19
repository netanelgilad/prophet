import { Any, ESNull, ESNumber } from "../types";
import { ESObject } from "../Object";
import { ESBoolean } from "../boolean/ESBoolean";
import { ESString } from "../string/String";
import { Array as ESArray } from "../array/Array";

import { ExecutionBudgetError } from "../execution-context/analysis-failure";

// Parse data only. Never pass a guest reviver or expose a host object.
export function parseJSONText(source: string, maxDepth = Infinity): Any {
  return fromJSON(JSON.parse(source), maxDepth);
}

function fromJSON(value: any, remaining: number): Any {
  if (value === null) return ESNull;
  if (typeof value === "boolean") return ESBoolean(value);
  if (typeof value === "number") return ESNumber(value);
  if (typeof value === "string") return ESString(value);
  if (remaining <= 0) throw new ExecutionBudgetError("JSON.parse exceeds 128 nested containers");
  if (Array.isArray(value)) return ESArray(value.map(item => fromJSON(item, remaining - 1)));
  // __proto__ is an ordinary own data key in JSON. Assigning it to a host {}
  // would invoke a setter and lose the represented property.
  const properties: { [name: string]: Any } = Object.create(null);
  Object.keys(value).forEach(name => { properties[name] = fromJSON(value[name], remaining - 1); });
  return ESObject(properties);
}
