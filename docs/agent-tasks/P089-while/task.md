# P089 — bounded while loops

Evaluate the condition on entry and after each completed iteration,
including continue. Preserve effects from assignments in the guard,
abrupt exits, zero trips, aliases and unresolved symbolic paths. Reuse
the for driver without applying for-only loop summaries. Compare with
[pinned Node](native.json).

Codex p074_filter implemented and corrected the loop driver. Root added the real path compiler probe.
Codex p075_review reviewed both rounds.
