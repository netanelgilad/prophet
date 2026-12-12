# P086 — Express handler names and dispatch

Import express 4.22.1's unchanged Layer module with debug 2.6.9,
ms 2.0.0 and path-to-regexp 0.1.13. Compare a normal handler and a
throw selected by one symbolic FAIL flag. Recover function names from
their creation site, including default bindings and computed methods.
See [archive hashes](packages.json) and [implementation](implementation.json).

Root added the package checks and integrated Codex p074_review’s name implementation.
Codex p074_filter independently verified the result.
