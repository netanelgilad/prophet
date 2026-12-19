# P124 — Lazy named getters on interpreted functions

Preserve getter identity and defer evaluation until a read. Invoke with the original receiver on inherited lookup and preserve assignment failures, thrown values, branch conditions and side effects.

Root implemented getter storage and invocation and corrected two guard gaps after review. Codex exec_review surveyed the pinned corpus and native variants.
