# Equivalent safe-integer guard reuse

Known precision gap, not a counterexample or semantic requirement to remain
unknown. Input: dense finite numeric array a with symbolic length0..5 and elements
in[-10,10], integer i in[0,3]. The following proof is true in JavaScript:

```js
const t = a.slice(1);
let proof = true;
if (i + 1 < a.length) {
  proof = t[i] >= -10 && t[i] <= 10;
}
```

The numeric presence predicate reconstructs the same exact offset sum, but the
current order solver remembers the earlier guest arithmetic value by identity.
It does not generally reuse a fact whose endpoint is an equivalent, freshly
constructed safe-integer expression. The symbolic indexed read therefore stops
with unproved presence. The original input domain is retained in a typed-boundary
regression; desired true-proof red evidence is /tmp/prophet-p051/shared-indexed-red.log.
No input narrowing or special array/function recognizer is an acceptable fix.

Next increment: bounded, reusable equivalent-safe-integer endpoint reasoning over
remembered order facts. Preserve IEEE rounding, NaN/infinity exclusions and work
budgets; independently test invalid affine rewrites, swapped comparisons, fresh
unrelated inputs and the original minimum performance/proofs. P051 supports direct
view-length guards and concrete own-presence guard/read/store consistency while
this distinct guard-equivalence gap remains open under SYM-001.

Read-only design review proposes an optional comparison fallback after existing
order checks: collect bounded primitive facts once, normalize each operand once
with existing safe-integer endpoint machinery, reuse equivalent explicit truth
facts and traverse a small local order graph. Keep global value identity unchanged
and avoid per-edge calls into the general solver. A false remembered comparison
may be reused but must not become a reversed order edge when NaN is possible.
Counters cover fractional/unsafe arithmetic, unrelated inputs, branch isolation,
signed zero, work exhaustion and old minimum runtime. This design is not yet code.

## P052 follow-up

The P052 comparison fallback addresses this exact program/domain; its spec now
requires normal completion and a true proof. The historical description above
records the P051 boundary and red evidence. See [P052 review](../P052-safe-integer-guards/review.md)
for current validation status and the [wiki](../../wiki/safe-integer-guards.md)
for bounded inference and residual limits.
