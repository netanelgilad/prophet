# Reusing equivalent safe-integer guards

P052 extends shared relational comparison inference, not value identity. A guard
on `x + 1` can constrain a later comparison on `1 + x` or `(x + 2) - 1`
when the existing endpoint normalizer establishes integer inputs, safe bounds,
and exactness of every evaluated intermediate. This makes the P051 clipped-slice
proof complete on its unchanged domain; see
[test/symbolic-array-stores.spec.ts](../../test/symbolic-array-stores.spec.ts).

The optional fallback runs after ordinary comparison/order reasoning. It collects
primitive facts once, normalizes each distinct operand once, reuses explicit
comparison truth, and traverses a local order graph with equivalent endpoint
links. It never invokes the general Boolean solver per edge and never changes
sameNumber, stored values, or signed-zero identity. Caches are query-local.

A false comparison is reusable for equivalent operands but is not an order edge:
`!(x < y)` does not imply `x >= y` when NaN is possible. Independent equal-bound
inputs are not interchangeable. Fractional, infinite or unsafe intermediate
arithmetic does not justify algebraic reassociation. Counterexamples and pinned
Node checks live in [review specs](../../test/safe-integer-guards-review.spec.ts)
and [feature specs](../../test/safe-integer-guards.spec.ts).

Local limits:128 input/collected primitive facts,128 primitive-value visits,
64 comparison operands, normalization depth8, and8192 charged identity/alias/graph
operations. Normalization has its own bounded operand/depth/fact scans rather
than charging that same8192 counter. Graph edges are bounded by128 primitive
edges plus64*63 candidate pair edges; each traversal enqueues at most128 states.
Exhaustion declines optional inference, never supplies a guessed Boolean.
Inherited general solver work and total expression growth remain separate gaps.

Verified revision and final validation are recorded in
[P052 evidence](../agent-tasks/P052-safe-integer-guards/evidence.json).
This expands symbolic precision; it does not add JavaScript syntax, Node APIs,
or full package/incident coverage.
