import { symbolDescription } from "../Object/symbol-value";
import { markUnsupportedBoundaryObject, UnsupportedAnalysisError } from "../execution-context/analysis-failure";
import {
  TESBoolean,
  Any,
  ValueIdentifier,
  isESBoolean,
  isESNumber,
  isESNull,
  isUndefined,
  isESString,
  Undefined
} from "../types";
import { isESObject, TESObject } from "../Object";
import { sloppyBoxPrototypes } from "../Function/boxing";
import { ESFunction, isESFunction } from "../Function/Function";
import { TExecutionContext } from "../execution-context/ExecutionContext";
import { unimplemented } from "@deaven/unimplemented";
import { assume, choiceOf, Knowledge, resolveBoolean, selectValue } from "../symbolic";

export function ESBoolean(value?: boolean): TESBoolean {
  return {
    type: "boolean",
    id: ValueIdentifier(),
    properties: {},
    value
  };
}

export function coerceToBoolean(val: Any, knowledge: Knowledge = []): TESBoolean {
  if (isESBoolean(val)) {
    const resolved = resolveBoolean(val, knowledge);
    return resolved === undefined ? val : ESBoolean(resolved);
  }

  const choice = choiceOf(val);
  if (choice) {
    const resolved = resolveBoolean(choice.condition, knowledge);
    if (resolved !== undefined) {
      return coerceToBoolean(resolved ? choice.consequent : choice.alternate,
        assume(knowledge, choice.condition, resolved));
    }
    return selectValue(choice.condition,
      coerceToBoolean(choice.consequent, assume(knowledge, choice.condition, true)),
      coerceToBoolean(choice.alternate, assume(knowledge, choice.condition, false)), knowledge) as TESBoolean;
  }

  if (isESNumber(val)) {
    return typeof val.value === "number"
      ? ESBoolean(Boolean(val.value))
      : { ...ESBoolean(), expression: { kind: "truthy", operand: val } };
  }

  if (symbolDescription(val) !== undefined) return ESBoolean(true);
  if ((val as {type:string}).type === "symbol") throw new UnsupportedAnalysisError("Unclassified symbol truthiness");
  if (isESNull(val) || isUndefined(val)) {
    return ESBoolean(false);
  }

  if (isESString(val)) {
    const length = val.properties.length.value;
    if (typeof length === "number") return ESBoolean(length !== 0);
    return typeof val.value === "string"
      ? val.value === ""
        ? ESBoolean(false)
        : ESBoolean(true)
      : { ...ESBoolean(), expression: { kind: "truthy", operand: val } };
  }

  if (isESObject(val)) {
    return ESBoolean(true);
  }

  if ((val as { type?: string }).type === "array") return ESBoolean(true);

  if (isESFunction(val)) {
    return ESBoolean(true);
  }

  return unimplemented();
}

export const ESBooleanConstructor = Object.assign(ESFunction(function*(
  _self: Any,
  args: Any[],
  execContext
) {
  return [coerceToBoolean(args[0] || Undefined, execContext.value.knowledge), execContext] as [
    Any,
    TExecutionContext
  ];
}), { unmodeledConstruct: "Boolean wrapper construction is not yet supported" });

// Preserve the constructor alias without pretending this ordinary placeholder
// models every Boolean method. valueOf recognizes the intrinsic by identity.
Object.assign(ESBooleanConstructor.properties.prototype, { unknownProperties: "Boolean prototype API" });
markUnsupportedBoundaryObject(ESBooleanConstructor.properties.prototype);

// The original intrinsic prototype boxes sloppy primitive receivers (ToObject).
sloppyBoxPrototypes.boolean = ESBooleanConstructor.properties.prototype as TESObject;
