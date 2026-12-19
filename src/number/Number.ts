import { ESFunction } from "../Function/Function";
import { Any, ESNumber, isESNumber } from "../types";
import { classifiedNumber } from "../conversion/classifiedNumber";
import { ExecutionBudgetError, UnsupportedAnalysisError } from "../execution-context/analysis-failure";
import { ESString } from "../string/String";
import { tuple } from "@deaven/tuple";
import { sloppyBoxPrototypes } from "../Function/boxing";
import { TESObject } from "../Object";
import { createNumberIsNaN } from "./isNaN";

// A valueOf or toString method can itself call Number. Bound only active
// conversions, releasing the slot even when guest code throws or stops.
let activeConversions = 0;

export const NumberConstructor = Object.assign(ESFunction(function*(
  _self: Any,
  args: Any[],
  execContext
) {
  if (!args.length) return tuple(ESNumber(0), execContext);
  if (isESNumber(args[0])) return tuple(args[0], execContext);
  if (activeConversions >= 16) throw new ExecutionBudgetError("Number exceeds 16 nested conversions");
  activeConversions++;
  try {
    return classifiedNumber(args[0], execContext, "Number", detail => {
      throw new UnsupportedAnalysisError("Number " + detail);
    });
  } finally {
    activeConversions--;
  }
}), {
  unmodeledConstruct: "Number wrapper construction is not yet supported",
  unknownProperties: "Number constructor API",
  modeledInheritedProperties: ["call", "apply", "constructor", "hasOwnProperty"]
});

Object.assign(NumberConstructor.properties, { name: ESString("Number"), length: ESNumber(1), isNaN: createNumberIsNaN() });

// The constructor link is available, but this is not yet a Number wrapper
// carrying [[NumberData]]. Do not inherit Object's methods as numeric methods.
Object.assign(NumberConstructor.properties.prototype, { unknownProperties: "Number prototype API" });

// The original intrinsic prototype boxes sloppy primitive receivers (ToObject).
sloppyBoxPrototypes.number = NumberConstructor.properties.prototype as TESObject;
