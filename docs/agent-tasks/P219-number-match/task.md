# P219 — Numeric pattern and replacement protocol lookup

Retain String.match pattern conversion through Number.prototype while honoring inherited protocol hooks.

Codex exec_review bisected and corrected the numeric intrinsic regression found during P214 review.
