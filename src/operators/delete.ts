import { ESBoolean } from "../boolean/ESBoolean";
import { createError } from "../error/Error";
import { UnsupportedAnalysisError } from "../execution-context/analysis-failure";
import { BranchResult, evaluateBranches } from "../execution-context/branches";
import { TExecutionContext } from "../execution-context/ExecutionContext";
import { assertModeledOwnAbsence, dataAttributes, ownPropertyPresence, removeProperty } from "../execution-context/Heap";
import { isESObject } from "../Object";
import { ESString } from "../string/String";
import { Any, ThrownValue } from "../types";

// Ordinary [[Delete]] inspects only the own descriptor. Never read the
// property's value or follow its prototype, even when the key is absent.
// https://tc39.es/ecma262/2025/multipage/ordinary-and-exotic-objects-behaviours.html#sec-ordinarydelete
export function deleteMember(object: Any, key: string, context: TExecutionContext): BranchResult {
  if (!isESObject(object) || object.ownPropertyModel !== "enumerable-data" || !object.properties ||
      object.unknownProperties || object.propertyAccess || object.unmodeledOwnPropertyInspection ||
      object.unmodeledPrototype || object.unmodeledPropertyReads || object.unmodeledPropertyWrites ||
      object.hostSlots || object.wellKnownSymbols) {
    throw new UnsupportedAnalysisError("Member delete requires an ordinary data target");
  }
  return evaluateBranches(ownPropertyPresence(object, key, context), context, present => {
    if (key === "stack" && present.value.formattingStack === object) {
      throw new UnsupportedAnalysisError("Stack deletion while formatting");
    }
    const attributes = dataAttributes(object, present);
    const descriptor = attributes && attributes.get(key);
    return evaluateBranches(descriptor ? descriptor.configurable : ESBoolean(true), present,
      allowed => [ESBoolean(true), removeProperty(object, key, allowed)],
      denied => denied.value.strict
        ? [ThrownValue(createError("TypeError", ESString())), denied]
        : [ESBoolean(false), denied]);
  }, absent => {
    assertModeledOwnAbsence(object, key);
    return [ESBoolean(true), absent];
  });
}
