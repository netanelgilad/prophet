# P061 semantic review

The root implemented this host extension. Codex p061_review supplied
[ten independent cases](../../../test/cli-process-env-review.spec.ts).
[Review evidence](independent-review.json) covers 25 suites and 350 tests,
typecheck and five stable hashes. Root checked the CLI schema, expression
work bounds and materialization order, process aliases, prepared inputs and
the partial property model. [Full validation](evidence.json) uses the same
files. This host change adds no language cases or historical skips.

The actual CLI graph retains a single Boolean controlling NODE_ENV. The native
oracle runs unchanged tiny-invariant separately with production and development
values. The symbolic result keeps the lazy callback uncertain until projected
under the flag, then matches both the native callback flag and exact message.
A separate pinned control covers declared absence. Six unsupported reads,
writes or inspection operations preserve a completed sibling and preceding
output, with no entry into guest catch handlers.

A declaration models initial read facts. It neither configures native runtime
flags nor records all reads as distinct effects. The CLI validates inputs,
while the embedding layer trusts its typed configuration. Open symbolic text
may include non-POSIX values. See [limits and upstream candidates](../../node-process.md#declared-processenv-reads).

Local full suite and typecheck used 1ad237a. Replaying that private commit
over the P060 documentation and evidence yielded cd8f7f8 with identical src
and test code. The seven-file P060 change was already present in c638860.
