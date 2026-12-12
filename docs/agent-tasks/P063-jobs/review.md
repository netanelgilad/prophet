# Review of scheduling identity

Seven original controls failed before implementation. A separate root replay
on a clean 93dfd20 also failed both nested-package scheduling assertions. A
first mixed working-tree run overlapped edits and is excluded. After the fix
all 18 job-origin and notifier tests passed. Independent review covered 36
suites, 442 tests and typecheck. [Eight hashes](independent-review.json) match
the reviewed FIFO change before the follow-on graph traversal update.

At enqueue a frozen record captures available current source, interpreted
activation and the previous scheduling record. The active queue and its
effects retain that identity. Different active records cannot merge. Return
and guest throw restore the previous cause. A stopped callback retains the
active record. The nested package checks prove that deferred submit links
to the earlier helper activation while a later external completion starts
without that FIFO cause. See [contract](../../interpreted-activations.md#fifo-scheduling-origins).

The broader run exposed a native matrix timeout. A targeted rerun passed.
Further investigation showed the queue could retain a history deeper than
the encoder could serialize. P063 is consequently integrated with the
[stack-safe traversal and combined regression run](../P064-graph/review.md).
