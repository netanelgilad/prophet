import { nextToken, Parser } from "cherow";
import { ExecutionBudgetError, UnsupportedAnalysisError } from "../execution-context/analysis-failure";

// Offsets are UTF-16 code units in the unchanged source, end exclusive.
export interface Span { start: number; end: number }
export interface ModuleImport extends Span {
  local: string;
  source: string;
  localSpan: Span;
  sourceSpan: Span;
}
export interface ModuleExport extends Span {
  kind: "default-expression" | "local";
  name: string;
  local: string;
  localSpan: Span;
  nameSpan: Span;
  binding: ModuleImport;
}
export interface ModuleSyntax {
  directives: Span[];
  imports: ModuleImport[];
  exports: ModuleExport[];
}

interface Token extends Span { raw: string; value?: string }
type PendingExport = Pick<ModuleExport, "kind" | "name" | "local" | "localSpan" | "nameSpan" | "start" | "end">;

const reserved = new Set((
  "await break case catch class const continue debugger default delete do else enum export extends false finally " +
  "for function if import in instanceof new null return super switch this throw true try typeof var void while " +
  "with yield implements interface let package private protected public static eval arguments"
).split(" "));
const lineBreak = /[\r\n\u2028\u2029]/;
const identifier = /^[$_\p{ID_Start}][$\u200c\u200d_\p{ID_Continue}]*$/u;

function unsupported(offset: number, reason: string): never {
  throw new UnsupportedAnalysisError("ES module syntax at " + offset + ": " + reason);
}

function span(token: Span): Span {
  return {start: token.start, end: token.end};
}

// Cherow 1.5.4 exports Context and Token as erased const enums. Use the
// pinned lexer (no tolerant recovery) rather than its older export grammar.
const strictModule = 4096 | 8192; // Context.Strict | Context.Module
const stringLiteral = 65539; // Token.StringLiteral

function tokensOf(source: string): Token[] {
  if (source.length > 65536) throw new ExecutionBudgetError("ES module exceeds 65536 UTF-16 units");
  const parser = Parser.createParser(source, undefined);
  const tokens: Token[] = [];
  let index = 0;
  while (index < source.length) {
    // Validate trivia ourselves. The old lexer includes leading trivia in
    // the first token span and skips some non-whitespace code points.
    if (/\s/.test(source[index])) { index++; continue; }
    if (source.startsWith("//", index) || index === 0 && source.startsWith("#!")) {
      while (index < source.length && !lineBreak.test(source[index])) index++;
      continue;
    }
    if (source.startsWith("/*", index)) {
      const close = source.indexOf("*/", index + 2);
      if (close < 0) return unsupported(index, "unterminated comment");
      index = close + 2;
      continue;
    }
    if (tokens.length >= 4096) throw new ExecutionBudgetError("ES module exceeds 4096 tokens");
    const start = index;
    parser.index = start;
    try {
      nextToken(parser, strictModule);
    } catch (error) {
      if (error instanceof SyntaxError) return unsupported(start, "unverified module token");
      throw error;
    }
    index = parser.index;
    if (index <= start || index > source.length || start !== parser.startIndex || parser.errors.length) {
      return unsupported(start, "unverified token boundary");
    }
    const raw = source.slice(start, index);
    const token: Token = {raw, start, end: index};
    if (parser.token === stringLiteral) {
      // Cherow can duplicate a low surrogate in an astral literal and
      // preserve a continued line separator. Keep raw unescaped text, and
      // stop on ambiguous mixed spellings instead of rewriting the source.
      if (raw.includes("\\") && /[\ud800-\udfff\u2028\u2029]/.test(raw)) {
        return unsupported(start, "mixed string escapes");
      }
      const value: string = raw.includes("\\") ? parser.tokenValue : raw.slice(1, -1);
      for (const ch of value) {
        if (ch.length === 1 && /[\ud800-\udfff]/.test(ch)) return unsupported(start, "unpaired surrogate");
      }
      token.value = value;
    } else if (!identifier.test(raw) && !["{", "}", ",", ";"].includes(raw)) {
      return unsupported(start, "unsupported token or escaped identifier");
    }
    tokens.push(token);
  }
  return tokens;
}

// Declaration-only synchronous module reader. An export default expression
// evaluates a value; a local export aliases a binding. Neither is run here.
export function readModuleSyntax(source: string): ModuleSyntax {
  const tokens = tokensOf(source);
  const directives: Span[] = [], imports: ModuleImport[] = [], pending: PendingExport[] = [];
  const bindings = new Map<string, ModuleImport>(), publicNames = new Set<string>();
  let position = 0;
  const at = (raw: string) => position < tokens.length && tokens[position].raw === raw;
  const take = (expected?: string): Token => {
    const token = tokens[position++];
    if (!token || expected !== undefined && token.raw !== expected) {
      return unsupported(token ? token.start : source.length, "expected " + (expected || "token"));
    }
    return token;
  };
  const localName = () => {
    const token = take();
    if (!identifier.test(token.raw) || reserved.has(token.raw)) return unsupported(token.start, "expected local identifier");
    return token;
  };
  const endStatement = () => {
    if (at(";")) return take().end;
    const end = tokens[position - 1].end;
    if (position < tokens.length && !lineBreak.test(source.slice(end, tokens[position].start))) {
      return unsupported(end, "missing statement terminator");
    }
    return end;
  };
  while (position < tokens.length && tokens[position].value !== undefined) {
    const start = take().start;
    directives.push({start, end: endStatement()});
  }
  while (position < tokens.length) {
    const start = tokens[position].start;
    if (at("import")) {
      take();
      const local = localName();
      if (bindings.has(local.raw)) return unsupported(local.start, "duplicate import binding");
      take("from");
      const specifier = take();
      if (specifier.value === undefined) return unsupported(specifier.start, "expected module string");
      const entry = {start, end: endStatement(), local: local.raw, source: specifier.value,
        localSpan: span(local), sourceSpan: span(specifier)};
      bindings.set(local.raw, entry);
      imports.push(entry);
      continue;
    }
    take("export");
    if (at("default")) {
      const name = take(), local = localName();
      pending.push({kind: "default-expression", start, end: endStatement(), name: name.raw,
        local: local.raw, nameSpan: span(name), localSpan: span(local)});
    } else {
      take("{");
      const first = pending.length;
      do {
        const local = localName();
        let name = local;
        if (at("as")) {
          take();
          name = take();
          if (name.value === undefined && !identifier.test(name.raw)) return unsupported(name.start, "expected export name");
        }
        pending.push({kind: "local", start, end: name.end, name: name.value === undefined ? name.raw : name.value,
          local: local.raw, nameSpan: span(name), localSpan: span(local)});
        if (!at(",")) break;
        take();
      } while (!at("}"));
      take("}");
      const end = endStatement();
      for (let i = first; i < pending.length; i++) pending[i].end = end;
    }
  }
  // Resolve after the complete declaration list, including forward exports.
  const exports = pending.map(entry => {
    if (publicNames.has(entry.name)) return unsupported(entry.nameSpan.start, "duplicate export name");
    publicNames.add(entry.name);
    const binding = bindings.get(entry.local);
    if (!binding) return unsupported(entry.localSpan.start, "unresolved local binding");
    return {...entry, binding};
  });
  return {directives, imports, exports};
}
