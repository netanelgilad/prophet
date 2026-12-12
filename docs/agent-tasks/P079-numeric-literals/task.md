# P079 numeric literal fidelity

Codex p074_review corrected the parser using original token spelling.
[Integer precision and symbolic controls](../../../test/numeric-literals.spec.ts)
cover nearest rounding, overflow, negative zero, static keys and the
global parseInt comparison uncovered during P077. See [initial survey](red-candidates.json),
[final survey](candidates.json) and [implementation](implementation.json).
