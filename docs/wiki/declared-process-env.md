# Declared process variables

[CLI example](../cli.md#declaring-a-starting-environment) ·
[Host contract](../node-process.md#declared-processenv-reads) ·
[Review](../agent-tasks/P061-declared-process-env/review.md)

Keep absence distinct from uncertainty. A null declaration establishes that
a read yields undefined. An empty string is present. An omitted key carries
no fact and stops a reached read. A symbolic string is present with unknown
contents. Never fill gaps from the analyzer's own environment.

Compile references once after expression validation. The same named choice
can control both a dependency's import-time initialization and a later
callback. Check that the unprojected answer is still uncertain, then compare
each projection against an independent native run. Avoid real secrets in
environment files because the modeled values appear in the graph.
