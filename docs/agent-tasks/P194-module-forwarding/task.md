# P194 — Synchronous CommonJS export forwarding

Evaluate a nested .mjs wrapper with one static default import from a sibling .js or .cjs file and a local module.exports export. Preserve cache and failure identity in the persistent heap.

Codex root implemented the loader and integrated Codex exec_review’s exact sibling and ambiguous syntax regression cases.
