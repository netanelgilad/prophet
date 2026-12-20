import { ExecutionBudgetError, UnsupportedAnalysisError } from "../execution-context/analysis-failure";

// Boolean UTF-16 matching without flags, or ASCII matching with i only.
// When path priority is unobservable, an epsilon NFA computes the same existence result
// as ordered ECMAScript backtracking. It must NOT be reused for exec or g/y.
// Bounds are checked before parsing/expansion/allocation; epsilon closure and
// matching are iterative. Work counts compiler visits (including empty nodes),
// state visits and character-set tests, not just successful transitions.
const limits = { source: 512, depth: 32, repeat: 128, states: 1024, input: 4096, work: 200000 };
export function regexpBoundary(detail: string): never {
  throw new UnsupportedAnalysisError("RegExp.test is not yet supported: " + detail);
}
function budget(detail: string): never {
  throw new ExecutionBudgetError("RegExp.test exceeded its " + detail + " budget");
}
type Range = [number, number];
type SetPart = { ranges: Range[]; invert: boolean };
type AtomSet = { parts: SetPart[]; invert: boolean };
type Node = { kind: "set"; set: AtomSet } | { kind: "start" | "end" } |
  { kind: "sequence" | "alternative"; children: Node[] } |
  { kind: "capture"; child: Node; slot: number } |
  { kind: "negativeLookahead" | "positiveLookahead"; child: Node } |
  { kind: "reference"; slot: number } |
  { kind: "repeat"; child: Node; min: number; max: number; lazy: boolean; firstSlot: number; pastSlot: number };
const singleton = (code: number): SetPart => ({ ranges: [[code, code]], invert: false });
const digit = (c: string) => c >= "0" && c <= "9";
const whitespace: Range[] = [[9, 13], [32, 32], [160, 160], [5760, 5760],
  [8192, 8202], [8232, 8233], [8239, 8239], [8287, 8287], [12288, 12288], [65279, 65279]];

class NeedsOrderedMatching extends Error {}

