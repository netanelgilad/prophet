# P070 review

Root verified fresh data semantics, immutable heap overrides and joins.
[Initial review](review-89bd474.json) caught a host exception on an
unclassified flag. Convert each flag at its ordered read and stop only
that branch. [Recheck](review-53119a1.json) covers conversion order.
Full runs exposed four decodeURI controls that reached an unnecessary
prototype limit on assignment. A name with no descriptor anywhere in the
current heap can use ordinary assignment at that limit. The added deep
test failed before correction. Both suites now pass 118 tests. See the
[depth review](review-6dd8aee.json).

Two stale controls next exposed an array descriptor boundary and a newly
passing new-expression test. Replace the former with the classified stop.
[All 100 non-enumerable skip cases](non-enumerable.json) were surveyed
and both fully passing files activated. The incomplete runs were stopped
after failure. [Final review](independent-review.json) covers all 18 files
at 62c937b, and [validation](evidence.json) records the clean rerun.
[Package hashes](packages.json) cover both manifests, both JS entries and
vendor data. The native comparison used pinned 24.21.0 with explicit env.
