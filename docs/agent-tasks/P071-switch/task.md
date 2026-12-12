# P071 switch dispatch and transitive update

Codex p071_switch owns shared syntax, execution, parser corrections and
whole Test262 coverage. Root owns the package scenarios, transitive fixture,
eval corrections and integration. Codex p071_review independently checks
the frozen changes. Keep package identity, conditional effects and unfinished
histories visible without runtime policy or external network traffic.

The [experiment](../../transitive-update.md) exercises a version change
two levels below the root manifest. Its local packages are test fixtures.
The vendor and network helpers are unmodified published artifacts.
