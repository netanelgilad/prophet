import { isESBoolean, TESBoolean } from "../types";

// Each bit is one assignment to four independent Boolean inputs. Column
// i alternates false and true every 2^i rows. Only an all-zero or all-one
// result proves a constant. Do not guess the value of a mixed column.
const columns = [0xaaaa, 0xcccc, 0xf0f0, 0xff00];
const all = 0xffff;

export function booleanIdentity(root: TESBoolean): boolean | undefined {
  const inputs = new Map<TESBoolean, number>();
  const known = new Map<TESBoolean, number>();
  let remaining = 64;
  function visit(value: TESBoolean, depth: number): number | undefined {
    if (depth > 12) return undefined;
    const cached = known.get(value);
    if (cached !== undefined) return cached;
    if (--remaining < 0) return undefined;
    const result = evaluate(value, depth);
    if (result !== undefined) known.set(value, result);
    return result;
  }
  function evaluate(value: TESBoolean, depth: number): number | undefined {
    if (typeof value.value === "boolean") return value.value ? all : 0;
    const e = value.expression;
    if (!e) {
      if (!inputs.has(value)) {
        if (inputs.size >= columns.length) return undefined;
        inputs.set(value, columns[inputs.size]);
      }
      return inputs.get(value);
    }
    if (e.kind === "not") {
      const operand = visit(e.operand, depth + 1);
      return operand === undefined ? undefined : all ^ operand;
    }
    if (e.kind === "strict-equal" && isESBoolean(e.left) && isESBoolean(e.right)) {
      const left = visit(e.left, depth + 1), right = visit(e.right, depth + 1);
      return left === undefined || right === undefined ? undefined : all ^ left ^ right;
    }
    if (e.kind === "select" && isESBoolean(e.consequent) && isESBoolean(e.alternate)) {
      const guard = visit(e.condition, depth + 1);
      if (guard === undefined) return undefined;
      const yes = visit(e.consequent, depth + 1), no = visit(e.alternate, depth + 1);
      return yes === undefined || no === undefined ? undefined : (guard & yes) | (~guard & no);
    }
    return undefined;
  }
  const result = visit(root, 0);
  return result === all ? true : result === 0 ? false : undefined;
}
