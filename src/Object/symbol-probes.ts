import { classifiedMethod } from "../conversion/classifiedNumber";
import { bindNormal } from "../evaluate";
import { BranchResult, evaluateBranches } from "../execution-context/branches";
import { TExecutionContext } from "../execution-context/ExecutionContext";
import { opaqueReference } from "../execution-context/opaque-reference";
import { choiceOf } from "../symbolic";
import { readSymbolProtocol } from "./symbol-protocol";
import { hasInstanceSymbol, toPrimitiveSymbol } from "./wellKnownSymbols";
import { ordinaryStringHint, toString, withValue } from "../conversion/toString";
import { createError } from "../error/Error";
import { ExecutionBudgetError, markUnsupportedBoundaryObject, UnsupportedAnalysisError } from "../execution-context/analysis-failure";
import { ESBuiltinFunction } from "../Function/Function";
import { ESObject } from "../Object";
import { ESString } from "../string/String";
import { Any, Undefined, ESNumber, isESBoolean, isESNull, isESNumber, isESString, isUndefined, ThrownValue } from "../types";
import { checkCreationChain } from "./prototype";
import { ordinaryPrototype } from "./setPrototypeOf";
import { iteratorKeys, registerSymbol, symbolDescription } from "./symbol-value";

function unsupported(detail: string): never {
  throw new UnsupportedAnalysisError("Symbol " + detail);
}

function descriptionString(input: Any, context: TExecutionContext): BranchResult {
  if (isUndefined(input)) return [Undefined, context];
  if (!ordinaryPrototype(input)) {
    if (!isESString(input) && !isESNumber(input) && !isESBoolean(input) &&
        !isESNull(input) && symbolDescription(input) === undefined) {
      return unsupported("requires a classified primitive or ordinary description");
    }
    return toString(input, context);
  }
  // A known string key list cannot exclude an inherited @@toPrimitive.
  checkCreationChain(input, context, false, "Symbol");
  return bindNormal(readSymbolProtocol(input, toPrimitiveSymbol, context, "Symbol"), (method, after) =>
    withValue(method, after, (hook, ready) => {
      if (!isUndefined(hook) && !isESNull(hook)) return unsupported("custom primitive conversion");
      // undefined returned by a hook converts to "undefined", unlike a
      // directly omitted description.
      return ordinaryStringHint(input, ready, toString, 0, classifiedMethod("Symbol", unsupported));
    }));
}

let depth = 0;
export function createSymbolRealm() {
  const prototype=markUnsupportedBoundaryObject(Object.assign(ESObject(undefined,"unmodeled"),{
    unknownProperties:"Symbol prototype API", unmodeledOwnPropertyInspection:"Symbol prototype descriptors",
    unmodeledPropertyWrites:["constructor","toString"]
  }));
  const method=markUnsupportedBoundaryObject(Object.assign(ESBuiltinFunction(function*(self,_args,context){
    return withValue(self,context,(value,branch)=>{
      const description=symbolDescription(value);
      if(description!==undefined)return [ESString("Symbol("+description+")"),branch];
      if(value===prototype || isUndefined(value) || isESNull(value) || isESBoolean(value) ||
          isESString(value) || isESNumber(value) || ordinaryPrototype(value)){
        return [ThrownValue(createError("TypeError",ESString())),branch];
      }
      throw new UnsupportedAnalysisError("Unclassified Symbol.prototype.toString receiver");
    });
  }),{
    unknownProperties:"Symbol.prototype.toString API", modeledInheritedProperties:["call","apply","prototype"],
    unmodeledPropertyWrites:["name","length","call","apply","prototype"],
    unmodeledOwnPropertyInspection:"Symbol.prototype.toString descriptors"
  }));
  Object.assign(method.properties,{name:ESString("toString"),length:ESNumber(0)});
  const make=(description?:string)=>{
    const value=markUnsupportedBoundaryObject({
      type:"symbol",description,properties:{},prototype,
      unknownProperties:"Symbol primitive API",modeledInheritedProperties:["toString"],
      unmodeledOwnPropertyInspection:"Symbol primitive descriptors", unmodeledPropertyWrites:["toString"]
    });
    // Rendering both the empty string and an absent description produces
    // Symbol(). The guest identity keeps the original description separately.
    // Only fresh and well-known symbols are created here.
    registerSymbol(value,description === undefined ? "" : description,true);
    return value;
  };
  const ctor=opaqueReference(markUnsupportedBoundaryObject(Object.assign(ESBuiltinFunction(function*(_self,args,context){
    if (depth >= 16) throw new ExecutionBudgetError("Symbol exceeds 16 nested conversions");
    depth++;
    try {
      let remaining = 256;
      function create(input: Any, branch: TExecutionContext, level: number): BranchResult {
        if (--remaining < 0 || level > 16) throw new ExecutionBudgetError("Symbol exceeds description choice budget");
        const choice = choiceOf(input);
        if (choice) return evaluateBranches(choice.condition, branch,
          yes => create(choice.consequent, yes, level + 1),
          no => create(choice.alternate, no, level + 1));
        return bindNormal(descriptionString(input, branch), (description, after) =>
          withValue(description, after, (text, ready) => {
            if (isUndefined(text)) return [make(), ready];
            if (!isESString(text) || typeof text.value !== "string") return unsupported("requires a concrete description");
            return [make(text.value), ready];
          }));
      }
      return create(args[0] || Undefined, context, 0);
    } finally {
      depth--;
    }
  }),{
    unknownProperties:"Symbol API", unmodeledOwnPropertyInspection:"Symbol descriptors",
    modeledPrototype:true, knownAbsentOwnSymbols:[hasInstanceSymbol], modeledInheritedProperties:["call","apply"],
    unmodeledPropertyWrites:["iterator","toStringTag","prototype","call","apply"]
  })));
  const iterator=make("Symbol.iterator");
  iteratorKeys.add(iterator);
  Object.assign(ctor.properties,{prototype,iterator,toStringTag:make("Symbol.toStringTag")});
  Object.assign(prototype.properties,{constructor:ctor,toString:method});
  return { ctor, make };
}
