import { enterSourceFunction } from "../execution-context/source-sites";
// Intrinsic constructors can be initialized while evaluate imports this module
// recursively. Load the leaf object factory before the evaluator dependency.
import { ESObject } from "../Object";
import {
  Any, Undefined, ESNumber, FunctionImplementation, FunctionBinding, WithProperties, isReturnValue, isThrownValue, isUndefined, isESNull, isESString
} from "../types";
import {
  TExecutionContext, ExecutionContext, enterEnvironment, setEnvironment,
  setCurrentThisValue
} from "../execution-context/ExecutionContext";
import { bindNormal, evaluateStatements, mapCompletions } from "../evaluate";
import { tuple } from "@deaven/tuple";
import { parseECMACompliant } from "../parseECMACompliant";
import { ESTree } from "cherow";
import { registerDefinition } from "./definition";
import { hasUseStrict } from "./instantiate";
import { initializeParameters, instantiateFunctionBody } from "./parameters";
import { isObjectValue } from "../conversion/toString";
import { choiceOf } from "../symbolic";
import { UnsupportedAnalysisError, withAnalysisFailureContext } from "../execution-context/analysis-failure";
import { boxSloppyReceiver } from "./boxing";
import { ESString } from "../string/String";

export function ESFunction(implementation: FunctionImplementation) {
  const result = {
    type: "function",
    properties: { prototype: ESObject(undefined, "unmodeled") },
    function: { implementation }
  };
  Object.assign(result.properties.prototype.properties, { constructor: result });
  return result;
}

export function ESBuiltinFunction(implementation: FunctionImplementation) {
  return withoutConstruct(ESFunction(implementation));
}

// Apply only during creation, before the new function can escape. A later
// assignment to its ordinary "prototype" key never adds [[Construct]].
export function withoutConstruct<T extends WithProperties>(result: T) {
  delete result.properties.prototype;
  return Object.assign(result, { nonConstructible: true });
}

export function isESFunction(arg: any): arg is FunctionBinding {
  return arg.type === "function";
}

export const FunctionConstructor = ESFunction(function*(
  _self: Any, args: Any[], execContext: TExecutionContext
) {
  if (!args.length || args.some(arg => !isESString(arg) || typeof arg.value !== "string")) {
    throw new Error("Function constructor requires concrete string arguments and a body; other argument forms are not yet supported");
  }
  const strings = args.map(arg => (arg as { value: string }).value);
  const body = strings[strings.length - 1];
  const parameters = strings.slice(0, -1).join(",");
  const parse = (params: string, statements: string): ESTree.FunctionExpression => {
    const parsed = parseECMACompliant(`(function anonymous(${params}\n) {\n${statements}\n})`);
    const statement = parsed.body[0];
    if (parsed.body.length !== 1 || statement.type !== "ExpressionStatement" ||
        statement.expression.type !== "FunctionExpression") {
      throw new Error("Function constructor source must remain within its parsed function wrapper");
    }
    return statement.expression;
  };
  // Parse the two grammar boundaries independently first. A comment or closing
  // token in one argument must not consume the other grammar's delimiters.
  parse(parameters, "");
  parse("", body);
  const definition = parse(parameters, body);
  let global = execContext.value.environment;
  while (global.parent) global = global.parent;
  // Generated source has no known lexical file. Reconstructing the engine's
  // caller/eval stack for location-sensitive host APIs is a separate boundary.
  const creationContext = ExecutionContext({ ...execContext.value, environment: global,
    strict: false, sourceFile: undefined });
  return tuple(createFunction(definition.body.body, definition.params, creationContext, definition), execContext);
});

export function requireOrdinaryFunctionKind(kind: { async?: boolean; generator?: boolean }) {
  // These kinds change invocation even when their bodies contain no await or
  // yield. Until modeled, never silently create an ordinary synchronous call.
  if (kind.async && kind.generator) throw new UnsupportedAnalysisError("Async generator functions are not yet supported");
  if (kind.async) throw new UnsupportedAnalysisError("Async functions are not yet supported");
  if (kind.generator) throw new UnsupportedAnalysisError("Generator functions are not yet supported");
}

