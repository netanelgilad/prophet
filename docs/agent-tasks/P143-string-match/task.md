# P143 — Bounded String match dispatch

Dispatch String.prototype.match through the VM matcher. Preserve conversion and lastIndex effects for supported global and sticky patterns.

Codex lookahead_review implemented match and escaped spaces. Root corrected two partial descriptor bypasses found by uppercase_review.
