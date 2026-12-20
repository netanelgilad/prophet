import { classifiedMethod } from "../conversion/classifiedNumber";
import { ordinaryNumberHint, toNumber } from "../conversion/toNumber";
import { createError } from "../error/Error";
import { bindNormal } from "../evaluate";
import { ExecutionBudgetError, markUnsupportedBoundaryObject, UnsupportedAnalysisError } from "../execution-context/analysis-failure";
import { BranchResult, evaluateBranches } from "../execution-context/branches";
import { TExecutionContext } from "../execution-context/ExecutionContext";
import { isOpaqueReference } from "../execution-context/opaque-reference";
import { boxedPrimitive } from "../Function/boxing";
import { functionDefinition } from "../Function/definition";
import { ESBuiltinFunction } from "../Function/Function";
import { registerOrdinaryNames } from "../Object/ordinary-names";
import { checkCreationChain } from "../Object/prototype";
import { ordinaryPrototype } from "../Object/setPrototypeOf";
import { readSymbolProtocol } from "../Object/symbol-protocol";
import { symbolDescription } from "../Object/symbol-value";
import { matchSymbol, replaceSymbol, toPrimitiveSymbol } from "../Object/wellKnownSymbols";
import { ESString } from "../string/String";
import { choiceOf, numberBounds } from "../symbolic";
import { Any, ESNumber, isArray, isESBoolean, isESNull, isESNumber, isESString, isUndefined,
  TESNumber, ThrownValue, Undefined, WithProperties } from "../types";

const operation = "Number.prototype.toString";
function unsupported(detail: string): never {
  throw new UnsupportedAnalysisError(operation + " " + detail);
}

function render(number: TESNumber, radix: Any, context: TExecutionContext): BranchResult {
  if (!isESNumber(radix) || typeof radix.value !== "number") return unsupported("open radix");
  const base = Math.trunc(radix.value);
  if (!(base >= 2 && base <= 36)) {
    return [ThrownValue(createError("RangeError", ESString("toString() radix argument must be between 2 and 36"))), context];
  }
  const value = number.value;
  if (typeof value !== "number") {
    // Nonnegative integers below the radix always occupy one UTF-16 unit,
    // including -0. Keep the operand, since two such digits need not agree.
    const { lower, upper } = numberBounds(number, context.value.knowledge);
    if (!number.knowledge || !number.knowledge.some(f => f.kind === "integer" && f.subject === number) ||
        !lower || !upper || lower.value < 0 || upper.value >= base || lower.value > upper.value) {
      return unsupported("open number");
    }
    const digit = ESString();
    digit.expression = { kind: "binary", operator: operation, left: number, right: ESNumber(base) };
    digit.properties.length = ESNumber(1);
    return [digit, context];
  }
  // Nondecimal rounding for large and fractional inputs can depend on the
  // engine. Delegate only the concrete, admitted primitive rendering.
  if (base !== 10 && Number.isFinite(value) && !Number.isSafeInteger(value)) {
    return unsupported("nondecimal formatting requires a safe integer or nonfinite value");
  }
  return [ESString(value.toString(base)), context];
}

let active = 0;
export function installNumberToString(prototype: WithProperties) {
  const method = ESBuiltinFunction(function*(self, args, context) {
    if (active >= 16) throw new ExecutionBudgetError(operation + " exceeds 16 nested calls");
    active++;
    try {
      let remaining = 256;
      function visit(value: Any, branch: TExecutionContext, depth: number,
        next: (leaf: Any, ready: TExecutionContext, level: number) => BranchResult): BranchResult {
        if (--remaining < 0 || depth > 16) throw new ExecutionBudgetError(operation + " exceeds finite choice budget");
        const choice = choiceOf(value);
        if (choice) return evaluateBranches(choice.condition, branch,
          yes => visit(choice.consequent, yes, depth + 1, next),
          no => visit(choice.alternate, no, depth + 1, next));
        return next(value, branch, depth);
      }
      function convert(number: TESNumber, branch: TExecutionContext, depth: number): BranchResult {
        function primitive(input: Any, ready: TExecutionContext): BranchResult {
          if (symbolDescription(input) !== undefined) {
            return [ThrownValue(createError("TypeError", ESString("Cannot convert a Symbol value to a number"))), ready];
          }
          if (!(isESNumber(input) || isESBoolean(input) || isESString(input) || isESNull(input) || isUndefined(input))) {
            return unsupported("unclassified radix");
          }
          return bindNormal(toNumber(input, ready), (radix, after) =>
            visit(radix, after, depth, (leaf, final) => render(number, leaf, final)));
        }
        return visit(args[0] || Undefined, branch, depth, (arg, after) => {
          // Only the original argument defaults. A valueOf returning
          // undefined instead converts to NaN and fails the range check.
          if (isUndefined(arg)) return render(number, ESNumber(10), after);
          if (!ordinaryPrototype(arg)) return primitive(arg, after);
          checkCreationChain(arg, after, false, operation);
          return bindNormal(readSymbolProtocol(arg, toPrimitiveSymbol, after, operation), (hook, ready) => {
            if (!isUndefined(hook) && !isESNull(hook)) return unsupported("custom primitive conversion");
            return ordinaryNumberHint(arg, ready, primitive, 0, classifiedMethod(operation, unsupported));
          });
        });
      }
      return visit(self, context, 0, (receiver, branch, depth) => {
        if (isESNumber(receiver)) return convert(receiver, branch, depth);
        if (receiver === prototype) return convert(ESNumber(0), branch, depth);
        const slot = boxedPrimitive(receiver);
        if (slot && isESNumber(slot)) return visit(slot, branch, depth, (leaf, ready, level) =>
          isESNumber(leaf) ? convert(leaf, ready, level) : unsupported("unclassified boxed receiver"));
        if (slot || isESNull(receiver) || isUndefined(receiver) || isESString(receiver) || isESBoolean(receiver) ||
            symbolDescription(receiver) !== undefined || (!isOpaqueReference(receiver) &&
              (ordinaryPrototype(receiver) || isArray(receiver) || functionDefinition(receiver)))) {
          return [ThrownValue(createError("TypeError", ESString("Number.prototype.toString requires that 'this' be a Number"))), branch];
        }
        return unsupported("unclassified receiver");
      });
    } finally {
      active--;
    }
  });
  Object.assign(method.properties, { name: ESString("toString"), length: ESNumber(1) });
  markUnsupportedBoundaryObject(Object.assign(method, {
    unknownProperties: operation + " metadata", modeledInheritedProperties: ["call", "apply", "prototype"],
    unmodeledPropertyWrites: ["name", "length", "call", "apply", "prototype"],
    unmodeledOwnPropertyInspection: operation + " descriptors"
  }));
  const reserved = new Set(["constructor", "valueOf", "toString", "toLocaleString", "toFixed",
    "toExponential", "toPrecision", "hasOwnProperty", "propertyIsEnumerable", "isPrototypeOf", "__proto__",
    "__defineGetter__", "__defineSetter__", "__lookupGetter__", "__lookupSetter__"]);
  registerOrdinaryNames(prototype, key => !reserved.has(key), false);
  Object.assign(prototype.properties, { toString: method });
  markUnsupportedBoundaryObject(Object.assign(prototype, {
    // Number.prototype has no own @@match or @@replace. Primitive patterns
    // still follow the current prototype chain before fallback.
    modeledPrototype: true, knownAbsentOwnSymbols: [matchSymbol, replaceSymbol],
    unknownProperties: "Number prototype API", unmodeledPropertyWrites: ["toString"]
  }));
}
