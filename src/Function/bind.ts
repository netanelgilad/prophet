import { markUnsupportedBoundaryObject, UnsupportedAnalysisError } from "../execution-context/analysis-failure";
import { withValue } from "../conversion/toString";
import { invoke } from "../ASTResolvers";
import { Any, ESNumber, isESString, FunctionBinding, WithProperties, ThrownValue, Undefined } from "../types";
import { ESString } from "../string/String";
import { createError } from "../error/Error";
import { choiceOf, resolveBoolean } from "../symbolic";
import { BranchResult, evaluateBranches } from "../execution-context/branches";
import { TExecutionContext } from "../execution-context/ExecutionContext";
import { prototypeOf } from "../Object/prototype";
import { getFunctionPrototype } from "./prototype";
import { getProperties, ownPropertyPresence } from "../execution-context/Heap";

function bind(self: Any, args: Any[], context: TExecutionContext): BranchResult {
  const choice = choiceOf(self);
  if (choice) return evaluateBranches(choice.condition, context,
    branch => bind(choice.consequent, args, branch),
    branch => bind(choice.alternate, args, branch));
  if (!(self as FunctionBinding).function) {
    return [ThrownValue(createError("TypeError", ESString("Function.prototype.bind requires a callable receiver"))), context];
  }
  return withValue(prototypeOf(self, context), context, (parent, branch) =>
    bindSelected(self, parent, args, branch));
}

function bindSelected(self: Any, parent: Any, args: Any[], context: TExecutionContext): BranchResult {
  const model = self as WithProperties;
  if (model.propertyAccess || model.unmodeledPrototype || parent !== getFunctionPrototype()) {
    throw new UnsupportedAnalysisError("Function.prototype.bind custom metadata or prototype lookup is not yet supported");
  }
  const receiver = args.length ? args[0] : Undefined;
  const partial = args.slice(1);
  // Bound length is max(target.length - bound argument count, 0). Admit only
  // a current concrete own length.
  const properties = getProperties(model, context);
  const length = properties.length;
  if (!length || (length as { type: string }).type !== "number" ||
      typeof (length as { value?: unknown }).value !== "number") {
    throw new UnsupportedAnalysisError("Function.prototype.bind target length is not yet supported");
  }
  const rawLength = (length as { value: number }).value;
  const boundLength = Math.max((Number.isNaN(rawLength) ? 0 : Math.trunc(rawLength)) - partial.length, 0);
  // Only propagate a known own name. Missing metadata on a partial host
  // function is not evidence that its name is the empty string.
  const name = properties.name;
  const knownName = name && resolveBoolean(ownPropertyPresence(model, "name", context), context.value.knowledge) === true &&
    !(model.unmodeledPropertyReads && model.unmodeledPropertyReads.includes("name")) &&
    isESString(name) && typeof name.value === "string" ? ESString("bound " + name.value) : undefined;
  // Calling the bound value forwards through ordinary invocation, preserving
  // receiver handling and completions exactly like Function.prototype.call.
  const bound = markUnsupportedBoundaryObject({
    type: "function",
    nonConstructible: false,
    unmodeledConstruct: "Bound function construction is not yet supported",
    properties: { length: ESNumber(boundLength), ...(knownName && { name: knownName }) },
    unknownProperties: "Bound function metadata",
    modeledInheritedProperties: ["apply", "call", "bind"],
    unmodeledPropertyReads: knownName ? ["caller", "arguments"] : ["name", "caller", "arguments"],
    unmodeledPropertyWrites: ["name", "length", "caller", "arguments", "bind"],
    unmodeledOwnPropertyInspection: "Bound function descriptors",
    function: {
      implementation: function*(_self: Any, callArgs: Any[], callContext: TExecutionContext) {
        return invoke(self, partial.concat(callArgs), callContext, receiver);
      }
    }
  });
  return [bound, context];
}

// After selecting and checking its callable receiver, this built-in captures
// the receiver/partial arguments into a concrete bound function identity.
export const functionBind: FunctionBinding & { type: "function"; nonConstructible: boolean } = markUnsupportedBoundaryObject({
  type: "function",
  nonConstructible: true,
  properties: { length: ESNumber(1) },
  unknownProperties: "Function.prototype.bind metadata",
  modeledInheritedProperties: ["apply", "call"],
  unmodeledPropertyWrites: ["length", "name"],
  unmodeledOwnPropertyInspection: "Function.prototype.bind descriptors",
  function: {
    implementation: function*(self: Any, args, context) {
      return bind(self, args, context);
    }
  }
});
