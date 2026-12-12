# P071 review

[Implementation runs](implementation.json) cover selector ordering, fallthrough,
scope and [complete candidates](candidates.json). Root checked discrimination
before case scope, search past default, callback exits and strict Boolean
tests. [Initial review](review-6f83b2e.json) found that eval discarded
a switch result before an empty statement or trailing declaration.
Both regression tests failed before correction. The last value-producing
statement now supplies the result across declarations. Initializers still
run and can throw. Explicit undefined replaces the previous value.
[Recheck](review-27dfc2d.json) includes 18 independent probes.

The package probe progressed from a missing switch to five passing
conditional CI configurations. Root compared declared outcomes with pinned
Node. The [update experiment](../../transitive-update.md) reads addresses
and ports under the facts of each history. An unprojected field may remain
symbolic. The initial direct value assertion correctly failed. Source and
enqueue identities are checked in the decoded CLI graph.

Early full runs stopped on inherited P070 depth and stale rejection failures.
After migrating those controls, [final review](independent-review.json)
confirmed all 12 changed paths at 9d809a3 and the [union](review-union.json)
of both upstream selections. [Validation](evidence.json) covers the rerun.

Root replayed the reviewed changes over P070 documentation at bfc75d6.
The diff of source and executable tests against 9d809a3 is empty.
