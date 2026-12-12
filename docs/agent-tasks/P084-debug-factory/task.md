# P084 terminal observations

Root added [compatibility and package checks](../../../test/debug-import.spec.ts)
for tty.isatty. Use launch facts only. Distinguish invalid inputs from valid
descriptors whose terminal state was never supplied. Keep reached attempts
visible and preserve a successful sibling. Initial logger creation stopped
at isatty and now reaches a left shift in namespace color selection.
