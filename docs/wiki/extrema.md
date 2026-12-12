# Numeric extrema

For two numbers known to exclude NaN, Math.min gives a lower bound and
Math.max gives an upper bound even if the winner is unknown. Strict order
can select an operand. A non-strict tie alone cannot distinguish +0 and -0.
Unknown NaN status prevents that order inference.

Evaluate all argument expressions before converting arguments in order.
Later conversion may still throw or mutate the heap after the mathematical
answer is already fixed. See [the checks](../../test/math-extrema.spec.ts)
and [the package path](../supports-color-target.md#numeric-override).
