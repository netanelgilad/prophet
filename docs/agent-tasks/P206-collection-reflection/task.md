# P206 — Collection property ownership and reflection

Distinguish registered methods, the size accessor and constructor prototype properties without calling the accessor during inspection.

Codex root added guarded reflection and corrected open-key failures after independent review. Codex lookahead_review surveyed and activated 26 previously passing hasOwnProperty cases.
