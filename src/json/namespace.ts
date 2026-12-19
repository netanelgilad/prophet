import { withValue } from "../conversion/toString";
import { createError } from "../error/Error";
import { ExecutionBudgetError, markUnsupportedBoundaryObject, UnsupportedAnalysisError } from "../execution-context/analysis-failure";
import { opaqueReference } from "../execution-context/opaque-reference";
import { ESBuiltinFunction } from "../Function/Function";
import { ESObject } from "../Object";
import { ESString } from "../string/String";
import { Any, ESNumber, isESString, isUndefined, ThrownValue, Undefined } from "../types";
import { parseJSONText } from "./data";

export function createJSONNamespace() {
  const parse = ESBuiltinFunction(function*(_self, args, context) {
    return withValue(args[0] || Undefined, context, (input, branch) => {
      if (!isESString(input) || typeof input.value !== "string") {
        throw new UnsupportedAnalysisError("JSON.parse requires known string input");
      }
      if (input.value.length > 65536) throw new ExecutionBudgetError("JSON.parse exceeds 65536 UTF-16 code units");
      let result: Any;
      try {
        result = parseJSONText(input.value, 128);
      } catch (error) {
        if (!(error instanceof SyntaxError)) throw error;
        return [ThrownValue(createError("SyntaxError", ESString())), branch];
      }
      return withValue(args[1] || Undefined, branch, (reviver, ready) => {
        if (!isUndefined(reviver)) throw new UnsupportedAnalysisError("JSON.parse reviver");
        return [result, ready];
      });
    });
  });
  Object.assign(parse.properties, {name: ESString("parse"), length: ESNumber(2)});
  opaqueReference(markUnsupportedBoundaryObject(Object.assign(parse, {
    modeledPrototype: true, unknownProperties: "JSON.parse metadata",
    modeledInheritedProperties: ["call", "apply", "prototype"],
    unmodeledPropertyWrites: ["name", "length", "call", "apply", "prototype"],
    unmodeledOwnPropertyInspection: "JSON.parse descriptors"
  })));
  return opaqueReference(markUnsupportedBoundaryObject(Object.assign(ESObject({parse}, "unmodeled"), {
    modeledPrototype: true, unknownProperties: "JSON API",
    unmodeledPropertyWrites: ["parse"], unmodeledOwnPropertyInspection: "JSON descriptors"
  })));
}
