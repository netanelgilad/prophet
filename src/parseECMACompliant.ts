import { parseScript, ESTree } from "cherow";
import { UnsupportedAnalysisError } from "./execution-context/analysis-failure";

export function parseECMACompliant(code: string): ESTree.Program {
  let program: ESTree.Program;
  try {
    program = parseScript(code, { loc: true, raw: true, ranges: true });
  } catch (error) {
    // Cherow also rejects some valid quoted CRLF continuations before it can
    // return an AST. Do not expose that known lexer failure as a JavaScript
    // SyntaxError. This conservative boundary does not claim the source is valid.
    if (error instanceof SyntaxError && code.includes("\\\r\n")) {
      throw new Error("Parser analysis is not yet supported: failed parsing source with a CRLF line continuation");
    }
    // Older Cherow rejects the JSON-superset spelling of ordinary LS/PS in
    // quoted strings. Its pinned diagnostic points at that exact code unit;
    // do not intercept other errors merely because they mention this character.
    const lexerError = error as SyntaxError & { description?: string; index?: number };
    // Cherow predates these valid modern flags. This is a parser admission
    // boundary, not proof that the entire source has valid RegExp syntax.
    if (error instanceof SyntaxError &&
        /^Unexpected regular expression flag '[dv]'$/.test(lexerError.description || "")) {
      throw new UnsupportedAnalysisError("RegExp parser analysis is not yet supported: d/v flags");
    }
    if (error instanceof SyntaxError && lexerError.description === "Unterminated string literal" &&
        typeof lexerError.index === "number" &&
        (code[lexerError.index] === "\u2028" || code[lexerError.index] === "\u2029")) {
      throw new Error("Parser analysis is not yet supported: ordinary Unicode line separators in quoted strings");
    }
    throw error;
  }
  if (code.includes("in")) restoreInPrecedence(program);
  restoreNumericLiterals(program, code);
  sanitizeRegExpLiterals(program);
  correctStringLiteralValues(program);
  validateDeclarations(program, false);
  return program;
}

// Cherow 1.5.4 ends a pending binary parse at the token "in", even where
// the enclosing expression allows it. For example it parses a === b in c as
// (a === b) in c. Repair only admitted relational-or-weaker expression chains
// containing the operator. For-in headers and NoIn grammar remain the parser's
// responsibility. Its ranges exclude enclosing parentheses on the child but
// include them on the parent, so a grouped subexpression stays one operand.
const inPrecedence: Record<string, number> = {
  "||": 1, "&&": 2, "|": 3, "^": 4, "&": 5,
  "==": 6, "!=": 6, "===": 6, "!==": 6,
  "<": 7, ">": 7, "<=": 7, ">=": 7, "instanceof": 7, "in": 7
};
function restoreInPrecedence(node: any): any {
  if (!node || typeof node !== "object") return node;
  const binary = (n: any) => (n.type === "BinaryExpression" || n.type === "LogicalExpression") &&
    Object.prototype.hasOwnProperty.call(inPrecedence, n.operator);
  if (!binary(node)) {
    for (const key of Object.keys(node)) {
      if (key === "loc") continue;
      const child = node[key];
      if (child && typeof child === "object") node[key] = restoreInPrecedence(child);
    }
    return node;
  }

  const operators: any[] = [], operands: any[] = [];
  const flatten = (expression: any): void => {
    const { left, right } = expression;
    if (binary(left) && left.start === expression.start) flatten(left);
    else operands.push(expression.left = restoreInPrecedence(left));
    operators.push(expression);
    if (binary(right) && right.end === expression.end) flatten(right);
    else operands.push(expression.right = restoreInPrecedence(right));
  };
  flatten(node);
  if (!operators.some(op => op.operator === "in" && binary(op.left) &&
      op.left.start === op.start && inPrecedence[op.left.operator] < inPrecedence.in)) return node;

  const pending: any[] = [], values = [operands[0]];
  const reduce = () => {
    const operator = pending.pop(), right = values.pop(), left = values.pop();
    values.push({ ...operator, left, right, start: left.start, end: right.end,
      loc: { start: left.loc.start, end: right.loc.end } });
  };
  operators.forEach((operator, index) => {
    while (pending.length && inPrecedence[pending[pending.length - 1].operator] >= inPrecedence[operator.operator]) reduce();
    pending.push(operator);
    values.push(operands[index + 1]);
  });
  while (pending.length) reduce();
  return { ...values[0], start: node.start, end: node.end, loc: node.loc };
}

// Cherow uses host RegExp compilation for grammar validation and returns null
// when flag-sensitive compilation fails. Validate that result before ANY guest
// execution, including literals inside uncalled functions, then discard the
// native object from all retained ASTs. .regex/raw/loc remain the source record.
// This preserves Cherow's admission profile; it is not a new matching backend or
// full modern RegExp grammar validation independent of the running host version.
function sanitizeRegExpLiterals(node: any): void {
  if (!node || typeof node !== "object") return;
  if (node.type === "Literal" && node.regex) {
    if (node.value === null) throw new SyntaxError("Invalid regular expression literal");
    if (!(node.value instanceof RegExp)) throw new Error("Parser returned an invalid RegExp literal value");
    node.value = null;
    return;
  }
  Object.keys(node).forEach(key => {
    if (key === "loc") return;
    const child = node[key];
    if (Array.isArray(child)) child.forEach(sanitizeRegExpLiterals);
    else sanitizeRegExpLiterals(child);
  });
}

