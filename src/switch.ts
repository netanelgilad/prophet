import { ESTree } from "cherow";
import { evaluate, evaluateStatements, mapCompletions, bindNormal } from "./evaluate";
import { ExecutionBudgetError, UnsupportedAnalysisError } from "./execution-context/analysis-failure";
import { BranchResult, evaluateBranches } from "./execution-context/branches";
import { isForkedCompletion, isExecutionBoundary, retainPendingStatements } from "./execution-context/Completion";
import { enterEnvironment, setEnvironment, TExecutionContext } from "./execution-context/ExecutionContext";
import { instantiateDeclarations } from "./Function/instantiate";
import { resolveBoolean, strictEquality } from "./symbolic";
import { Any, Undefined, isBreakValue, isThrownValue } from "./types";

// Direct eval observes the last non-empty completion, including the value
// preceding a bare break. Undefined from an expression is itself non-empty.
// Compound statements need their own UpdateEmpty propagation before their
// result can be consumed here. Ordinary statement execution does not need it.
function caseValue(body: ESTree.Statement[], context: TExecutionContext): BranchResult {
  const resume = (index: number, prior: Any, current: TExecutionContext): BranchResult => {
    if (index === body.length) return [prior, current];
    if (index >= 128) throw new ExecutionBudgetError("Switch eval completion exceeds 128 statements");
    const statement = body[index];
    const expression = statement.type === "ExpressionStatement";
    if (!expression && statement.type !== "VariableDeclaration" && statement.type !== "FunctionDeclaration" &&
        statement.type !== "EmptyStatement" && statement.type !== "BreakStatement" && statement.type !== "ThrowStatement") {
      throw new UnsupportedAnalysisError("Compound switch clause completion in eval is not yet supported");
    }
    const result = evaluate(statement.type === "ExpressionStatement" ? statement.expression : statement, current);
    if (statement.type === "BreakStatement") return mapCompletions(result, (value, after) =>
      [isBreakValue(value) ? prior : value, after]);
    return bindNormal(retainPendingStatements(result, body.slice(index + 1), current.value.sourceFile),
      (value, after) => resume(index + 1, expression ? value : prior, after));
  };
  return resume(0, Undefined, context);
}

// CaseBlockEvaluation searches across the default clause. Once selected,
// execution sees a statement suffix, never any of the remaining selectors.
export function evaluateSwitch(ast: ESTree.SwitchStatement, context: TExecutionContext, captureValue = false): BranchResult {
  return bindNormal(evaluate(ast.discriminant, context), (input, outer) => {
    const body: ESTree.Statement[] = [];
    let fallback = -1;
    const offsets = ast.cases.map((clause, index) => {
      if (!clause.test) fallback = index;
      const offset = body.length;
      for (const statement of clause.consequent) {
        if (statement.type === "ClassDeclaration" ||
            (statement.type === "FunctionDeclaration" && !outer.value.strict)) {
          throw new UnsupportedAnalysisError("Switch class and sloppy block function declarations are not yet supported");
        }
        body.push(statement);
      }
      return offset;
    });
    const local = instantiateDeclarations(body, enterEnvironment(outer, "block"), false);
    const execute = (index: number, branch: TExecutionContext): BranchResult => {
      if (index < 0) return [Undefined, branch];
      const statements = body.slice(offsets[index]);
      if (captureValue) return caseValue(statements, branch);
      return mapCompletions(evaluateStatements(statements, branch), (value, after) =>
        [isBreakValue(value) ? Undefined : value, after]);
    };
    const search = (start: number, branch: TExecutionContext, depth: number): BranchResult => {
      let current = branch;
      for (let i = start; i < ast.cases.length; i++) {
        const selector = ast.cases[i].test;
        if (!selector) continue;
        const result = evaluate(selector, current);
        const compare = (candidate: Any, after: TExecutionContext): BranchResult => {
          if (depth >= 64) throw new ExecutionBudgetError("Switch exceeds 64 unresolved selectors");
          return evaluateBranches(strictEquality(input, candidate, after.value.knowledge), after,
            hit => execute(i, hit), miss => search(i + 1, miss, depth + 1));
        };
        if (isForkedCompletion(result[0])) return bindNormal(result, compare);
        if (isExecutionBoundary(result[0]) || isThrownValue(result[0])) return result;
        current = result[1];
        const match = strictEquality(input, result[0], current.value.knowledge);
        const known = resolveBoolean(match, current.value.knowledge);
        if (known === undefined) return bindNormal(result, compare);
        if (known) return execute(i, current);
      }
      return execute(fallback, current);
    };
    return mapCompletions(search(0, local, 0), (value, after) =>
      [value, setEnvironment(after, outer.value.environment)]);
  });
}
