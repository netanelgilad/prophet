import { withValue } from "../conversion/toString";
import { createError } from "../error/Error";
import { markUnsupportedBoundaryObject, UnsupportedAnalysisError } from "../execution-context/analysis-failure";
import { ESBuiltinFunction } from "../Function/Function";
import { ESObject } from "../Object";
import { ESString } from "../string/String";
import { ESNumber, isESBoolean, isESNull, isESNumber, isESString, isUndefined, ThrownValue } from "../types";
import { ordinaryPrototype } from "./setPrototypeOf";
import { registerSymbol, symbolDescription } from "./symbol-value";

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
  const make=(description:string)=>{
    const value=markUnsupportedBoundaryObject({
      type:"symbol",description,properties:{},prototype,
      unknownProperties:"Symbol primitive API",modeledInheritedProperties:["toString"],
      unmodeledOwnPropertyInspection:"Symbol primitive descriptors", unmodeledPropertyWrites:["toString"]
    });
    registerSymbol(value,description);
    return value;
  };
  const ctor=markUnsupportedBoundaryObject(Object.assign(ESBuiltinFunction(function*(){
    throw new UnsupportedAnalysisError("Symbol creation is not yet supported");
  }),{
    unknownProperties:"Symbol API", unmodeledOwnPropertyInspection:"Symbol descriptors",
    unmodeledPropertyWrites:["iterator","toStringTag","prototype"]
  }));
  Object.assign(ctor.properties,{prototype,iterator:make("Symbol.iterator"),toStringTag:make("Symbol.toStringTag")});
  Object.assign(prototype.properties,{constructor:ctor,toString:method});
  return { ctor, make };
}
