# P138 — Filesystem stream constructor identity

Retain the reference exported by fs and node:fs across module imports without executing stream operations.

Codex exec_review modeled fs.ReadStream as an opaque host function and moved the typed module guard into the filesystem model.
