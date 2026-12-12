# Combined P063 and P064 review

The [FIFO origin](../P063-jobs/review.md) and iterative graph walk ship together.
The original graph red produced three stack overflows. All 33 focused tests
passed after the change. [Independent review](independent-review.json) passed
17 suites and 186 tests plus typecheck. The [pinned CLI comparison](review-compare.json)
matched all 470,558 bytes from pico startup, including five node kinds and
seven interpreted definitions. The review on 01a953e became 9fdc680 after
the P062 documentation replay. No source or test contents changed in replay.

Two earlier full runs timed out on the same 75,466-byte object oracle input.
A focused retry passed, so the timeout alone does not establish its cause.
The root changed the existing matrix test to five batches per route with
the original 20-second child timeout. [Independent replay](batch-review.json)
verified all 1,350 ordered inputs and answers and byte-identical outputs,
with a maximum payload of 22,429 bytes. The test-only correction is 112fa7f.
The [combined validation](evidence.json) checks the final tree against both
reviews and this correction. No previously skipped tests were enabled,
disabled or replaced. These changes affect Prophet metadata and transport,
with no new Node or ECMAScript behavior.
