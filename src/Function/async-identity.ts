import { markUnsupportedBoundaryObject, UnsupportedAnalysisError } from "../execution-context/analysis-failure";
import { opaqueReference } from "../execution-context/opaque-reference";
import { getIteratorPrototype } from "../iterator";
import { ESObject } from "../Object";
import { hasInstanceSymbol } from "../Object/wellKnownSymbols";
import { ESString } from "../string/String";
import { ESNumber, WithProperties } from "../types";
import { ESBuiltinFunction, ESFunction, FunctionConstructor } from "./Function";
import { getFunctionPrototype } from "./prototype";

function protectIdentity<T extends WithProperties>(
  target: T, parent: WithProperties, label: string,
  modeledInheritedProperties: string[] = ["constructor", "prototype", "call", "apply"]
) {
  return opaqueReference(markUnsupportedBoundaryObject(Object.assign(target, {
    prototype: parent,
    modeledPrototype: true,
    knownAbsentOwnSymbols: [hasInstanceSymbol],
    unknownProperties: label + " API",
    modeledInheritedProperties,
    unmodeledPropertyWrites: ["name", "length", "constructor", "prototype", "call", "apply"],
    unmodeledOwnPropertyInspection: label + " descriptors"
  })));
}

// The intrinsic pair is shared like Function and Function.prototype. Its
// constructor inherits from Function itself. Its prototype is not callable.
function createIntrinsicPrototype(name: string) {
  const operation = "Dynamic " + name + " compilation";
  const ctor = ESFunction(function*() { throw new UnsupportedAnalysisError(operation); });
  Object.assign(ctor.properties, { name: ESString(name), length: ESNumber(1) });
  Object.assign(ctor, { unmodeledConstruct: operation });
  protectIdentity(ctor, FunctionConstructor, name);
  return protectIdentity(ctor.properties.prototype, getFunctionPrototype(), name + ".prototype");
}

let asyncPrototype: ReturnType<typeof createIntrinsicPrototype> | undefined;

// Only empty, parameterless expressions reach here. An ordinary definition
// would incorrectly permit synchronous invocation and ordinary summaries.
export function createEmptyAsyncFunction(name: string) {
  if (!asyncPrototype) asyncPrototype = createIntrinsicPrototype("AsyncFunction");
  const fn = ESBuiltinFunction(function*() {
    throw new UnsupportedAnalysisError("Async function invocation");
  });
  Object.assign(fn.properties, { name: ESString(name), length: ESNumber(0) });
  return protectIdentity(fn, asyncPrototype, "Async function");
}

const generators = new Map<string, { functionPrototype: WithProperties; generatorPrototype: WithProperties }>();

export function createEmptyGeneratorFunction(name: string, async: boolean) {
  const kind = async ? "AsyncGeneratorFunction" : "GeneratorFunction";
  let pair = generators.get(kind);
  if (!pair) {
    const functionPrototype = createIntrinsicPrototype(kind);
    const generatorPrototype = protectIdentity(
      ESObject({ constructor: functionPrototype }, "unmodeled"),
      getIteratorPrototype(async), kind + ".prototype.prototype", []
    );
    Object.assign(functionPrototype.properties, { prototype: generatorPrototype });
    pair = { functionPrototype, generatorPrototype };
    generators.set(kind, pair);
  }

  // A generator function has no [[Construct]], but each evaluation creates
  // a fresh own prototype. Its constructor is inherited from %GeneratorPrototype%.
  const fn = ESBuiltinFunction(function*() {
    throw new UnsupportedAnalysisError(kind + " instance invocation");
  });
  const prototype = protectIdentity(ESObject(undefined, "unmodeled"), pair.generatorPrototype,
    kind + " instance prototype", ["constructor"]);
  Object.assign(fn.properties, { name: ESString(name), length: ESNumber(0), prototype });
  return protectIdentity(fn, pair.functionPrototype, kind + " instance");
}
