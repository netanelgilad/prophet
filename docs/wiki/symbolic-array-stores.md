# Persistent symbolic sequence stores

P051 extends unknown-length dense numeric arrays with bounded concrete-index
stores. The immutable base sequence remains a snapshot. Current per-object heap
state selects a newer snapshot; aliases share that state, while old slices and
old execution contexts retain their captured snapshot. New slices capture current
state. Never mutate the base read caches to model a write.

A stored value can exceed its base template bounds. Neither its old position's
member facts nor old quantified min/max facts may be attached to the replacement.
Unchanged positions should retain identity. Symbolic read-over-write selects the
replacement under index equality and the base element otherwise, including slice
offsets. Joined states must retain conditional stores rather than dropping new
heap metadata. Existing loop/counter/recursive summaries assume immutable templates
and need an explicit boundary on changed snapshots until their proofs are extended.

[Contract and review](../agent-tasks/P051-symbolic-array-stores/task.md).
Independent semantic review and final validation are recorded in the task. P053 follows with symbolic-index
stores below. Length changes, holes and mutation-aware loop induction remain separate
work; local work budgets do not establish a bound on all inherited reasoning.

P051 snapshots stored at most128 distinct absolute indices (including join union).
Repeated stores to one index overwrote its map entry. At a join limit, preserve
each branch's reached heap/effects and known abrupt completion; normal leaves
become analysis boundaries. The fork tuple's context is only its common base,
not a substitute for the actual leaf states.

Dense own-property presence derives from actual sequence length, not absence of
expanded property-map keys. Own checks, reads and stores share the same predicate:
retain a known view-length comparison, otherwise use its equivalent root-offset
comparison. This matters for clipped slices and for guards reused by subsequent
operations. Enumeration remains separately unsupported. P052 closes the demonstrated reconstructed safe-integer guard gap without
narrowing the slice proof domain; broader arithmetic equivalence remains partial.

## Symbolic-index stores — P053

P053 extends writes to proved-present symbolic integer indices.
The assignment captures receiver and key before its RHS, evaluates the RHS once,
then writes into the captured receiver's current heap state. This keeps inner
writes in `a[i] = (a[j] = 7, 99)` while preserving the original receiver and key
when the RHS changes their bindings. Throws do not perform the outer write.

Snapshots now contain ordered immutable records with index, offset, value and
guard. Concrete and symbolic reads select the latest matching active record,
falling back to the immutable base. Branch joins retain a shared provenance
prefix and guard each remaining tail; they do not leak branch facts or require
inactive records to be globally in bounds. Concrete-only joins retain the prior
128-position union capacity. Same bounds or two missing IDs never establish
index identity. Safe arithmetic equality is local to position comparison; it
does not rewrite number values or signed-zero identity. Repeated unconditional
writes with proved equal positions replace their redundant earlier record;
conditional records retain their guards even when they look similar.

A new sequence identity distinguishes each update, while old slices retain their
captured sequence. Current aliases share heap state. Replacement results acquire
no base template or collection-membership facts. Changed snapshots still decline
immutable min/counter/recursive summaries. The public inspection graph retains
ordered records and guards alongside old/current snapshot identities; this does
not establish executable resumption.

Local limits currently retain128 records,128 admission facts and256 indexed
terms. Stored guard expression graphs are checked for cycles,256 distinct nodes
and depth16; position expressions have64-node/depth8 admission. Shared subtree
height must count along deeper incoming paths. General solver knowledge traversal,
replacement-value expression growth and completion-tree recursion retain their
separate limits. Final source and validation status are in
[P053 review](../agent-tasks/P053-symbolic-index-stores/review.md).
