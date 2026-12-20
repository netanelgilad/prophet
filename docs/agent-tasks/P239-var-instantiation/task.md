# P239 — Batch creation of hoisted variable bindings

Reduce persistent environment copies during ordinary function calls without changing initializer order or existing bindings.

Codex exec_review grouped missing bindings before initializer evaluation.
