# P056: guest construction failures and intrinsic construction dispatch

Base94b94a504347a86d2075d15c3af74849b286b3d3 (P055 final candidate; publication
precedes P056 integration). Branch agent/p056-intrinsic-construction; worktree
/Users/netanelgilad/.codex/worktrees/p056-intrinsic-construction/prophet.
Direct Codex implementation and independent reviewer; only root commits/pushes.
Implementation owns src/types.ts, src/Function/construct.ts, primary
 test/intrinsic-construction.spec.ts, required existing construction spec migrations
and test/test262.spec.ts. Reviewer owns test/intrinsic-construction-review.spec.ts.
Root owns docs/provenance/audits/full validation/integration. Request expansion of
source ownership only with a demonstrated dependency; preserve all other work.

Purpose: fix actual new-on-nonconstructor guest semantics, and supply the generic
construction mechanism required by unchanged sirv's next new RegExp(x,'i') step.
Today nonfunctions hit a host assertion. Also ordinary construction eagerly reads
prototype and fabricates self before calling the function, which cannot represent
RegExp call identity versus construction or its observable ordering. This increment
DOES NOT implement RegExp. The new hook initially has embedding/test consumers;
RegExp is its next planned production consumer. Be explicit about that boundary.

Spec first. After callee and argument evaluation, nonconstructor values produce
catchable guest TypeError rather than aborting analysis. Exercise all primitive
kinds currently representable, ordinary objects, unknown numeric/Boolean values,
nonconstructible functions and conditional constructor/nonconstructor choices.
Preserve argument effects, argument throws taking precedence, catch/finally,
caller this/environment, heap mutation and prior effects. Unknown unsupported
inputs remain honest boundaries; don't invent a constructor for them.

Add an optional internal construct(args, context, newTarget): BranchResult hook
on FunctionBinding, distinct from ordinary call implementation. Dispatch on that
capability before prototype reads/receiver allocation/this binding. newTarget is
the selected constructor identity, never inferred from self or source/name.
Nonconstructible and explicitly unsupported construction markers retain precedence.
Hooks own allocation and return object/abrupt/analysis completions. Do not apply
ordinary primitive-return fallback to hook results. Define and test invalid
embedding-hook returns as internal contract violations, not invented guest values.
Preserve caller this on completed leaves, branch knowledge, lexical environment,
heap/effects and throws. Stopped branches retain their EXACT reached context; a
nested callback boundary must not falsely unwind this/environment or run cleanup.
The dispatcher itself never fabricates/binds a receiver. No internal implementation detail is
added to public graph schema. Ordinary user constructors retain existing prototype
lookup, object/array/function replacement and primitive fallback semantics.

Use shared completion/branch/context operations. Inspect mapCompletions and
analysis-boundary capture to ensure new dispatch doesn't drop state or rewrite a
stopped branch into normal completion. Avoid no-op allocation before hook or
calling ordinary implementation after hook. No global newTarget plumbing, named
AST dispatch, Reflect.construct, subclass/Proxy or bound-constructor claims unless
actual reusable support is deliberately scoped and independently tested.

Primary and reviewer specs install ordinary modeled intrinsic fixtures and invoke
actual interpreted new/call source. Assert call vs construct distinction, forbidden
premature prototype access, explicit identity, argument evaluation before invalid
callee TypeError, conditional hook results/throws/budgets, current this and prior
heap/effects, and ordinary constructor regressions. Use pinned Node24.21.0 for
corresponding observable guest cases (RegExp can serve as an independent ordering
reference, not a modeled feature claim). No standalone sample runners.

Inspect complete unmodified Test262 candidates:
language/expressions/new/S11.2.2_A3_T1.js through A3_T5.js;
language/expressions/new/S11.2.2_A4_T4.js and A4_T5.js;
language/expressions/new/S11.2.2_A2.js as ReferenceError regression if not active.
Activate whole passing files, audit the remaining new-expression directory and
existing active inventory. Wrapper/shared unsupported cases remain recorded; no
trimmed upstream source, added blanket skips or arbitrary input narrowing.

Sources: ECMA2025 EvaluateNew, Construct and built-in [[Construct]] requirements.
Read exact source and spec. Generic builtin constructor hooks are implementation
machinery, not evidence of full construction/RegExp coverage. Full affected tests,
semantic review, full suite/typecheck, four gap scans and complete historical skip
inventory before exact-head CI and root FF master publication. Root retains all
broader Node/security, symbolic length/store-aware induction and callback goals.

Root-approved ownership expansion: src/math/Math.ts. The original raw properties
record has no modeled kind/identity, preventing a sound new Math guest error.
Represent its existing exact method values as a partial ESObject with unmodeled
ownership and missing-API/tag guards; do not turn missing Math methods into proven
absence or expose enumerable keys/incorrect '[object Object]' tagging. The known
Object.prototype relationship may be modeled explicitly. Include identity,
inherited valueOf/prototype, enumeration/tag boundaries and original symbolic
minimum proofs. Unclassified arbitrary embedding records remain unsupported.

Root correction: generic nonconstructor TypeError diagnostic text depends on the
source expression in pinned Node. Preserve known class/name with unknown string
message unless exact wording is modeled; do not manufacture 'Value is not a
constructor' or introduce source/name recognition. Apply consistently to the old
nonConstructible branch and test mandatory unknown message comparisons.

Second approved dependency: src/Object/wellKnownSymbols.ts and optional
WithProperties.knownAbsentOwnSymbols metadata. Partial Math needs a fact that its
OWN Symbol.hasInstance is absent while inherited lookup remains observable. Check
actual own slots first; use identity-key membership, never key-name recognition.
Only bypass the partial own-symbol guard for declared absent keys, then perform
normal modeled prototype traversal. Unknown prototype/undeclared-key boundaries
remain. Math declares hasInstance absence, not fake own undefined. Independent
own override, inherited-hook/effect, same-name-different-key and partial prototype
controls are required. Generic metadata describes actual own-absence knowledge,
not a whole object/prototype purity guarantee.

Reviewer identified preexisting Math.round raw-value representation debt during
expanded Math controls. Record it under existing library/value gaps for a dedicated
increment; P056 preserves its implementation and does not claim rounding support
corrected. Preserve only justified floor/random regressions in this increment.
