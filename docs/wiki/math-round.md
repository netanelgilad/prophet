# Rounding, unknown values and CLI consistency

P057 fixes the old malformed {number:...} result and unknown-to-NaN concretization.
Use shared ToNumber before primitive numeric computation, then wrap ESNumber.
An unknown .value is not JavaScript undefined; sending it to host Math.round loses
the symbolic input and manufactures NaN. Test mandatory analysis stops and prior
effects as well as concrete values. JSON numbers conflate NaN/infinities and erase
negative zero, so native oracles need explicit encodings. The nearest value below
0.5 is a useful adversary against floor(x+0.5); negative half ties also expose -0.

Native Math methods are callable but not constructible. Use builtin registration,
not a legacy raw implementation wrapper. new still evaluates arguments before the
TypeError, but must not run argument-object conversion inside the rejected method.
The CLI should consume shared intrinsics; a manually reconstructed facade drifts
when the core changes. Verify real CLI graph output and separate-run heap isolation.

[Contract](../math-round.md), [review](../agent-tasks/P057-math-round/review.md) and
executable specs bind these lessons. Open symbolic rounding, exotic conversions,
Number.EPSILON and broader metadata/Math APIs remain explicit gaps. Random's existing
symbolic range/independence model is unchanged, not a probability proof.
