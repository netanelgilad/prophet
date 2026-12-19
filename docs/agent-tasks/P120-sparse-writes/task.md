# P120 — Sparse array writes at extreme indices

Keep work proportional to stored keys for lengths approaching 2^32. Preserve holes, present undefined, length normalization, truncation and symbolic siblings.

Root implemented sparse growth and activated the upstream cases. Codex exec_review corrected truncation and reverse after independent review.