// Cherow 1.5.4 can consume a raw astral character twice while cooking a quoted
// string, duplicating its low surrogate, and retain a continued U+2028/U+2029.
// Reparse only the already-validated literal's spelling with equivalent UTF-16
// escapes and equivalent LF continuations. Keep its original raw
// spelling, directive metadata and source locations, and never rewrite source
// outside the literal (identifiers, comments, RegExp and templates included).
function correctStringLiteralValues(node: any): void {
  if (!node || typeof node !== "object") return;
  if (node.type === "Literal" && typeof node.value === "string" &&
      typeof node.raw === "string" && /[\ud800-\udbff][\udc00-\udfff]|\\[\u2028\u2029]/.test(node.raw)) {
    const raw: string = node.raw;
    const pairAt = (index: number) => raw.charCodeAt(index) >= 0xd800 &&
      raw.charCodeAt(index) <= 0xdbff && raw.charCodeAt(index + 1) >= 0xdc00 &&
      raw.charCodeAt(index + 1) <= 0xdfff;
    let escaped = "";
    for (let index = 0; index < raw.length; index++) {
      if (raw[index] === "\\") {
        if (raw[index + 1] === "\u2028" || raw[index + 1] === "\u2029") {
          // Keep a lexical boundary: removing the whole continuation could
          // merge an earlier short octal escape with following digits.
          escaped += "\\\n";
          index++;
          continue;
        }
        // A backslash before an astral SourceCharacter is an identity escape.
        // Other escapes, including escaped backslashes and continuations, must
        // retain their spelling instead of changing backslash parity.
        if (pairAt(index + 1)) index++;
        else { escaped += raw[index] + raw[++index]; continue; }
      }
      if (pairAt(index)) {
        escaped += "\\u" + raw.charCodeAt(index).toString(16) +
          "\\u" + raw.charCodeAt(index + 1).toString(16);
        index++;
      } else escaped += raw[index];
    }
    // The original full parse already checked strictness and early errors.
    // This nonrecursive parse obtains only the corrected literal value.
    const recooked: any = parseScript(escaped).body[0];
    node.value = recooked.expression.value;
  }
  Object.keys(node).forEach(key => {
    if (key === "loc") return;
    const child = node[key];
    if (Array.isArray(child)) child.forEach(correctStringLiteralValues);
    else correctStringLiteralValues(child);
  });
}

// Cherow 1.5.4 accepts formal parameters that collide with the function body's
// lexical declarations. Check that early error in the shared parser, before
// any source effects, including for nested functions that are never called.
function validateDeclarations(node: any, strict: boolean): void {
  if (!node || typeof node !== "object") return;
  if (node.type === "ClassBody") strict = true;
  const statements = node.type === "Program" ? node.body :
    (node.type === "FunctionDeclaration" || node.type === "FunctionExpression" ||
      node.type === "ArrowFunctionExpression") && node.body.type === "BlockStatement" ? node.body.body : undefined;
  if (statements && !strict) {
    for (const statement of statements) {
      if (typeof statement.directive !== "string") break;
      if (statement.directive === "use strict") { strict = true; break; }
    }
  }
  if (node.type === "SwitchStatement") validateCaseBlock(node, strict);
  if ((node.type === "FunctionDeclaration" || node.type === "FunctionExpression" ||
      node.type === "ArrowFunctionExpression") && node.body.type === "BlockStatement") {
    const parameters = new Set<string>();
    node.params.forEach((parameter: ESTree.Pattern) => collectBoundNames(parameter, parameters));
    const lexical = new Set<string>();
    // A nested block owns a separate lexical scope. Top-level function
    // declarations and var declarations can reuse a parameter's binding.
    node.body.body.forEach((statement: any) => {
      if (statement.type === "VariableDeclaration" && statement.kind !== "var") {
        statement.declarations.forEach((declaration: ESTree.VariableDeclarator) =>
          collectBoundNames(declaration.id, lexical));
      } else if (statement.type === "ClassDeclaration") {
        collectBoundNames(statement.id, lexical);
      }
    });
    lexical.forEach(name => {
      if (parameters.has(name)) throw new SyntaxError(`Identifier '${name}' has already been declared`);
    });
  }
  Object.keys(node).forEach(key => {
    if (key === "loc") return;
    const child = node[key];
    if (Array.isArray(child)) child.forEach(item => validateDeclarations(item, strict));
    else validateDeclarations(child, strict);
  });
}

