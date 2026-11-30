# P053: persistent symbolic-index stores

Base9a4690256d79bc87333552c286ce17bf7c837b1d, P052 final candidate.
Branch agent/p053-symbolic-index-stores; worktree
/Users/netanelgilad/.codex/worktrees/p053-symbolic-index-stores/prophet. Root must publish P052
before integrating this increment. Shared runtime stays use-case agnostic.

Implement proved-present symbolic numeric integer index overwrites on dense
unknown-length numeric arrays. This advances the adversarial stable-compaction
roadmap through reusable mutable sequence semantics; arbitrary-length loop
induction is not part of this increment. Keep the original length0..5, index0..3,
elements[-10,10] domains for primary proofs, with broader bounded controls.

Spec first. Capture receiver and evaluated numeric key before RHS; evaluate RHS
once, then fetch the receiver's current heap snapshot in the resulting context.
`a[i]=(i=j,99)` uses original key; `a[i]=(a=b,99)` uses original object;
`a[i]=(a[j]=7,99)` preserves inner mutation and outer last-write-wins. A thrown
RHS performs no outer write. Unsupported stores retain all reached RHS effects.

Admit proved nonnegative uint32 integer indices with actual-view presence using
shared presence reasoning and existing receiver/indexed lookup compatibility.
Nonnumeric values, unproved presence, length changes and unmodeled descriptors
remain explicit boundaries, not guessed writes. Preserve previous concrete-index
support and repeat overwrite capacity. No enumeration/narrowing of symbolic keys.

Proposed representation: bounded ordered immutable {index,offset,value,guard}
records over a single immutable base, fresh snapshot identity per update. Both
concrete and symbolic reads fold records in order; latest matching active write
wins. Use exact safe-integer position equivalence (P052 comparison inference is
not global strictEquality), preserving offset and numeric -0 key semantics.
Never add base membership/template facts to selected replacement values; old
reads and slices retain their old facts. Aliases observe current heap snapshot;
slice mutations are isolated from parent and other slices. No global caching of
context-simplified store reads.

Joins: shared prefix by record identity/provenance, not resemblance; preserve
order of each divergent tail, gate each tail by branch guard AND old record guard.
Inactive writes may be inbounds only under their guard: do not demand unconditional
presence or leak branch knowledge. Later writes follow both joined tails. Retain
throw/return/boundary outcomes and reached state when join budget is exceeded.

Bound admission fact scans, log length, normalization, guard-DAG/fold/join work
and allocations before preparation. Keep128 stored-record capacity unless a
specific reviewed reason changes it; safely supersede unconditional identical
keys so repeated concrete overwrite behavior is retained. Do not silently discard
conditional history. Existing arbitrary solver/tree recursion remains documented.
Keep mutated snapshots excluded from immutable collection/counter/min summaries.

Specs: same-key write/read and assignment result; aliases and unchanged length;
old snapshots; independent two-key last-write-wins with equal/different/unknown
controls; concrete reads after symbolic stores and symbolic reads after concrete
stores; nested joins and later overwrite; shifted slice writes; reconstructed
safe keys; saved read bounds versus fresh read unknown; RHS capture/order/throw;
negative/fractional/out-of-range keys, NaN/infinite replacements, numeric signedzero,
receiver/prototype metadata; budgets with retained state. Pinned Node controls
must have witnesses inside the declared domain. Preserve all original min proofs.

Implementation owns src/array/symbolic.ts, src/ASTResolvers.ts, necessary closely
related shared runtime paths after explaining need, test/symbolic-index-stores.spec.ts,
and any existing rejection migration that this increment actually supports.
Reviewer owns test/symbolic-index-stores-review.spec.ts and independent semantic
review. Root owns docs/evidence/audits/integration. No worker commits/pushes.
Full suite/typecheck, complete gap/skip reconciliation and exact-candidate CI
precede root fast-forward publication to master. No owner-file changes.

Graph evidence must inspect serialized current/old snapshot identities and ordered
store keys, values and guards through encodeGraph; preserve direct roots/nodes
contract. This is inspection, not a claim of executable snapshot resumption.
