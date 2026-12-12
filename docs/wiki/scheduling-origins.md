# Following a queued effect

[Runtime contract](../interpreted-activations.md#fifo-scheduling-origins) ·
[Validation](../agent-tasks/P064-graph/review.md)

Inspect the current activation for a direct caller. Follow scheduledBy to
the enqueue activation when the current work came from a FIFO job. Its parent
is an earlier enqueue cause. A queued identity does not establish delivery.
A missing record does not prove that no earlier event caused the work.

Keep graph traversal independent of the guest's stack. Reserve identities
before descendants and resume each container after its current child. Visit
a map key's descendants before its value and finish ordinary fields before
definition metadata. This preserves existing traversal-local IDs even in
cyclic histories.