// All clauses share a single lexical scope. A nested block contributes its
// var declarations but owns its lexical names. Nested functions and classes
// cannot contribute vars to this switch. Annex B admits duplicate ordinary
// functions only in sloppy code.
function validateCaseBlock(node: ESTree.SwitchStatement, strict: boolean): void {
  const lexical = new Map<string, boolean>();
  const variables = new Set<string>();
  function collectVars(child: any): void {
    if (!child || typeof child !== "object" ||
        ["FunctionDeclaration", "FunctionExpression", "ArrowFunctionExpression",
          "ClassDeclaration", "ClassExpression"].includes(child.type)) return;
    if (child.type === "VariableDeclaration") {
      if (child.kind === "var") {
        for (const declaration of child.declarations) collectBoundNames(declaration.id, variables);
      }
      return;
    }
    for (const key of Object.keys(child)) {
      if (key === "loc") continue;
      if (Array.isArray(child[key])) child[key].forEach(collectVars);
      else collectVars(child[key]);
    }
  }
  const declare = (name: string, ordinaryFunction = false) => {
    if (lexical.has(name) && (strict || !ordinaryFunction || !lexical.get(name))) {
      throw new SyntaxError(`Identifier '${name}' has already been declared`);
    }
    lexical.set(name, ordinaryFunction);
  };
  for (const clause of node.cases) {
    for (const statement of clause.consequent) {
      if (statement.type === "VariableDeclaration" && statement.kind !== "var") {
        for (const d of statement.declarations) collectBoundNames(d.id, { add: declare });
      } else if (statement.type === "FunctionDeclaration" && statement.id) {
        declare(statement.id.name, !statement.async && !statement.generator);
      } else if (statement.type === "ClassDeclaration" && statement.id) {
        declare(statement.id.name);
      } else collectVars(statement);
    }
  }
  variables.forEach(name => {
    if (lexical.has(name)) throw new SyntaxError(`Identifier '${name}' has already been declared`);
  });
}

function collectBoundNames(pattern: any, names: { add(name: string): void }): void {
  if (!pattern) return;
  switch (pattern.type) {
    case "Identifier":
      names.add(pattern.name);
      break;
    case "RestElement":
      collectBoundNames(pattern.argument, names);
      break;
    case "AssignmentPattern":
      collectBoundNames(pattern.left, names);
      break;
    case "ArrayPattern":
      pattern.elements.forEach((element: ESTree.Pattern) => collectBoundNames(element, names));
      break;
    case "ObjectPattern":
      pattern.properties.forEach((property: any) =>
        collectBoundNames(property.type === "RestElement" ? property.argument : property.value, names));
      break;
  }
}

// Cherow accumulates the digits of some integers in binary64, rounding
// repeatedly, and can read a legacy octal as decimal before punctuation.
// Convert the original Number token once. Number(string) handles decimals
// and explicit bases, but not separators or Annex B implicit octal.
function numericLiteralValue(raw: string): number {
  // In sloppy code the dot after a legacy octal starts member access.
  // Cherow can swallow the identifier and even a following +/- operand
  // into this single token. Never report that loss as guest SyntaxError.
  if (/^0[0-7]+\.[_eE]/.test(raw)) {
    throw new UnsupportedAnalysisError("Parser analysis stopped at ambiguous legacy octal member access");
  }
  if (raw.includes("_")) {
    // Cherow admits misplaced decimal separators. Stripping these blindly
    // would turn invalid source into a valid token, including after a zero.
    if (/^0[0-9]*_|(?:^|[^0-9])_|_(?:$|[^0-9])/.test(raw)) {
      throw new SyntaxError("Invalid numeric separator");
    }
    raw = raw.replace(/_/g, "");
  }
  if (/^0[0-7]+$/.test(raw)) return Number("0o" + raw.slice(1));
  if (/^0[0-7]+[.eE]/.test(raw)) throw new SyntaxError("Invalid legacy octal literal");
  const value = Number(raw);
  if (Number.isNaN(value)) throw new SyntaxError("Invalid numeric literal");
  return value;
}

// Cherow drops BigInt metadata on noncomputed Property keys and gives their
// Identifier a rounded Number name. Restore only admission metadata from the
// original token endpoint, never that rounded value. This does not reject syntax:
// an uncalled function still has no reached key evaluation. Parser offsets are
// transient; retain the prior AST shape apart from the missing bigint marker.
function restoreNumericLiterals(node: any, source: string): void {
  if (!node || typeof node !== "object") return;
  if (node.type === "Literal" && typeof node.value === "number" &&
      typeof node.raw === "string" && !Object.prototype.hasOwnProperty.call(node, "bigint")) {
    node.value = numericLiteralValue(node.raw);
  }
  if (node.type === "Property" && !node.computed && node.key &&
      node.key.type === "Identifier" && typeof node.key.name === "number") {
    const end = node.key.end;
    if (typeof end === "number" && end > 0 && end <= source.length && source[end - 1] === "n") {
      node.key.bigint = "";
    }
  }
  delete node.start;
  delete node.end;
  Object.keys(node).forEach(key => {
    if (key === "loc") return;
    const child = node[key];
    if (Array.isArray(child)) child.forEach(item => restoreNumericLiterals(item, source));
    else restoreNumericLiterals(child, source);
  });
}