class Parser {
  private highestReference = 0;
  private index = 0;
  captureCount = 0;
  constructor(private source: string, private ignoreCase: boolean,
    private boundary = regexpBoundary, private exhausted = budget, private mode: "boolean" | "length" | "captures" = "boolean") {}
  private character(code: number): SetPart {
    if (this.ignoreCase && code > 127) return this.boundary("ignoreCase non-ASCII pattern characters");
    return singleton(code);
  }
  parse(): Node {
    const node = this.disjunction(0);
    if (this.index !== this.source.length) return this.boundary("pattern syntax");
    // Decimal escapes above the final capture count have Annex B
    // interpretations. Never truncate them to a shorter reference.
    if (this.highestReference > this.captureCount) return this.boundary("legacy decimal escapes");
    return node;
  }
  private disjunction(depth: number): Node {
    if (depth > limits.depth) return this.exhausted("nesting");
    const choices: Node[] = [];
    do {
      const children: Node[] = [];
      while (this.index < this.source.length && this.peek() !== ")" && this.peek() !== "|") {
        const firstSlot = this.captureCount;
        const atom = this.atom(depth);
        const c = this.peek();
        if (c === "*" || c === "+" || c === "?" || c === "{" && this.bracedQuantifier(this.index)) {
          if (atom.kind === "start" || atom.kind === "end") return this.boundary("quantified assertion");
          this.index++;
          let min = c === "+" ? 1 : 0, max = c === "?" ? 1 : Infinity;
          if (c === "{") {
            min = this.integer(); max = min;
            if (this.peek() === ",") {
              this.index++;
              max = this.peek() === "}" ? Infinity : this.integer();
            }
            if (this.peek() !== "}" || max < min) return this.boundary("repetition syntax");
            this.index++;
          }
          const lazy = this.peek() === "?";
          if (lazy) this.index++;
          children.push({ kind: "repeat", child: atom, min, max, lazy, firstSlot, pastSlot: this.captureCount });
        } else children.push(atom);
      }
      choices.push({ kind: "sequence", children });
      if (this.peek() !== "|") break;
      this.index++;
    } while (true);
    return { kind: "alternative", children: choices };
  }
  private peek(): string { return this.source[this.index] || ""; }
  // The matcher accepts only non-Unicode patterns. Annex B treats { as a
  // literal unless a complete {n}, {n,} or {n,m} starts here. Recognize the
  // shape before applying numeric budgets, even for long literal digit runs.
  private bracedQuantifier(at: number): boolean {
    let index = at + 1;
    if (!digit(this.source[index])) return false;
    while (digit(this.source[index])) index++;
    if (this.source[index] === ",") {
      index++;
      while (digit(this.source[index])) index++;
    }
    return this.source[index] === "}";
  }
  private integer(): number {
    if (!digit(this.peek())) return this.boundary("repetition syntax");
    let value = 0;
    while (digit(this.peek())) {
      value = value * 10 + Number(this.source[this.index++]);
      if (value > limits.repeat) return this.exhausted("repetition");
    }
    return value;
  }
  private atom(depth: number): Node {
    const c = this.source[this.index++];
    if (c === "(") {
      let slot: number | undefined;
      let assertion: "negativeLookahead" | "positiveLookahead" | undefined;
      if (this.peek() === "?") {
        this.index++;
        const marker = this.source[this.index++];
        // Only the ordered matcher can discard assertion-local alternatives.
        if (marker === "!" || marker === "=") {
          if (this.mode === "boolean") throw new NeedsOrderedMatching();
          assertion = marker === "!" ? "negativeLookahead" : "positiveLookahead";
        }
        else if (marker !== ":") return this.boundary("lookaround or named groups");
      } else if (this.mode === "length") return this.boundary("capturing groups");
      else if (this.mode === "captures") {
        if (this.captureCount >= 32) return this.exhausted("capture count");
        slot = this.captureCount++; // Number by opening parenthesis, before nested groups.
      }
      const child = this.disjunction(depth + 1);
      if (this.source[this.index++] !== ")") return this.boundary("group syntax");
      if (assertion) return { kind: assertion, child };
      return slot === undefined ? child : { kind: "capture", child, slot };
    }
    if (c === "\\" && digit(this.peek()) && this.peek() !== "0") {
      if (this.mode === "boolean") throw new NeedsOrderedMatching();
      if (this.mode === "length") return this.boundary("backreferences without captures");
      let number = 0;
      while (digit(this.peek())) {
        number = number * 10 + Number(this.source[this.index++]);
        if (number > 32) return this.boundary("legacy or oversized decimal references");
      }
      this.highestReference = Math.max(this.highestReference, number);
      return { kind: "reference", slot: number - 1 };
    }
    if (c === "^") return { kind: "start" };
    if (c === "$") return { kind: "end" };
    if (c === ".") return { kind: "set", set: { parts: [{ ranges: [[10, 10], [13, 13], [8232, 8233]], invert: true }], invert: false } };
    if (c === "[") {
      const invert = this.peek() === "^";
      if (invert) this.index++;
      const parts: SetPart[] = [];
      while (this.index < this.source.length && this.peek() !== "]") {
        const first = this.classPart();
        if (this.peek() === "-" && this.source[this.index + 1] !== "]") {
          this.index++;
          const last = this.classPart();
          if (first.invert || last.invert || first.ranges.length !== 1 || last.ranges.length !== 1 ||
              first.ranges[0][0] !== first.ranges[0][1] || last.ranges[0][0] !== last.ranges[0][1] ||
              first.ranges[0][0] > last.ranges[0][0]) return this.boundary("legacy character-class ranges");
          parts.push({ ranges: [[first.ranges[0][0], last.ranges[0][0]]], invert: false });
        } else parts.push(first);
      }
      if (this.source[this.index++] !== "]") return this.boundary("character-class syntax");
      return { kind: "set", set: { parts, invert } };
    }
    if ("*+?".includes(c) || c === "{" && this.bracedQuantifier(this.index - 1)) {
      return this.boundary("quantifier syntax without an atom");
    }
    return { kind: "set", set: { parts: [c === "\\" ? this.escape(false) : this.character(c.charCodeAt(0))], invert: false } };
  }
  private classPart(): SetPart {
    const c = this.source[this.index++];
    if (c === undefined) return this.boundary("character-class syntax");
    return c === "\\" ? this.escape(true) : this.character(c.charCodeAt(0));
  }
  private escape(inClass: boolean): SetPart {
    const c = this.source[this.index++];
    if (!c) return this.boundary("escape syntax");
    if ("dDwWsS".includes(c)) {
      const kind = c.toLowerCase();
      const ranges: Range[] = kind === "d" ? [[48, 57]] : kind === "w"
        ? [[48, 57], [65, 90], [95, 95], [97, 122]] : whitespace;
      return { ranges, invert: c !== kind };
    }
    if ("^$\\.*+?()[]{}|/- ".includes(c)) return this.character(c.charCodeAt(0));
    const control: { [name: string]: number } = { f: 12, n: 10, r: 13, t: 9, v: 11 };
    if (Object.prototype.hasOwnProperty.call(control, c)) return this.character(control[c]);
    if (c === "b" && inClass) return this.character(8);
    if (c === "0" && !digit(this.peek())) return this.character(0);
    if (c === "x" || c === "u") {
      let value = 0;
      for (let i = 0; i < (c === "x" ? 2 : 4); i++) {
        const h = this.source[this.index++];
        const digitValue = h ? "0123456789abcdef".indexOf(h.toLowerCase()) : -1;
        if (digitValue < 0) return this.boundary("hex escape syntax");
        value = value * 16 + digitValue;
      }
      return this.character(value);
    }
    return this.boundary("backreferences, assertions, control or identity escapes");
  }
}

