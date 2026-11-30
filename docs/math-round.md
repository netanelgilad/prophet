# Math.round and shared Math runtime (P057)

Math.round now returns VM Number values after shared interpreted ToNumber. It
handles fully known numbers and correlated finite concrete-leaf choices, including
NaN, infinities, signed zero and ties toward positive infinity. Ordinary conversion
methods execute in order with mutations, throws and branch effects preserved.
Extra argument expressions evaluate normally but their resulting values are ignored.
The elementary concrete Math.round computation happens only after a known-number
check; floor(x+0.5) is not substituted because it loses signed zero and can differ
near representable half values.

Open numeric or text-conversion results stop as explicit unsupported analysis after
prior conversion effects, retaining completed siblings. They never become NaN by
passing an absent value to the host. Equality facts on open inputs do not generally
materialize concrete choices; general symbolic rounding expressions, interval/
integer reasoning and correlated repeated-round inference remain open. Shared
exotic/Symbol/array/wrapper conversion limitations remain, including legacy untyped
errors; this increment does not make every shared boundary typed. No global
coercion/parser/branch/allocation work bound is claimed.

random and round now use modeled nonconstructible builtin bindings, like floor.
Direct captured aliases and inherited call work; new on either gives guest TypeError after argument
evaluation and before method execution/conversion. Partial function metadata stays
guarded, including bind/apply/name/length/prototype; older raw-wrapper observations
do not imply these broader properties are now modeled. Random still produces fresh symbolic numbers in[0,1); this is not a PRNG
state, probability distribution or guaranteed-distinct-output model.

The CLI now uses the same partial Math object instead of reconstructing a separate
floor/random facade. Round is available through runFile and bin/prophet.js. Persistent
heap writes remain isolated across runs, and earlier initial snapshots retain
original methods. Unknown API reads remain stops; direct stdout is still roots/nodes,
including a signed-zero primitive encoding, not an explanatory report wrapper.

[Primary](../test/math-round.spec.ts), [review](../test/math-round-review.spec.ts) and
[CLI](../test/cli-math.spec.ts) specs retain native controls with distinct encodings
for NaN/infinities/-0. Six complete Math.round Test262 files activate. A7 still needs
Number.EPSILON; three metadata files need propertyHelper.js and corresponding
metadata semantics. [Full candidate audit](agent-tasks/P057-math-round/upstream-candidates.json)
records all10 files without edits or new skips. See
[ECMAScript2025](https://tc39.es/ecma262/2025/multipage/numbers-and-dates.html#sec-math.round).
