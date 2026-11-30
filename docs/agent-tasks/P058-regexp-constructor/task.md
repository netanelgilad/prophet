# P058 — RegExp construction and sirv custom ignores

Root contract v3, 2026-11-30. Base45e9953a76a79f94c5212afbdd052237d4b7f802
(P057 published after successful CI46492494378). Worktree
`/Users/netanelgilad/.codex/worktrees/p058-regexp-constructor/prophet`, branch
`agent/p058-regexp-constructor`. Direct Codex implementation and independent
review; root alone integrates/pushes. Read AGENTS, agent-workflow, symbolic-runtime,
roadmap, sirv-target and P056/regexp-followup before implementation.

## Outcome and ownership

Implement reusable RegExp call/construct semantics using the generic construct
hook, independent syntax validation and existing bounded matcher. Advance the
unchanged pinned sirv custom-ignore setup and request paths. This is neither
full RegExp matching nor full package/all-path coverage.

Implementation owns new src/regexp/{constructor,syntax,protocol}.ts,
src/regexp/{RegExp,intrinsic}.ts, src/execution-context/ESInitialGlobal.ts,
src/string/{startsWith,includes}.ts and src/Object/wellKnownSymbols.ts only for shared
classified cycle/depth lookup bounds. Primary specs:
test/{regexp-constructor,regexp-syntax,sirv-custom-ignore}.spec.ts;
necessary same-domain migrations in regexp-literals/string-startswith/string-includes specs;
test/test262.spec.ts activation. Ask root before any further owned path.
Reviewer owns test/regexp-constructor-review.spec.ts. Root owns dependency,
lockfile, all docs/provenance, full validation and publication. No source rewrites,
new runners, weakened input domains or arbitrary target execution.

## Semantic requirements

Follow ECMAScript2025 RegExp constructor/RegExpAlloc/RegExpInitialize/IsRegExp
and pinned Node24.21.0 concrete controls. Sources:
https://tc39.es/ecma262/2025/multipage/text-processing.html#sec-regexp-pattern-flags
https://tc39.es/ecma262/2025/multipage/abstract-operations.html#sec-isregexp
https://github.com/eslint-community/regexpp/releases/tag/v4.12.2

Order: IsRegExp; call-only constructor identity shortcut; internal branded fields
or regexp-like source/flags reads; newTarget prototype read/allocation; pattern
ToString; flags ToString; invalid-flags check; pattern validation. Brand and
IsRegExp are distinct. Branded @@match=false still copies original internal fields;
call(r) may return r, new always resets fresh lastIndex. Explicit flags skip the
regexp-like flags read. Extra arguments evaluate but do not coerce.

Use actual intrinsic @@match callable capability with guarded invocation, declared
own absence by symbol identity and current prototype traversal. Actual own values
win. Preserve inherited hooks, constructor mismatch, property effects/throws and
finite choices. Never invent blanket symbol absence or expose descriptor fiction.
Share IsRegExp with startsWith/includes so their previous intrinsic shortcuts do not diverge.
Keep ordinary/exotic conversion limitations explicit, reached state and symbolic
siblings intact. Source-dependent guest SyntaxError messages remain unknown.

Use exact installed regexpp4.12.2 (Unicode17), zero dependencies, minimal typed
CommonJS adapter for TS3.3. No native RegExp guest validation/matching delegation.
Catch only established regexpp syntax errors as guest SyntaxError. Invalid flags
must be determined before unknown/oversize pattern rejection, after BOTH
conversions. Allowed letters dgimsuvy, no duplicates, u/v mutually exclusive.
Keep syntax and matching limits separate: valid unsupported matching syntax can
construct and must stop only if matching is reached.

Before validator invocation bound source to512 UTF-16 units and at most32 total
raw opening markers '(' plus '[' (not a precise nesting limit). The total bound
also stops sequential, escaped and class-literal markers; it conservatively bounds
actual group and v-set recursion without fragile lexical assumptions. Prevent the
recursive duplicate-named-group BranchID path with at most one raw '(?<' prefix,
excluding '(?<=' and '(?<!' lookbehind. Count escaped/class-text occurrences too.
This also stops multiple distinct names and harmless text; document/test these
explicit incomplete grammar boundaries rather than claiming exact depth/name
analysis. No class/escape scanner can hide real prefixes from these raw counts.
Reject any raw contiguous ASCII decimal run with numeric value above2147483647
as unsupported before the validator, allowing leading zeros. This conservative
admission also affects literal/escaped/class/name digits. It prevents a documented
Node/regexpp quantifier-ordering disagreement; it is not a JavaScript restriction.
Never emit guest SyntaxError for a resource/unsupported guard. Boundary/error
precedence and state before rejection are part of acceptance.

## Required specs and evidence

First capture primary and independent red before production changes; inspect
failures against pinned native controls. Cover identity/cloning, omitted/empty/
undefined/null inputs, all flags, duplicate/unknown/u+v flags, malformed syntax,
valid unsupported matcher grammar, +/- boundary lengths/opening-marker counts and named-group
adversaries. Include `[[](?<n>a)|(?<n>b)` and sequential version, v nested sets,
and escaped duplicate names. Include callback throws/mutations, prototype lookup
before conversion, symbolic success/error/stopped siblings and must-remain-unknown
inputs. Dynamic prototype/metadata admission is a boundary, never a fabricated fact.

Unchanged sirv single:true, ignores:["^/private(?:/|$)"] must construct with i:
/PRIVATE missing route avoids SPA fallback; /public serves index fallback.
Assert actual setup/listen/request/stream/response outcomes, original filesystem
paths/effect order, malformed pattern setup and symbolic success/error siblings.
Pinned native files/request adapter are controls, not transport or all-path proof.
Existing Unicode/decode/default-ignore/Brotli/dev paths remain regressions.

Scope correction after first candidate: the EXACT single:true/index.html target
now reaches unchanged sirv build.js107 ctype += string, an existing shared language
boundary. Preserve desired completion red evidence and the same inputs, assert the
new exact frontier and separate malformed-pattern witness; retain the original
conditional program as OPEN at the legacy untyped frontier, and leave request
completion explicitly OPEN for separate P059 compound assignment. Do not substitute
a non-HTML filename to bypass it. This narrowed deliverable does not satisfy the
original target; it advances construction and identifies its next prerequisite.

Activate complete unmodified relevant Test262 constructor files. Audit relevant
constructor families including every attempted candidate, activation and remaining
metadata/execution frontier; no new skips. Run affected specs/types with pinned
Node via existing Yarn Jest commands. Save exact commands/status/log hashes and
all owned-source hashes in /tmp/prophet-p058/implementation-handoff.json; stop edits
for independent review. Report every residual/changed guard and migration for root
gap backlog/wiki/roadmap updates. Full suite/types, four deterministic scans,
complete historical skip inventory and exact candidate CI precede publication.
