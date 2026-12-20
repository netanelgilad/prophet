# P208 review

Codex exec_review independently checked 1b4a43ac. Root verified all changed
file hashes after replay onto 5ebcc125d85a0cb1ce41efe693cc7808d17639bf as 5248f74.

Review checked 362 focused cases and 284 active upstream modes. All 61 newly active files pass. An obsolete expectation rejecting local symbols disagrees with the pinned Node version and remains inactive. Contradictory nonempty Map and WeakMap snapshots now stop before use.

[Independent evidence](independent-review.json) and [validation](evidence.json).
