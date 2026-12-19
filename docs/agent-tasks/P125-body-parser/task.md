# P125 — Body-parser import and parser demand

Compare four delayed imports with the pinned runtime and verify that a symbolic skipped read retains the callable export in the CLI graph.

Codex lookahead_review replaced the callable-target rejection with direct observation of the lazy parser exports.
