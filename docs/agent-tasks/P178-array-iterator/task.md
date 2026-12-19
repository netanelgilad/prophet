# P178 — Conditional array iterator identity

Evaluate the receiver and symbol key in order. Preserve the array values method identity and allocate a fresh iterator reference on each call.

Codex root implemented computed iterator reads and calls. Review exposed opaque receivers and path-specific prototype changes that required additional guards.
