import { FunctionImplementation, ESNumber, TESNumber, Undefined } from "../types";
import { toNumber } from "../conversion/toNumber";
import { finiteInterval } from "../symbolic/arithmetic";
import { withValue } from "../conversion/toString";
import { bindNormal } from "../evaluate";
import { UnsupportedAnalysisError } from "../execution-context/analysis-failure";

// Apply ToNumber through the VM before rounding; coercion calls and abrupt
// completion stay in the same state graph. Open numeric rounding is a gap.
export const floor: FunctionImplementation = function*(_self, args, context) {
  return bindNormal(toNumber(args.length ? args[0] : Undefined, context), (converted, after) =>
    withValue(converted, after, (number, ready) => {
      const operand = number as TESNumber;
      if (typeof operand.value === "number") return [ESNumber(Math.floor(operand.value)), ready];
      const bounds = finiteInterval(operand, ready.value.knowledge);
      if (!bounds) {
        throw new UnsupportedAnalysisError("Math.floor open symbolic Number rounding is not yet supported");
      }
      // Floor is monotone on finite doubles. Keep the computation even for
      // a singleton interval: a zero bound alone does not specify its sign.
      const result: TESNumber = {
        ...ESNumber(), expression: { kind: "unary", operator: "Math.floor", operand }
      };
      result.knowledge = [
        { kind: "integer", subject: result },
        { kind: "order", left: ESNumber(Math.floor(bounds.lower)), right: result, strict: false },
        { kind: "order", left: result, right: ESNumber(Math.floor(bounds.upper)), strict: false },
        { kind: "order", left: result, right: operand, strict: false }
      ];
      return [result, ready];
    }));
};
