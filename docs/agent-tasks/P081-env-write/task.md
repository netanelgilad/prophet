# P081 environment assignment

Root Codex added [write and ordering controls](../../../test/cli-env-keys.spec.ts)
and [namespace projections](../../../test/debug-import.spec.ts). The first
run stopped at new and existing variable assignment. Preserve original
RHS identity, converted storage, key order, prior heaps and the attempted
operation even for a rejected write. Compare each branch against Node.
