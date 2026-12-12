# First-match reasoning and has-flag

[Array controls](../test/array-indexof.spec.ts) ·
[Independent checks](../test/array-indexof-review.spec.ts) ·
[CLI package tests](../test/cli-environment.spec.ts)

The shared Array.prototype.indexOf implementation captures length before
converting fromIndex. Conversion may mutate elements or their prototypes.
A zero length skips position conversion. An out-of-range start skips lookup.
At each reached key, establish presence before reading. A hole can inherit
a value, while an own undefined shadows the prototype. Comparison is strict.
NaN never matches and signed zeros compare equal. Only a miss continues.
This allows an open value to have uncertain membership while ruling out
a later occurrence as the first hit when the earlier occurrence is identical.

Finite arrays, joined layouts, ordinary data array-like receivers and concrete
primitive strings have support. Open lengths and positions, segmented or
unmodeled layouts, custom primitive hooks, exotic receivers and indexed access
hooks can stop. The model visits up to 4,096 positions per invocation across
branches. Each path admits 16 unresolved position continuations. Indexed
prototype traversal admits 128 objects. Shared classified conversion lookups
retain their separate 256-object limit. These are analysis budgets.

In the verified has-flag 3.0.0 fixture, the CLI supplies arguments
`-v --color "" é -- --quiet --color`. A named Boolean selects the query
`color` or `quiet`. The former finds an earlier occurrence before the
terminator. The latter sees only a later occurrence and returns false.
The initial answer is uncertain. Pinned Node runs verify each outcome.
An explicit executable path prevents an open first argument from introducing
extra matches. No flag parser is embedded in Prophet.