export function createFunction(
  statements: ESTree.Statement[], params: Array<ESTree.Pattern>, creationContext: TExecutionContext,
  kind: { async?: boolean; generator?: boolean; arrow?: boolean; type?: string; id?: ESTree.Identifier | null } = {}
) {
  requireOrdinaryFunctionKind(kind);
  const environment = creationContext.value.environment;
  const lexicalThis = creationContext.value.thisValue;
  const sourceFile = creationContext.value.sourceFile;
  const strict = !!creationContext.value.strict || hasUseStrict(statements);
  // Capture the environment identity, not its values or the caller's names.
  // Each call gets a fresh record; surviving closures keep that record alive in
  // the persistent store carried by the returned execution context.
  const result: ReturnType<typeof ESFunction> = ESFunction(function*(
    self: Any, args: Array<Any>, execContext: TExecutionContext
  ) {
    const callerEnvironment = execContext.value.environment;
    let activation = enterEnvironment(execContext, "function", environment);
    activation = ExecutionContext({ ...activation.value, strict, sourceFile,
      // Proof inference invokes implementations on scratch inputs. Its explicit
      // interception hook must not manufacture publicly executed frames.
      activation: execContext.value.interceptCall ? execContext.value.activation :
        Object.freeze({ target: result, sourceFile, parent: execContext.value.activation }) });
    if (!execContext.value.interceptCall) enterSourceFunction(execContext, activation.value.activation!);
    return withAnalysisFailureContext(activation, () => {
      let thisValue = kind.arrow ? lexicalThis : self;
      if (!kind.arrow && !strict) {
        if (isUndefined(self) || isESNull(self)) thisValue = creationContext.value.global;
        else if (!isObjectValue(self)) {
          if (choiceOf(self)) throw new UnsupportedAnalysisError("Sloppy receiver boxing is not yet supported for symbolic receivers");
          const boxed = boxSloppyReceiver(self, ESString);
          if (!boxed) throw new UnsupportedAnalysisError(
            "Sloppy receiver boxing is not yet supported for " + (self as { type: string }).type + " receivers");
          thisValue = boxed;
        }
      }
      activation = setCurrentThisValue(activation, thisValue);
      // Parameter admission can fail before an AST evaluator has retained the
      // entered context. Preserve the receiver-bound checkpoint in that case.
      return withAnalysisFailureContext(activation, () => {
        const execution = bindNormal(initializeParameters(params, args, activation, !!kind.arrow, statements),
          (_value, initialized) => evaluateStatements(statements, instantiateFunctionBody(statements, params, initialized)));
        return mapCompletions(execution, (completion, context) => tuple(
          isReturnValue(completion) ? completion.value : isThrownValue(completion) ? completion : Undefined,
          ExecutionContext({
            ...setEnvironment(context, callerEnvironment).value, strict: execContext.value.strict,
            sourceFile: execContext.value.sourceFile, activation: execContext.value.activation
          })
        ));
      });
    });
  });
  const firstOptional = params.findIndex(parameter =>
    parameter.type === "AssignmentPattern" || parameter.type === "RestElement");
  Object.assign(result.properties, { length: ESNumber(firstOptional < 0 ? params.length : firstOptional) });
  // Source functions have an own name, including the empty string. Internal
  // wrappers created without syntax do not establish this metadata.
  const fromSource = kind.type === "FunctionDeclaration" || kind.type === "FunctionExpression" ||
    kind.type === "ArrowFunctionExpression";
  if (fromSource) Object.assign(result.properties, { name: ESString(kind.id ? kind.id.name : "") });
  Object.assign(result, {
    unmodeledPropertyReads: fromSource ? ["caller", "arguments"] : ["name", "caller", "arguments"],
    unmodeledPropertyWrites: ["name", "length", "caller", "arguments"]
  });
  if (kind.arrow) withoutConstruct(result);
  registerDefinition(result, { statements, params, environment });
  return result;
}
