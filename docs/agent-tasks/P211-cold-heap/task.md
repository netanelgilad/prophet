# P211 — Cold loading of the heap and boxed primitives

Initialize the internal heap and boxing modules safely even when loaded before String registration.

Codex lookahead_review removed an initialization cycle in primitive boxing.
