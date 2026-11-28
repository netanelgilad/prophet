# P052: reuse equivalent safe-integer comparison operands

Base7d21aa9 (P051 published after exact-head CI46114275685 succeeded).
Branch agent/p052-safe-integer-guards; worktree
/Users/netanelgilad/.codex/worktrees/p052-safe-integer-guards/prophet.
P051 remains frozen in its separate worktree. P052 addresses its demonstrated
clipped-slice root-guard precision gap without changing the input domain.

Implement an optional bounded generic comparison fallback after existing direct
and order checks. Reuse validated safe-integer endpoint normalization to identify
equivalent arithmetic operands across remembered comparison facts and order edges.
Keep global value identity unchanged; no array/function/source recognizers, general
IEEE reassociation, or global memoization across contexts. Collect facts once,
normalize each operand once, and bound preparatory scans/allocations and local
graph work. Never invoke the general solver recursively per edge. Decline optional
inference on exhausted budgets, keeping prior behavior.

Specs first: exact P051 source/domain (length0..5, integer index0..3), equivalent
x+1/1+x/(x+2)-1, reversed operands/operators, false guards, both rebuilt endpoints,
transitive inequalities, independent equal-bound inputs, context isolation, NaN,
infinity, fractional and unsafe intermediate arithmetic, signedzero preservation
and work caps. A remembered false comparison may be reused but does not establish
reverse order when NaN remains possible. Preserve all original minimum proofs and
review runtime observations; prior P049 repeated Boolean scans caused severe
regressions and must not be repeated. Replace the P051 diagnostic boundary with
its desired proof when supported; no narrowing/skipping.

Implementation agent owns shared symbolic source and test/safe-integer-guards.spec.ts
plus the P051 diagnostic migration. Reviewer owns a separate independent spec.
Root owns docs, audits, full validation, and exact-CI fast-forward publication.
No worker commits/pushes. Preserve unrelated owner files. Full semantic review,
full suite/typecheck and complete skip/gap audit required; language/host coverage
claims remain separate from symbolic inference proofs.
