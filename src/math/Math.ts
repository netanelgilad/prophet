import { absMethod } from "./abs";
import { extremaMethod } from "./extrema";
import { floor } from "./floor";
import { ESBuiltinFunction } from "../Function/Function";
import { round } from "./round";
import { FunctionImplementation } from "../types";
import { randomNumber } from "../number/symbolic";
import { tuple } from "@deaven/tuple";
import { ESObject } from "../Object";
import { hasInstanceSymbol } from "../Object/wellKnownSymbols";
import { markUnsupportedBoundaryObject } from "../execution-context/analysis-failure";

const random: FunctionImplementation = function*(_self, _args, execContext) {
  return tuple(randomNumber(), execContext);
};

export const Math = markUnsupportedBoundaryObject(Object.assign(ESObject(undefined, "unmodeled"), {
  properties: {
    abs: absMethod(),
    min: extremaMethod("min"),
    max: extremaMethod("max"),
    floor: Object.assign(ESBuiltinFunction(floor), { unknownProperties: "Math.floor function API", modeledInheritedProperties: ["call"] }),
    random: Object.assign(ESBuiltinFunction(random), { unknownProperties: "Math.random function API", modeledInheritedProperties: ["call"] }),
    round: Object.assign(ESBuiltinFunction(round), { unknownProperties: "Math.round function API", modeledInheritedProperties: ["call"] })
  },
  modeledPrototype: true,
  knownAbsentOwnSymbols: [hasInstanceSymbol],
  unknownProperties: "Math API",
  modeledInheritedProperties: ["valueOf", "hasOwnProperty", "toString"]
}));
