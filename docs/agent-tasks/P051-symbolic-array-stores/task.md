# P051: persistent stores into unknown-length numeric sequences

Base49de0b9; branch agent/p051-symbolic-array-stores; implementation worktree
/Users/netanelgilad/.codex/worktrees/p035-longcat-environment/prophet.

Continue the active runtime goal and mutable-sequence roadmap. Implement reusable
persistent overwrites at concrete proved-present indices of unknown-length dense
numeric arrays, with repeated writes, alias visibility, unchanged positions,
before/after slices and historical context isolation. Numeric stored values may
be symbolic and need not obey the base element template. Never preserve stale
bounds/collection facts at a changed position or mutate immutable sequence caches.
Length stays unchanged; opaque/symbolic writes and growth/truncation remain
explicit deferred work. Branch state must retain conditional stores or stop
explicitly, never discard them at joins. Existing loop/min/counter summaries must
not apply immutable-template assumptions to changed snapshots without proof.

Start with behavior specs and meaningful unknown/negative controls, pinned Node
oracles, relevant whole upstream files if additional concrete semantics are
added. Bound local overlay/copy/branch work; preserve effects before boundaries.
Independent full semantic review, complete gap scans/skip inventory, full suite
and typecheck, exact-head CI then root fast-forward publication to master.

Root owns task/specs/docs/evidence/publication. Implementation agent owns coordinated
production paths; independent reviewer owns a separate spec file. Preserve owner
website files and unrelated work. No external workers or paid services.
