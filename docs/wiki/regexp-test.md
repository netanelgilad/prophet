# Bounded Boolean RegExp matching

Worker-verified 2026-10-13; independent review pending. Exact revision, commands,
hashes and self-corrections: [P007 evidence](../agent-tasks/P007-regexp-test/evidence.json).

A literal's `.test` is one lazy shared nonconstructible intrinsic. Keep its read
admission separate from property mutation: the instance allows inherited `test`
but explicitly rejects writes. The original intrinsic exec is private, so ordinary
RegExp execution cannot observe custom dispatch; borrowed callable exec and custom
embedding layouts stop. Do not use a broad object type check as a RegExp brand.

[test](https://tc39.es/ecma262/multipage/text-processing.html#sec-regexp.prototype.test)
checks the object receiver before ToString. RegExpExec checks the brand after
conversion/exec lookup. RegExpBuiltinExec coerces lastIndex even without g/y.
Do not skip interpreted valueOf effects just because the local index is then
ignored. Use shared `bindNormal` to checkpoint every reached conversion and keep
normal siblings beside throws or analysis boundaries. String conversion must
establish absence of inherited Symbol.toPrimitive before using the shared
ordinary converter. Arrays/functions are explicitly excluded from input/index
conversion before it begins: their shared default converters still raise legacy
errors that would lose completed siblings. Customized array/function conversion
is also outside this narrow domain. Native generator continuation alone does not preserve forks.

For flagless Boolean existence without backreferences/lookaround, an epsilon NFA
can discard ordered backtracking priority and captures. This is not a reusable
ordered match-result engine: g/y exposes the endpoint, and backreferences expose
captures. Reject those domains until separately implemented. Parse the entire
bounded pattern before searching, including branches that might never be tried
by a concrete ordered matcher. UTF-16 code units and explicit whitespace tables
avoid a native matching backend/Unicode-database dependency; Cherow's earlier
native compilation remains a separate parser boundary.

Budget empty compiler visits as well as emitted states: nested repetitions of
empty groups can use large work with a tiny NFA. Bound source before preparation,
nesting before recursion, counts before expansion, states before insertion and
matching/range scans explicitly. Deduplicate epsilon work on enqueue. Budget
stops must not become false, guest exceptions or lastIndex resets. The per-call
bounds do not cover arbitrary coercion, symbolic frontier growth or the parser.
Native differential controls also need host timeouts: an ambiguous nonmatch can
stall the native oracle even when the VM's NFA is bounded. Use short deterministic
native cross-products plus separate long VM resource probes.

The unchanged sirv factory now reaches String.trim in mrmime.lookup. Classifying
that missing intrinsic at ordinary lookup preserves the EMFILE sibling; broad
noncallable assertions would discard it. This is application progression, not
completed headers/factory/server/request coverage. See
[the precise grammar, caps and upstream candidates](../regexp-literals.md) and
[executable specs](../../test/regexp-test.spec.ts).

Jest's default discovery also treats a production file named `test.ts` as a test
suite. Name intrinsic implementation modules by role (`intrinsic.ts` here);
focused spec runs alone do not catch that discovery failure. The full suite
exposed it before handoff, despite all behavioral tests passing.

## Ordered endpoints

Boolean existence alone cannot locate split points. The [ordered matcher](../../src/regexp/matcher.ts)
uses explicit priority and a shared work budget across sticky probes.
Split advances past empty matches according to UTF-16 rules, preserves the
caller regexp's lastIndex and stops when the intrinsic layout is uncertain.
The unchanged [debug import](../debug-target.md) exercises this path.

For [wildcard exclusions](../debug-target.md#excluding-a-namespace), the
replacement, first UTF-16 unit and the remainder of the string all matter.
A correct regexp can still be put in the wrong list if an index read
incorrectly proves absence. Equal operation names across choices can
represent one history with conditional arguments.
