import { ESTree } from "cherow";
import { BranchResult } from "../execution-context/branches";
import { TExecutionContext } from "../execution-context/ExecutionContext";
import { Undefined } from "../types";

// IfStatement applies UpdateEmpty(result, undefined). On a break exit we
// can rely on that only if every possible break targeting this loop is a
// direct arm of an if. A bare break inside a block can inherit a prior
// expression instead. Stop the proof at unfamiliar control-flow shapes.
function breaksClearValue(statement: ESTree.Statement): boolean {
  switch (statement.type) {
    case "BlockStatement": return statement.body.every(breaksClearValue);
    case "IfStatement":
      return (statement.consequent.type === "BreakStatement" || breaksClearValue(statement.consequent)) &&
        (!statement.alternate || statement.alternate.type === "BreakStatement" || breaksClearValue(statement.alternate));
    case "EmptyStatement": case "ExpressionStatement": case "VariableDeclaration":
    case "ContinueStatement": case "ThrowStatement": case "ReturnStatement":
      return true;
    default: return false;
  }
}

// The loop drivers discard body values, including the value preceding a
// break. When eval needs the result, zero trips or a provably empty
// body establish undefined. Stop at exit, retaining the effects reached.
export function loopCompletion(body: ESTree.Statement, exited: TExecutionContext,
  captureValue: boolean, initialBudget: number, loopName: string, broke: boolean): BranchResult {
  const budget = exited.value.loopBudget;
  if (captureValue && budget && budget.remaining < initialBudget &&
      body.type !== "EmptyStatement" && body.type !== "BreakStatement" &&
      !(body.type === "BlockStatement" && body.body.length === 0) && !(broke && breaksClearValue(body))) {
    return [{ type: "ExecutionBoundary", kind: "unsupported",
      message: loopName + " completion value in eval is not yet supported",
      frames: [], pendingStatements: [] }, exited];
  }
  return [Undefined, exited];
}
