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
Independent semantic review and final validation are recorded in the task. Symbolic-index
stores, length changes, holes and mutation-aware loop induction remain separate
work; local work budgets do not establish a bound on all inherited reasoning.

Snapshots store at most128 distinct absolute indices (including join union).
Repeated stores to one index overwrite its map entry. At a join limit, preserve
each branch's reached heap/effects and known abrupt completion; normal leaves
become analysis boundaries. The fork tuple's context is only its common base,
not a substitute for the actual leaf states.

Dense own-property presence derives from actual sequence length, not absence of
expanded property-map keys. Own checks, reads and stores share the same predicate:
retain a known view-length comparison, otherwise use its equivalent root-offset
comparison. This matters for clipped slices and for guards reused by subsequent
operations. Enumeration remains separately unsupported. Reconstructed dynamic
arithmetic guards retain a documented generic precision gap; see the task.