function accepts(set: AtomSet, code: number, ignoreCase: boolean, tick: () => void): boolean {
  // For ASCII non-Unicode Canonicalize, a letter's equivalence class
  // contains exactly its upper/lower forms. Test both against the ORIGINAL
  // range before either part or whole-class complement. Folding endpoints
  // would incorrectly erase punctuation from ranges such as [A-z].
  const partner = !ignoreCase ? code : code >= 65 && code <= 90 ? code + 32 :
    code >= 97 && code <= 122 ? code - 32 : code;
  let included = false;
  for (const part of set.parts) {
    let within = false;
    for (const range of part.ranges) { tick(); if ((code >= range[0] && code <= range[1]) || (partner >= range[0] && partner <= range[1])) { within = true; break; } }
    if (within !== part.invert) { included = true; break; }
  }
  return included !== set.invert;
}

type State = { kind: "accept" } | { kind: "split"; next: number; other: number } |
  { kind: "start" | "end"; next: number } | { kind: "set"; set: AtomSet; next: number };

export function matches(source: string, input: string, ignoreCase = false): boolean {
  if (source.length > limits.source) return budget("source length");
  if (input.length > limits.input) return budget("input length");
  // Caps precede every preparatory scan. Non-ASCII input remains an explicit
  // boundary even where a particular pattern might not inspect that character.
  if (ignoreCase) for (let i = 0; i < input.length; i++) {
    if (input.charCodeAt(i) > 127) return regexpBoundary("ignoreCase non-ASCII input characters");
  }
  let tree: Node;
  try {
    tree = new Parser(source, ignoreCase).parse();
  } catch (error) {
    if (!(error instanceof NeedsOrderedMatching)) throw error;
    const match = orderedCaptureMatcher(source, input, ignoreCase);
    for (let position = 0; position <= input.length; position++) {
      if (match(position)) return true;
    }
    return false;
  }
  let remaining = limits.work;
  const tick = () => { if (--remaining < 0) budget("work"); };
  const states: State[] = [];
  const add = (state: State) => {
    if (states.length >= limits.states) return budget("state count");
    states.push(state); return states.length - 1;
  };
  // Compiler depth is at most three frames per admitted group, plus one repeat.
  // Every visit is charged even when no state is emitted (e.g. (){128}{...}).
  const compile = (node: Node, next: number): number => {
    tick();
    if (node.kind === "set") return add({ kind: "set", set: node.set, next });
    if (node.kind === "start" || node.kind === "end") return add({ kind: node.kind, next });
    if (node.kind === "sequence") {
      let head = next;
      for (let i = node.children.length - 1; i >= 0; i--) head = compile(node.children[i], head);
      return head;
    }
    if (node.kind === "alternative") {
      let head = compile(node.children[node.children.length - 1], next);
      for (let i = node.children.length - 2; i >= 0; i--) head = add({ kind: "split", next: compile(node.children[i], next), other: head });
      return head;
    }
    if (node.kind === "repeat") {
      let head = next;
      if (node.max === Infinity) {
        const split = add({ kind: "split", next, other: next });
        states[split] = { kind: "split", next: compile(node.child, split), other: next };
        head = split;
      } else for (let i = node.min; i < node.max; i++) head = add({ kind: "split", next: compile(node.child, head), other: head });
      for (let i = 0; i < node.min; i++) head = compile(node.child, head);
      return head;
    }
    throw new Error("Invalid internal RegExp syntax node");
  };
  const start = compile(tree, add({ kind: "accept" }));
  let pending = new Set<number>();
  for (let position = 0; position <= input.length; position++) {
    // Add a fresh unanchored start at each UTF-16 position. All candidates at
    // the same position share closure work; nullable cycles visit each state once.
    pending.add(start);
    const stack = Array.from(pending), seen = new Set<number>(pending);
    const next = new Set<number>();
    const enqueue = (id: number) => { if (!seen.has(id)) { seen.add(id); stack.push(id); } };
    while (stack.length) {
      tick();
      const state = states[stack.pop()!];
      if (state.kind === "accept") return true;
      if (state.kind === "split") { enqueue(state.next); enqueue(state.other); }
      else if (state.kind === "start") { if (position === 0) enqueue(state.next); }
      else if (state.kind === "end") { if (position === input.length) enqueue(state.next); }
      else if (state.kind === "set" && position < input.length) {
        const code = input.charCodeAt(position);
        if (accepts(state.set, code, ignoreCase, tick)) next.add(state.next);
      }
    }
    pending = next;
  }
  return false;
}

