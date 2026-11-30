# P053 review record

Status: cumulative semantic review and frozen full validation accepted;
exact-head CI/publication follow the evidence commit.
Root selected the next mutable-sequence capability after P052's unchanged-domain
guard proof. Direct Codex implementer and independent Codex reviewer own disjoint
spec files; root owns docs, validation, gap reconciliation and publication.

Primary spec-first baseline:12 failures/1 native-control pass, recorded in
/tmp/prophet-p053/red.log. Current member-reference handling refuses symbolic
numeric assignment keys before the RHS. The task requires actual evaluation
order and retained effects, not merely replacement of the rejection message.

Root and independent read-only design reviews require captured receiver/key with
post-RHS current heap state, guard provenance, exact position equality, immutable
snapshots and preserved historical facts. A naive128-record joined log would
regress P051 when both branches overwrite the same80 concrete positions. Root
required preservation of its128-unique-concrete-position domain; the implementer
plans a concrete-only union merge alongside guarded symbolic histories.

Implementer also owns the representation-only migration of P051's graph fixture
from map entries to ordered records, preserving key/value/current/base/old heap
assertions. Reviewer owns only symbolic-index-stores-review.spec.ts and will
independently inspect this migration. No new security policy or host API is in scope.

## Resume audit — 2026-11-30

Previous goal turn made concrete progress: P052 implementation, review and full
validation completed; P053 red specs and an implementation draft were created.
The user's pause stopped work before P052 publication and P053 final review.
On resume root verified current worktrees, exact successful P052 CI and unchanged
source/log hashes, then fast-forwarded and pushed master9a46902. Both new agents
inherit draft specs rather than claiming independent authorship of those tests.
Fresh holdouts and final-source reruns remain independent review evidence.

## Source review and correction history

The pre-pause draft incorrectly treated two absent optional numeric IDs as the
same identity. Root and the then-independent reviewer both identified the code
path; the review's no-ID control failed before nonempty-ID checks fixed it.
That red result is /tmp/p053-review-noid-red.log. Separate corrections changed
guard traversal to height memoization with cycle checks, covering a shared
subtree reached along a deeper path, and bounded position expressions separately.
These corrections do not globally bound inherited symbolic solver traversal.

On resume the same shifted input key already compacted correctly. A new test of
140 writes using alternating i+1/1+i failed at the history cap: one failure and15
passes in /tmp/prophet-p053/resume-overwrite-red.log. The resumed implementer reused
shared proved position equality when compacting unconditional records. Conditional
records remain; branch-local equality cannot erase the alternate branch's history.
Four focused suites then passed99 tests in2.358 seconds; typecheck passed. The
new independent reviewer added12 fresh controls beyond33 inherited holdouts,
including branch-local compaction/rejoin, shared DAG depth/cycles, retained branch
state, invalid indices and negative-zero semantics. All45 review controls passed.
The original primary proof domain remains length0..5/index0..3/elements[-10,10].

Root inspected all production changes, the ordered graph migration and test
expectations. The implementation uses captured receiver/key with current post-RHS
heap, local positional equivalence, provenance prefixes and guarded branch tails.
Concrete-only joins retain prior128-position union support. Read folds do not add
immutable-base facts to replacements. The complete selected expression vocabulary
is visited by local depth/node checks; their scope excludes general attached
knowledge graphs and replacement-value expressions. No source/name recognizers
or native package execution were added. Final hash-bound independent regressions
and frozen full-suite evidence follow; publication is still gated on exact CI.

## Final independent validation

Twelve affected suites passed237 tests in62.162 seconds and typecheck passed.
All14 recorded source/spec hashes remained unchanged; root verified those hashes
and every recorded log hash before integration. Independent review approved the
final cumulative source. The original ten-symbol loop-min proof took2160ms in
this run. Full suite and publication remain separate gates.

## Full validation and final audit

Frozen source3d588d8 passed234 suites/6426 tests in258.63 seconds, with46
historical skips unchanged; typecheck passed. Source/spec hashes stayed stable.
This is an observed runtime, not a global complexity guarantee.

Four scans found928 guard lines,22 rejection-assertion lines and one skip marker.
New receiver/index admission and guard-depth/node limits map to SYM-002/SYM-004;
record/join guards preserve the residual capacities documented in the backlog.
Documentation matches include evidence patterns and shifted line numbers; the
final evidence records exact contents/hashes. The selected Test262 corpus remains
527 complete files/1045 variants, including43 parse files/85 variants, and the
complete46-file historical skip inventory is unchanged. No scope is closed from
these counts alone. Exact-candidate CI and root publication are the final gates.
