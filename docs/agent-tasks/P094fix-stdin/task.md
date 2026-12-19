# Native RegExp corpus transport

The P092 Linux [validation run](https://github.com/netanelgilad/prophet/actions/runs/50538623177) stopped at spawnSync with E2BIG. The 115 selected regular expression files and harnesses occupied 139,699 bytes in a single argument. The same test ran locally on macOS. The expanded P094 selection occupies 461,608 bytes.

Root moved the JSON payload to standard input. The same pinned child parses the payload before running each source in its isolated context. No file, mode, timeout or harness was removed.

Codex uppercase_review compared the 14 native subprocesses on both sides of the change. The input and output hashes agree. The archive check covers 357 distinct RegExp files, two harnesses and 714 executions. See [independent review](independent-review.json) and [combined validation](evidence.json). The combined candidate supersedes the P092, P093 and P094 validation heads.

The standalone macOS rerun timed out in the separate P010 UTF-16 reference child. All 43 P010 tests passed on an immediate focused rerun with the original timeout. The 35 P007 checks passed independently. The complete release check for this correction runs in the combined direct-dispatch tree with P095 through P106. No standalone publication is intended.
