# P146 — Shared Buffer prototype and inherited instance checks

Ensure the exposed Buffer method is shared by filesystem values and that instanceof uses the inherited function hook.

Codex root enabled the shared prototype and corrected inherited writes, unclassified instance checks and a stale Object assignment expectation.
