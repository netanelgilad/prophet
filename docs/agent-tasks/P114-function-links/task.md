# P114 — Persistent prototype links for interpreted functions

Keep a function’s internal prototype separate from its constructor prototype property. Preserve observed links in snapshots and through unrelated property writes and joins.

Codex uppercase_review added heap storage, branch joins and context-sensitive prototype readers.
