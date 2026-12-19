import { absMethod } from "./abs";
import { extremaMethod } from "./extrema";
import { floor } from "./floor";
import { ESBuiltinFunction } from "../Function/Function";
import { round } from "./round";
import { powMethod } from "./pow";
import { ESNumber, FunctionImplementation } from "../types";
import { randomNumber } from "../number/symbolic";
import { tuple } from "@deaven/tuple";
import { ESObject } from "../Object";
import { hasInstanceSymbol } from "../Object/wellKnownSymbols";
import { markUnsupportedBoundaryObject } from "../execution-context/analysis-failure";

const random: FunctionImplementation = function*(_self, _args, execContext) {
  return tuple(randomNumber(), execContext);
};

const mathObject = markUnsupportedBoundaryObject(Object.assign(ESObject(undefined, "unmodeled"), {
  properties: {
    PI: ESNumber(Math.PI),
    E: ESNumber(Math.E),
    abs: absMethod(),
    pow: powMethod(),
    min: extremaMethod("min"),
    max: extremaMethod("max"),
    floor: Object.assign(ESBuiltinFunction(floor), { unknownProperties: "Math.floor function API", modeledInheritedProperties: ["call"] }),
    random: Object.assign(ESBuiltinFunction(random), { unknownProperties: "Math.random function API", modeledInheritedProperties: ["call"] }),
    round: Object.assign(ESBuiltinFunction(round), { unknownProperties: "Math.round function API", modeledInheritedProperties: ["call"] })
  },
  modeledPrototype: true,
  knownAbsentOwnSymbols: [hasInstanceSymbol],
  unknownProperties: "Math API",
  unmodeledPropertyWrites: ["PI", "E"],
  modeledInheritedProperties: ["valueOf", "hasOwnProperty", "toString"]
}));

export { mathObject as Math };
