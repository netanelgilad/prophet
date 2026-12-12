# P064 export of long scheduling histories

Root reproduced a serialization overflow on the existing 3,000-job budget
checkpoint, a 15,000-level cyclic record/array/map graph, and an accessor
under 10,000 records. All three failed on 01a953e. Preserve ordering, sharing,
function definitions, cycles and rejection of unsupported values while
eliminating native recursion over VM graph edges. Root owns the change, tests
and integration. Codex p064_review owns independent review.

Two full runs separately timed out in the preexisting P011 native oracle
before release. Preserve all original inputs, order, expected outputs and
timeout while reducing the maximum stdin payload. Check the entire suite
again on the combined frozen candidate.
