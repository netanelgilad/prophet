import { FunctionImplementation, ESNumber, TESNumber, Undefined } from "../types";
import { toNumber } from "../conversion/toNumber";
import { withValue } from "../conversion/toString";
import { bindNormal } from "../evaluate";
import { UnsupportedAnalysisError } from "../execution-context/analysis-failure";

// Number-hint conversion stays in the VM, including effects and alternatives.
// Native primitive rounding is only used after the numeric value is fully known;
// unlike floor(x + 0.5), it preserves negative zero and neighboring half values.
export const round: FunctionImplementation = function*(_self, args, context) {
  return bindNormal(toNumber(args.length ? args[0] : Undefined, context), (converted, after) =>
    withValue(converted, after, (number, ready) => {
      const value = (number as TESNumber).value;
      if (typeof value !== "number") {
        throw new UnsupportedAnalysisError("Math.round open symbolic Number rounding is not yet supported");
      }
      return [ESNumber(Math.round(value)), ready];
    }));
};
