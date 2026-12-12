import { ESTree } from "cherow";
import { evaluate, bindNormal } from "../evaluate";
import { TExecutionContext } from "../execution-context/ExecutionContext";
import { BranchResult } from "../execution-context/branches";
import { ESString } from "../string/String";
import { WithProperties } from "../types";

export function anonymousDefinition(node: ESTree.Node): boolean {
  return node.type === "ArrowFunctionExpression" || (node.type === "FunctionExpression" && !node.id);
}

// NamedEvaluation applies to the initializer syntax, never to an arbitrary
// function returned by evaluating an alias, call, sequence or conditional.
// The direct expression creates a fresh function which has not escaped yet.
// Do not give it an internal self binding or cache names on the shared AST.
export function evaluateNamed(node: ESTree.Node, name: string, context: TExecutionContext): BranchResult {
  const result = evaluate(node, context);
  if (!anonymousDefinition(node)) return result;
  return bindNormal(result, (fn, after) => {
    (fn as WithProperties).properties.name = ESString(name);
    return [fn, after];
  });
}
