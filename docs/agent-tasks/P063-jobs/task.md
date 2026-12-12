# P063 FIFO scheduling origin

For the nested helper demonstrated in P062, the network call has a direct
interpreted caller. Deferred submission occurs after return. Preserve which
actual enqueue caused the later effect, including across nested scheduling,
while retaining actual dynamic frames and serialized identities.

Codex p063_jobs owned runtime, graph projection and job-origin specs. Root
owned the P062 package checks. Codex p063_review independently reviewed both.
The original branch started at 1ad237a and advanced to 93dfd20 for the P062
controls. [Implementation](implementation.json) and [review](independent-review.json)
include the original hashes. The reviewed 01a953e became 4cec189 after linear
integration. P063 and P064 share a [validation and publication candidate](../P064-graph/review.md).