// Consumers of match lengths alone must still reject observable captures.
export function orderedMatcher(source: string, input: string, ignoreCase = false) {
  const match = ordered(source, input, ignoreCase, "length");
  return (start: number) => {
    const result = match(start);
    return result && result.end;
  };
}

export type CaptureMatch = { end: number; captures: (string | undefined)[] };

// Sticky UTF-16 offsets, captures in opening-parenthesis order. The full
// match is input.slice(start, end), separate from the numbered captures.
export function orderedCaptureMatcher(source: string, input: string, ignoreCase = false) {
  return ordered(source, input, ignoreCase, "captures");
}

// A LIFO worklist implements ordered backtracking. Every transition, including
// returning from a group or a repeat, goes through the worklist. Only the
// parser and character tests are shared with the Boolean NFA.
function ordered(source: string, input: string, ignoreCase: boolean, mode: "length" | "captures") {
  function boundary(detail: string): never {
    throw new UnsupportedAnalysisError("Ordered RegExp matching does not yet support " + detail);
  }
  function exhausted(detail: string): never {
    throw new ExecutionBudgetError("Ordered RegExp matching exceeded its " + detail + " budget");
  }
  if (source.length > limits.source) return exhausted("source length");
  if (input.length > limits.input) return exhausted("input length");
  if (ignoreCase) for (let i = 0; i < input.length; i++) {
    if (input.charCodeAt(i) > 127) return boundary("ignoreCase non-ASCII input characters");
  }
  const parser = new Parser(source, ignoreCase, boundary, exhausted, mode);
  const tree = parser.parse();
  // Charge the complete scan, including unsuccessful starts, to one budget.
  let remaining = limits.work, slots = 262144, units = 65536;
  const tick = () => { if (--remaining < 0) exhausted("work"); };
  type Span = [number, number] | undefined;
  type Registers = ReadonlyArray<Span>;
  type Continue = (position: number, values: Registers) => void;
  const initial = new Array<Span>(parser.captureCount).fill(undefined);
  // Backtracking branches share snapshots. Copy only at writes and resets.
  function copy(values: Registers) {
    if ((slots -= values.length) < 0) exhausted("capture slots");
    return values.slice();
  }
  return (start: number): CaptureMatch | undefined => {
    if (!Number.isInteger(start) || start < 0 || start > input.length) return undefined;
    const stack: (() => void)[] = [];
    const push = (step: () => void) => {
      tick();
      if (stack.length >= 8192) exhausted("pending continuations");
      stack.push(step);
    };
    function visit(node: Node, position: number, values: Registers, next: Continue, index = 0) {
      if (node.kind === "set") {
        if (position < input.length && accepts(node.set, input.charCodeAt(position), ignoreCase, tick)) {
          push(() => next(position + 1, values));
        }
      } else if (node.kind === "start" || node.kind === "end") {
        if (position === (node.kind === "start" ? 0 : input.length)) push(() => next(position, values));
      } else if (node.kind === "alternative") {
        for (let i = node.children.length - 1; i >= 0; i--) push(() => visit(node.children[i], position, values, next));
      } else if (node.kind === "sequence") {
        if (index === node.children.length) push(() => next(position, values));
        else push(() => visit(node.children[index], position, values, (end, updated) =>
          visit(node, end, updated, next, index + 1)));
      } else if (node.kind === "reference") {
        const span = values[node.slot];
        // Forward and nonparticipating references consume the empty string.
        const size = span ? span[1] - span[0] : 0;
        if (position + size > input.length) return;
        if (span) for (let i = 0; i < size; i++) {
          tick();
          const left = input.charCodeAt(span[0] + i), right = input.charCodeAt(position + i);
          if (left === right) continue;
          if (!ignoreCase || (left | 32) < 97 || (left | 32) > 122 || (left | 32) !== (right | 32)) return;
        }
        push(() => next(position + size, values));
      } else if (node.kind === "positiveLookahead") {
        // Commit the first assertion success, keeping its captures but
        // discarding its pending alternatives and restoring the cursor.
        const outer = stack.length;
        push(() => visit(node.child, position, values, (_end, updated) => {
          stack.length = outer;
          push(() => next(position, updated));
        }));
      } else if (node.kind === "negativeLookahead") {
        // Resume with the original position and registers only after every
        // child path fails. A single match cancels that continuation and all
        // pending child paths, leaving outer alternatives intact.
        const outer = stack.length;
        push(() => next(position, values));
        push(() => visit(node.child, position, values, () => { stack.length = outer; }));
      } else if (node.kind === "capture") {
        push(() => visit(node.child, position, values, (end, updated) => {
          const saved = copy(updated);
          saved[node.slot] = [position, end];
          push(() => next(end, saved));
        }));
      } else if (node.kind === "repeat") {
        const mayStop = index >= node.min;
        if (mayStop && !node.lazy) push(() => next(position, values));
        if (index < node.max) push(() => {
          // RepeatMatcher clears only captures inside this atom on each
          // attempt. The stop continuation retains the previous iteration.
          const cleared = node.firstSlot === node.pastSlot ? values :
            copy(values).fill(undefined, node.firstSlot, node.pastSlot);
          visit(node.child, position, cleared, (end, updated) => {
            // Reject an empty optional iteration without discarding sibling alternatives.
            if (!mayStop || end !== position) visit(node, end, updated, next, index + 1);
          });
        });
        if (mayStop && node.lazy) push(() => next(position, values));
      }
    }
    let result: CaptureMatch | undefined;
    push(() => visit(tree, start, initial, (end, values) => {
      if ((slots -= values.length) < 0) exhausted("capture slots");
      result = { end, captures: values.map(span => {
        if (!span) return undefined;
        if ((units -= span[1] - span[0]) < 0) exhausted("capture text");
        return input.slice(span[0], span[1]);
      }) };
    }));
    while (stack.length && result === undefined) stack.pop()!();
    return result;
  };
}
