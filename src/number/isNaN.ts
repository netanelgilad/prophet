import { ESBoolean } from "../boolean/ESBoolean";
import { isObjectValue } from "../conversion/toString";
import { ExecutionBudgetError, markUnsupportedBoundaryObject, UnsupportedAnalysisError } from "../execution-context/analysis-failure";
import { BranchResult, evaluateBranches } from "../execution-context/branches";
import { TExecutionContext } from "../execution-context/ExecutionContext";
import { ESBuiltinFunction } from "../Function/Function";
import { symbolDescription } from "../Object/symbol-value";
import { ESString } from "../string/String";
import { choiceOf, negate, notNaN, strictEquality } from "../symbolic";
import { Any, ESNumber, isESBoolean, isESNull, isESNumber, isESString, isUndefined, Undefined } from "../types";

// Number.isNaN never converts its argument. For an open Number the test is
// exactly the negation of self-equality, so existing comparison facts refine
// it in either direction without allocating an unrelated unknown Boolean.
export function createNumberIsNaN() {
  const method = ESBuiltinFunction(function*(_self, args, context) {
    let remaining = 256;
    function inspect(value: Any, branch: TExecutionContext, depth: number): BranchResult {
      if (--remaining < 0 || depth > 16) throw new ExecutionBudgetError("Number.isNaN exceeds finite choice budget");
      // A uniform non-number or a known bound suffices even when the value
      // carries a deep selection tree. Split only when the test needs it.
      if (isUndefined(value) || isESNull(value) || isESBoolean(value) || isESString(value) ||
          isObjectValue(value) || symbolDescription(value) !== undefined ||
          (isESNumber(value) && notNaN(value, branch.value.knowledge))) {
        return [ESBoolean(false), branch];
      }
      const choice = choiceOf(value);
      if (choice) return evaluateBranches(choice.condition, branch,
        yes => inspect(choice.consequent, yes, depth + 1),
        no => inspect(choice.alternate, no, depth + 1));
      if (isESNumber(value)) {
        const facts = branch.value.knowledge;
        return [negate(strictEquality(value, value, facts), facts), branch];
      }
      throw new UnsupportedAnalysisError("Number.isNaN requires a classified value");
    }
    return inspect(args[0] || Undefined, context, 0);
  });
  Object.assign(method.properties, { name: ESString("isNaN"), length: ESNumber(1) });
  return markUnsupportedBoundaryObject(Object.assign(method, {
    unknownProperties: "Number.isNaN metadata",
    modeledInheritedProperties: ["call", "apply", "prototype"],
    unmodeledPropertyWrites: ["name", "length", "call", "apply", "prototype"],
    unmodeledOwnPropertyInspection: "Number.isNaN descriptors"
  }));
}
