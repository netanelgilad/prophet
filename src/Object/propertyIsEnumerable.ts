import { ESBoolean } from "../boolean/ESBoolean";
import { withValue } from "../conversion/toString";
import { bindNormal } from "../evaluate";
import { ExecutionBudgetError, markUnsupportedBoundaryObject, UnsupportedAnalysisError } from "../execution-context/analysis-failure";
import { ESBuiltinFunction } from "../Function/Function";
import { isESObject } from "../Object";
import { propertyKey } from "../operators/hasProperty";
import { ESString } from "../string/String";
import { ESNumber, isUndefined, Undefined } from "../types";
import { getOwnPropertyDescriptor } from "./getOwnPropertyDescriptor";

let active = 0;
export function createPropertyIsEnumerable() {
  const method = ESBuiltinFunction(function*(receiver, args, context) {
    if (active >= 16) throw new ExecutionBudgetError("propertyIsEnumerable exceeds 16 nested calls");
    active++;
    try {
      // ToPropertyKey precedes ToObject here. Forward the already-converted
      // key so user conversion runs once and descriptor getters never run.
      return bindNormal(propertyKey(args[0] || Undefined, context, "propertyIsEnumerable"), (key, after) =>
        bindNormal(getOwnPropertyDescriptor([receiver, key], after), (descriptor, ready) =>
          withValue(descriptor, ready, (value, branch) => {
            if (isUndefined(value)) return [ESBoolean(false), branch];
            if (!isESObject(value)) throw new UnsupportedAnalysisError("Expected a modeled descriptor");
            return [value.properties.enumerable, branch];
          })));
    } finally {
      active--;
    }
  });
  Object.assign(method.properties, { name:ESString("propertyIsEnumerable"), length:ESNumber(1) });
  return markUnsupportedBoundaryObject(Object.assign(method, {
    unknownProperties:"propertyIsEnumerable metadata", modeledInheritedProperties:["call","apply","prototype"],
    unmodeledPropertyWrites:["name","length","call","apply","prototype"],
    unmodeledOwnPropertyInspection:"propertyIsEnumerable descriptors"
  }));
}
