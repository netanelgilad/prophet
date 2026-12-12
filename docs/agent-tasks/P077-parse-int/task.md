# P077 ordered parseInt coercion

Codex p075_reduce extended [the existing spec](../../../test/parse-int.spec.ts)
and surveyed [all pinned global parseInt cases](candidates.json).
[Initial results](red-candidates.json) and [implementation](implementation.json)
cover primitive and ordinary-object input and radix conversions, guest
exceptions and finite choices. Root integrated the absent DEBUG_FD path
and corrected delete reference handling after observing an extra host read.
