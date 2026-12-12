import { retainPendingStatements } from "../execution-context/Completion";
import { ESFunction } from "../Function/Function";
import {
  TExecutionContext, Environment, ExecutionContext, enterEnvironment, setEnvironment
} from "../execution-context/ExecutionContext";
import { Any, Undefined, isESString } from "../types";
import { bindNormal, evaluate, mapCompletions } from "../evaluate";
import { parseECMACompliant } from "../parseECMACompliant";
import { instantiateDeclarations, hasUseStrict, variableNames } from "../Function/instantiate";
import { bindingError } from "../execution-context/bindings";
import { BranchResult } from "../execution-context/branches";
import { ESTree } from "cherow";

export const evalFn = ESFunction(function*(_self, args, context) {
  return evaluateEval(args, context, false);
});

export function evaluateEval(args: Any[], caller: TExecutionContext, direct: boolean): BranchResult {
  const source = args.length ? args[0] : Undefined;
  if (!isESString(source)) return [source, caller];
  if (typeof source.value !== "string") throw new Error("Eval requires concrete source text");
  const inheritedStrict = direct && !!caller.value.strict;
  let statements: ESTree.Statement[];
  try {
    statements = parseECMACompliant((inheritedStrict ? '"use strict";\n' : "") + source.value).body as ESTree.Statement[];
    if (inheritedStrict) statements = statements.slice(1);
  } catch (error) {
    if (error.name !== "SyntaxError") throw error;
    return [bindingError("SyntaxError", error.message), caller];
  }
  let parent = caller.value.environment;
  if (!direct) while (parent.parent) parent = parent.parent;
  const strict = inheritedStrict || hasUseStrict(statements);
  let local = enterEnvironment(caller, "block", parent);
  local = ExecutionContext({
    ...local.value, strict, thisValue: direct ? caller.value.thisValue : caller.value.global,
    // Eval filenames and skipped frames need engine stack reconstruction.
    // Do not let an escaped function inherit a fabricated source location.
    sourceFile: undefined
  });
  let variableEnvironment = local.value.environment;
  if (!strict) {
    variableEnvironment = parent;
    while (variableEnvironment.kind !== "function" && variableEnvironment.kind !== "global") {
      variableEnvironment = variableEnvironment.parent!;
    }
    if (variableEnvironment.unmodeledGlobalDeclarations && variableNames(statements).size) {
      throw new Error(variableEnvironment.unmodeledGlobalDeclarations);
    }
    // Sloppy eval may add vars to its caller, but cannot cross a lexical
    // declaration between its call site and that variable environment.
    for (const name of Array.from(variableNames(statements))) {
      for (let environment: Environment | undefined = parent; environment; environment = environment.parent) {
        const binding = caller.value.environments.get(environment)!.get(name);
        if (binding && binding.unmodeled && environment.kind === "parameters") {
          throw new Error(`Eval declaration crosses an unmodeled binding: ${binding.unmodeled}`);
        }
        if (binding && (binding.kind === "let" || binding.kind === "const" || environment.kind === "parameters")) {
          return [bindingError("SyntaxError", `Identifier '${name}' has already been declared`), caller];
        }
        if (environment === variableEnvironment) break;
      }
    }
  }
  local = instantiateDeclarations(statements, local, true, variableEnvironment);
  // Empty completions preserve the preceding value, including an explicit
  // undefined. Still run each trailing initializer for its effects or throw.
  // General compound completion values (e.g. a final if) remain a gap.
  let capture = statements.length - 1;
  while (capture >= 0 && ["EmptyStatement", "VariableDeclaration", "FunctionDeclaration",
    "ClassDeclaration", "DebuggerStatement"].includes(statements[capture].type)) capture--;
  const resume = (index: number, context: TExecutionContext, prior: Any = Undefined): BranchResult => {
    if (index === statements.length) return [prior, context];
    const statement = statements[index];
    const node = index === capture && statement.type === "ExpressionStatement" ? statement.expression : statement;
    const result = retainPendingStatements(evaluate(node, context, index === capture),
      statements.slice(index + 1), context.value.sourceFile);
    return bindNormal(result, (value, after) => resume(index + 1, after, index === capture ? value : prior));
  };
  return mapCompletions(resume(0, local), (value, after) => [value, ExecutionContext({
    ...setEnvironment(after, caller.value.environment).value,
    strict: caller.value.strict, thisValue: caller.value.thisValue,
    sourceFile: caller.value.sourceFile
  })]);
}
