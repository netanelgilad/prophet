# P061 declared process environment reads

Root scope and evidence for the experiment on c638860. Initial primary red on
the P059 checkout, followed by the P060 fast-forward before implementation.
The root owns CLI parsing, runtime composition, the process model, CLI scenario
tests, evidence and publication. Codex p061_review owns independent controls.

Run unchanged tiny-invariant 1.3.3 from a CLI script under a single declared
production/development flag. Require agreement with two pinned Node children
on lazy callback behavior and thrown message. Preserve the identity of named
values across the graph, global process and the imported process. The target
must receive only declared values. Distinguish explicitly absent, empty, open
and undeclared names. Unmodeled reads, writes, replacement and enumeration
must retain unfinished paths and prior effects. Keep the preexisting default
when no process section is supplied. Validate inputs within the existing
bounded JSON grammar and preserve the generic graph protocol.

The initial two scenarios failed at the old top-level process input rejection.
The root added invalid-input controls, then integrated partial reads through
the shared host model. See [contract](../../node-process.md#declared-processenv-reads)
and [independent checks](independent-review.json).
