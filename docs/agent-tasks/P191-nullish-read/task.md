# P191 — Nullish member read exceptions

Produce a guest TypeError after evaluating a computed key but before converting the key or evaluating call arguments. Preserve the native TypeError chain and unaffected branches.

Codex exec_review implemented nullish member and call failures. Review prompted a correction for mixed receivers with unsupported keys.
