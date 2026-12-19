import { classifiedMethod } from "../conversion/classifiedNumber";
import { ordinaryNumberHint } from "../conversion/toNumber";
import { withValue } from "../conversion/toString";
import { createError } from "../error/Error";
import { bindNormal } from "../evaluate";
import { ExecutionBudgetError, markUnsupportedBoundaryObject, UnsupportedAnalysisError } from "../execution-context/analysis-failure";
import { BranchResult } from "../execution-context/branches";
import { TExecutionContext } from "../execution-context/ExecutionContext";
import { opaqueReference } from "../execution-context/opaque-reference";
import { boxedPrimitive } from "../Function/boxing";
import { ESBuiltinFunction, ESFunction } from "../Function/Function";
import { ordinaryPrototype } from "../Object/setPrototypeOf";
import { readSymbolProtocol } from "../Object/symbol-protocol";
import { toPrimitiveSymbol } from "../Object/wellKnownSymbols";
import { ESString } from "../string/String";
import { Any, ESNumber, isESBoolean, isESNull, isESNumber, isESString, isUndefined, ThrownValue, Undefined, WithProperties } from "../types";

function unsupported(detail: string): never {
  throw new UnsupportedAnalysisError("BigInt " + detail);
}

function typeError(context: TExecutionContext): BranchResult {
  return [ThrownValue(createError("TypeError", ESString())), context];
}

// BigInt uses the number hint, not ToNumber. In particular neither a string
// nor an integral Number can stand in for the resulting BigInt primitive.
function finish(value: Any, context: TExecutionContext): BranchResult {
  if (isUndefined(value) || isESNull(value)) return typeError(context);
  if (isESNumber(value) && typeof value.value === "number" && !Number.isInteger(value.value)) {
    return [ThrownValue(createError("RangeError", ESString())), context];
  }
  return unsupported("primitive conversion is not modeled");
}

let depth = 0;
function convert(value: Any, context: TExecutionContext): BranchResult {
  if (depth >= 16) throw new ExecutionBudgetError("BigInt exceeds 16 nested conversions");
  depth++;
  try {
    return withValue(value, context, (input, branch) => {
      if (!ordinaryPrototype(input)) return finish(input, branch);
      return bindNormal(readSymbolProtocol(input, toPrimitiveSymbol, branch, "BigInt"), (method, after) =>
        withValue(method, after, (hook, ready) => {
          if (!isUndefined(hook) && !isESNull(hook)) return unsupported("custom primitive conversion");
          return ordinaryNumberHint(input, ready, finish, 0, classifiedMethod("BigInt", unsupported));
        }));
    });
  } finally {
    depth--;
  }
}

function metadata(fn: WithProperties, name: string, length: number) {
  Object.assign(fn.properties, {name:ESString(name), length:ESNumber(length)});
  return opaqueReference(markUnsupportedBoundaryObject(Object.assign(fn, {
    unknownProperties: "BigInt " + name + " API",
    modeledInheritedProperties: ["call", "apply"],
    unmodeledPropertyWrites: ["name", "length", "prototype", "call", "apply"],
    unmodeledOwnPropertyInspection: "BigInt " + name + " descriptors"
  })));
}

export function createBigIntConstructor() {
  const ctor = ESFunction(function*(_self, args, context) {
    return convert(args[0] || Undefined, context);
  });
  // NewTarget is checked before argument conversion, after evaluating args.
  Object.assign(ctor, { construct: (_args: Any[], context: TExecutionContext) => typeError(context) });
  const prototype = ctor.properties.prototype;
  const valueOf = ESBuiltinFunction(function*(self, _args, context) {
    return withValue(self, context, (receiver, branch) => {
      // BigInt.prototype itself has no [[BigIntData]] slot.
      if (receiver === prototype || receiver === ctor || receiver === valueOf || ordinaryPrototype(receiver) ||
          isUndefined(receiver) || isESNull(receiver) || isESNumber(receiver) ||
          isESString(receiver) || isESBoolean(receiver) || boxedPrimitive(receiver)) return typeError(branch);
      return unsupported("valueOf receiver internal slots are unknown");
    });
  });
  Object.assign(prototype.properties, { valueOf: metadata(valueOf, "valueOf", 0) });
  opaqueReference(markUnsupportedBoundaryObject(Object.assign(prototype, {
    unknownProperties: "BigInt.prototype API",
    unmodeledPropertyWrites: ["valueOf", "constructor"],
    unmodeledOwnPropertyInspection: "BigInt.prototype descriptors"
  })));
  return metadata(ctor, "BigInt", 1);
}
