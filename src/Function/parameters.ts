import { installCalleeAccessor } from "./arguments-callee";
import { ESTree } from "cherow";
import { Any, ESNumber, Undefined, isUndefined } from "../types";
import { TExecutionContext, declareBinding, enterEnvironment, putBinding } from "../execution-context/ExecutionContext";
import { initializeBinding } from "../execution-context/bindings";
import { BranchResult } from "../execution-context/branches";
import { bindNormal } from "../evaluate";
import { evaluateNamed } from "./name";
import { withValue } from "../conversion/toString";
import { boundNames } from "./binding-patterns";
import { identifierName, instantiateDeclarations, variableNames } from "./instantiate";
import { ESObject } from "../Object";
import { markUnsupportedBoundaryObject } from "../execution-context/analysis-failure";

// CreateUnmappedArgumentsObject. The indexed values are copies of the
// supplied arguments, including explicit undefined, before defaults run.
// With zero formals or no actuals even a sloppy arguments object has no
// parameter aliases. Its different callee descriptor stays guarded too.
function argumentsObject(args: Any[], unmapped: boolean) {
  const data: Record<string, Any> = {};
  args.forEach((arg, index) => { data[index] = arg; });
  data.length = ESNumber(args.length);
  const object = markUnsupportedBoundaryObject(Object.assign(ESObject(data, "unmodeled"), {
    argumentsData: true
  }));
  if (unmapped) installCalleeAccessor(object);
  else Object.assign(object, { unmodeledPropertyReads: ["callee"], unmodeledPropertyWrites: ["callee"] });
  return object;
}

// Invocation validates all patterns before executing any initializer. Function
// creation still supports inspecting functions whose invocation is unmodeled.
export function initializeParameters(
  params: ESTree.Pattern[], args: Any[], initial: TExecutionContext, arrow: boolean,
  statements: ESTree.Statement[]
): BranchResult {
  const names = params.map(parameter => identifierName(
    parameter.type === "AssignmentPattern" ? parameter.left : parameter));
  const hasDefaults = params.some(parameter => parameter.type === "AssignmentPattern");
  const duplicates = new Set(names).size !== names.length;
  // Sloppy direct eval in a default can add variables outside the parameter
  // record, but must not redeclare any of the parameters themselves.
  let context = hasDefaults && !initial.value.strict ? enterEnvironment(initial, "parameters") : initial;
  for (const name of new Set(names)) {
    context = declareBinding(context, name, "parameter", duplicates);
  }
  const bodyShadowsArguments = !arrow && !hasDefaults && statements.some(statement =>
    (statement.type === "FunctionDeclaration" && identifierName(statement.id!) === "arguments") ||
    (statement.type === "VariableDeclaration" && statement.kind !== "var" &&
      statement.declarations.some(declaration => boundNames(declaration.id).includes("arguments"))));
  if (!arrow && !names.includes("arguments") && (hasDefaults || !bodyShadowsArguments)) {
    const strict = initial.value.strict;
    const mapped = !strict && !hasDefaults && params.length > 0 && args.length > 0;
    // A sloppy eval in a default may redeclare the implicit binding, unlike
    // a formal named arguments. Keep it at the function's variable target.
    context = putBinding(context, initial.value.environment, "arguments", {
      kind: "var", mutable: !strict, initialized: true,
      value: mapped ? Undefined : argumentsObject(args, !!strict || hasDefaults),
      unmodeled: mapped ? "Implicit arguments objects are not yet supported for mapped parameters" : undefined
    });
  }
  const initialize = (index: number, current: TExecutionContext): BranchResult => {
    if (index === params.length) return [Undefined, current];
    const parameter = params[index];
    const supplied = index < args.length ? args[index] : Undefined;
    const result: BranchResult = parameter.type === "AssignmentPattern"
      // Split the original value choices so effects retain their input guards,
      // without requiring reverse inference from a derived undefined test.
      ? withValue(supplied, current, (value, branch) => isUndefined(value)
        ? evaluateNamed(parameter.right, names[index], branch) : [value, branch])
      : [supplied, current];
    return bindNormal(result, (value, after) => {
      const name = names[index];
      const next = duplicates
        ? declareBinding(after, name, "parameter", true, value)
        : initializeBinding(after, name, value);
      return initialize(index + 1, next);
    });
  };
  return initialize(0, context);
}

export function instantiateFunctionBody(
  statements: ESTree.Statement[], params: ESTree.Pattern[], initial: TExecutionContext
): TExecutionContext {
  let context = initial;
  if (params.some(parameter => parameter.type === "AssignmentPattern")) {
    const parameters = context.value.environments.get(context.value.environment)!;
    context = enterEnvironment(context, "function");
    const functions = new Set(statements.filter(statement => statement.type === "FunctionDeclaration")
      .map(statement => identifierName((statement as ESTree.FunctionDeclaration).id!)));
    // Body vars start with a copy of same-named parameters. They are distinct
    // bindings: closures created by defaults retain the parameter record.
    for (const name of variableNames(statements)) {
      const parameter = !functions.has(name) && (parameters.get(name) ||
        (name === "arguments" && initial.value.environment.kind === "parameters" &&
          initial.value.environments.get(initial.value.environment.parent!)!.get(name)));
      context = parameter ? putBinding(context, context.value.environment, name, { ...parameter, kind: "var" }) :
        declareBinding(context, name, "var", true);
    }
  }
  const variableEnvironment = context.value.environment;
  // Keep sloppy eval's variable target distinct from body lexical bindings.
  if (!context.value.strict) context = enterEnvironment(context, "block");
  return instantiateDeclarations(statements, context, true, variableEnvironment);
}
