# P059 — Addition assignment and shared effectful addition

Root contract v3,2026-11-30. Basebacf7ad (P058 frozen source; full validation and
publication pending). Worktree
`/Users/netanelgilad/.codex/worktrees/p059-addition-assignment/prophet`, branch
`agent/p059-addition-assignment`. Root may fast-forward P058 evidence-only commits
before source freeze. node_modules points to isolated P058 dependencies; no installs
or package changes. Read AGENTS, agent-workflow, symbolic-runtime, roadmap,
implementation-gaps and [detailed scope](scope.md). This task implements += only,
with shared effectful binary addition. Other compound/logical operators stay open.

## Ownership and outcome

Implementation: src/ASTResolvers.ts, src/operators.ts, src/conversion/toNumber.ts
(optional ordinaryNumberHint reader preserving existing default callers), new
src/operators/addition.ts; new src/Object/symbol-protocol.ts extracting the P058
typed lookup and src/regexp/protocol.ts retaining its thin wrapper/diagnostics;
new test/addition-assignment.spec.ts;
test/control-flow.spec.ts same-input += rejection migration;
test/sirv-custom-ignore.spec.ts restoring ORIGINAL completion requirements;
test/test262.spec.ts whole-file activation. Reviewer owns
new test/addition-assignment-review.spec.ts. Root owns docs/ledger/wiki/evidence,
full regression and integration/push. Ask before wider production/test ownership.
Do not edit P058 worktree, refactor plain '=' timing or broaden host assumptions.

Restore original desired spec from
/tmp/prophet-p058/sirv-desired-complete.spec.ts.txt (hash recorded in P058 target
restoration artifact). SAME single:true/index.html, custom ignore, /PRIVATE404 and
/public fallback200; assert normal setup/listen/request/stream/response, body,
MIME/header/cache state and exact filesystem paths/effect order. Restore conditional
valid/malformed pattern success/error join, not merely separate concrete witnesses.
P058 frontier tests do not satisfy these outcomes. Report any next shared blocker
without changing inputs or treating a replacement frontier as completion.

## Semantics and adversarial acceptance

Capture the LHS reference once, read its old value before RHS evaluation, perform
addition after RHS, then write through the original reference and return computed
result. Preserve callee/base/key/reference identities through RHS rebinding, eval
bindings, alias mutation and changed array index/length. Identifier missing/TDZ
errors precede RHS; const write failure follows RHS and conversion effects. Member
getters/embedding read/write hooks must run in correct order; no reread after write.
Generic property-key conversion, descriptors/accessors and existing host/array
write domains remain separate gaps. Within admitted concrete keys, known nullish
+= receiver should either receive the correct guest TypeError before RHS or an
explicit classified unsupported boundary, never a fabricated normal result.
Do not alter '=' behavior to achieve this. Unmodeled key conversions stay explicit.

Shared addition first completes left ToPrimitive(default), then right, even if the
left is already a string. Only then choose string concatenation or numeric addition.
Reuse ordinaryNumberHint for ordinary objects without custom symbol hooks; do not
send an object through ToNumber before deciding dispatch. Symbol/default-Date
exotica, wrappers, array/function conversion and BigInt remain explicit reached
boundaries unless a separately reviewed reusable implementation is authorized.
Unknown partial symbols/prototypes cannot establish hook absence. Reuse VM calls,
branches, persistent store and error state. Keep primitive/number fast paths and
existing pure plus helper precision, including numeric solver/minimum/update callers;
do not add needless eager branch expansion to pure numeric paths.

Required cases: x+=(x=10,2); computed base/key evaluated once; old object value
coerces after RHS mutation but old primitive remains a snapshot; conversion lookup
order/noncallable fallback/throw/original receiver; const failure after both
conversion callbacks; binary + same behavior; Booleans/null/undefined/string/number
mixtures; NaN/infinities/-0+-0/-0+0/string -0/overflow; symbolic known proofs AND
unknown outcomes. Finite receiver/key/operand choices, admitted symbolic dense
index stores, aliases, untouched bindings and prior snapshots must stay correlated.
Typed stops retain latest state and normal/throw siblings and cannot be caught as
language errors. Do not turn unsupported Number/String representations into guessed
values. Existing concatenation/solver resource limits remain recorded, not global
work/allocation guarantees.

## Spec-first and upstream gates

Add primary/native intended and boundary specs and capture correct baseline red
before production. Reviewer captures independent baseline red and releases the
production writer. Follow [scope.md](scope.md) sources and exact37 += whole-file
inventory among408 compound files. Audit all37 unmodified files, add complete
passing candidates and retain exact residual metadata/execution frontiers; no new
skips/trimmed upstream snippets. Include applicable full binary-addition cases.

Pinned runtime /tmp/prophet-node-24.21.0/node-v24.21.0-darwin-arm64/bin/node;
PROPHET_NODE_BINARY same executable. Existing Yarn3.1.1 Jest command, --runInBand.
Run focused specs/types; original min/loop-min and P052/P053 symbolic-index/store
regressions are mandatory. Save exact commands/status/log hashes and owned-file
hashes in /tmp/prophet-p059/implementation-handoff.json. Stop edits for final review.
Root handles full suite/typecheck, four scans, complete historical skip inventory,
exact-head CI and fast-forward master publication, preserving all owner files.

## Shared lookup and native discrepancy clarifications

Root approved extracting generic typed symbol protocol lookup rather than copying
a third operation-local traversal. Preserve P058 slot/absence/prototype/cycle/depth
behavior and diagnostic strings through the existing RegExp wrapper; addition uses
the generic helper with its own label. Legacy readWellKnownSymbol behavior stays
unchanged. Include full RegExp/startsWith/includes regression review and tests.

A preliminary native observation disagrees with Test262 A6.4_T1 on eval introducing
a nearer var after LHS reference capture. Confirm independently; preserve specified
ECMAScript reference behavior if confirmed, record precise pinned-Node discrepancy
and outcomes as a compatibility gap, and never claim that oracle agrees. Host API
pinning is distinct from ECMAScript/Test262-directed language semantics. No unrelated
eval backend repair, lowered domain or recognition of the example is authorized.

## Actual method lookup correction (root-origin, reviewer red)

An own @@toPrimitive=undefined can finish symbol lookup before valueOf/toString
lookup reaches a partial or cyclic prototype. Reviewer reproduced legacy error
and host stack overflow, while valid own valueOf controls on those SAME chains
complete. Root authorizes optional classified bounded readMember policy propagated
only through actual prototype traversal, and an optional ordinaryNumberHint reader
with unchanged default behavior for other callers. Addition opts in. Check depth/
cycle before recursion; preserve actual getter/hook effects/throws and current
prototype state. Do not catch-and-classify arbitrary errors by message or preflight
an unused chain. Include exact/overbound, conditional prototype and mutation between
valueOf/toString lookups. Other legacy read paths remain explicit gaps.
