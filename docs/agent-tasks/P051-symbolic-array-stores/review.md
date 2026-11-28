# P051 review record

Previous goal turn made verified progress: P050 was published as49de0b9 with
successful exact-head CI. This continuation revalidated primary master and remote
master at that revision and found no active worker. Unrelated19 owner files were
hashed before implementation. The temporary pinned runtime was missing; Node
v24.21.0 was downloaded from its versioned release and its archive SHA256 checked
against that release's SHASUMS256.txt before extraction.

Root scoped persistent stores following P050's joined ordinary-array work.
Codex p051_implementation owns production and initial specs; p051_review owns
independent holdouts. Root owns integration/evidence/docs and reviews all changes.
No external worker/draft, reset credits or paid services are used.

The design adds current snapshot state to persistent heap entries and immutable
base-plus-store sequence snapshots. Concrete proved-present numeric stores retain
length and receiver identity, while slices capture a snapshot. Branch joins must
preserve stores. Root requested symbolic read-over-write in this increment rather
than unnecessarily rejecting all symbolic reads after a concrete store. Old
immutable-template summaries must decline changed snapshots until proven valid.

Root caught a positive presence-guard test with a known-nonempty default domain;
its input must include length0 for meaningful guard evidence. Independent baseline
had10 expected write-assertion failures and2 passing controls (native24 executions
and throwing RHS), logged at /tmp/p051-review-red-corrected.log. An earlier reviewer
Jest callback-return artifact is a harness issue, not a production failure.
Implementation, full semantic review and validation remain in progress.

Implementation baseline had8 expected write-restriction failures and1 passing
native-control test (/tmp/prophet-p051/stores-red.log). Initial green run hit a
Jest helper returning its context; corrected harness only, not a semantic defect.
Independent first16 holdouts passed15 and found the new recursive-summary stop
used a legacy plain Error. The new guard must use UnsupportedAnalysisError to
preserve reached state; unrelated legacy errors are not silently migrated.

Root rejected silently replacing the prior2..32 mutable-loop input domain with a
length2 example. Restored ordinary exploration exceeded30seconds and its owned
Jest process was stopped (/tmp/prophet-p051/original-domain.log), not counted as
a pass. The same2..32 domain now has an explicit200-step exploration contract:
unfinished outcomes remain visible and each reached leaf retains the store. A
separate fixed-length case proves ordinary execution without claiming induction.

Implementer self-review found that exceeding the join-union cap after branches
ran could drop their reached state. Dedicated join errors now preserve branch
contexts/effects in unfinished outcomes; independent tests cover disjoint unions
over the cap. Root additionally required preservation of known abrupt completions
(particularly guest exceptions), rather than replacing every leaf with unknown.
Final semantic review of that correction remains pending.

Final join-cap review preserves thrown/returned/break/continue outcomes rather
than concealing known completions. Independent30 holdouts pass, including a
guest-throw/normal pair, two guest throws with uncaught diagnostics, and direct
return/break/continue leaves. Only normal continuation leaves become boundaries;
leaf contexts retain both effects and stores. When all leaves are abrupt there
is no execution boundary, though joining still returns a fork/common-base tuple.
Consumers must inspect the fork's leaf states. Seven production paths and all
specs are frozen for final independent validation.

Initial frozen independent validation passed8 suites/149 tests and typecheck with
unchanged hashes, but root's subsequent own-property audit found a soundness
issue: map-only presence returned false for dense symbolic indices, including
newly written positions. Four independent holdouts confirmed false proofs
(/tmp/p051-review-presence-red.log:4failed30passed). The prior approval is
superseded and preserved in independent-review-pre-presence.json. Shared presence
must derive from the symbolic view length before/after stores, including uncertain
and absent positions, slices and conditional snapshots. Enumeration APIs remain
explicitly unsupported for symbolic layouts; they do not fabricate empty keys.

The presence correction first removed false proofs but left a valid slice-offset
relationship unknown. Canonical absolute-index versus root-length comparison
restored the parent-guard correlation without a new general arithmetic rule.
Root also required tests guarded by the clipped slice's own length: preserve an
already-known local comparison before falling back to its equivalent root form.
Both representations describe the same dense own-index semantics.

The corrected own-presence version passed8 suites/156 tests and typecheck with
unchanged hashes, preserved in independent-review-pre-shared-presence.json. Root
then tested the operation chain: an own-presence guard on a clipped slice must
authorize its corresponding store/read. Two holdouts failed: store stopped at
unproved local presence and read remained unknown. The shared index-presence
predicate must be reused by concrete reads/stores as well as own inspection,
with operation-specific admission checks retained. This is a consistency fix,
not a new input restriction or general arithmetic rule.

The shared own/read/store predicate fixed both integration holdouts. An extra
dynamic clipped-index probe still cannot reuse a freshly reconstructed equivalent
integer sum against remembered order facts. This pre-existing generic precision
gap retains its original domain/source and red proof evidence in remaining-precision.md;
it is not silently narrowed or mislabeled a counterexample. Root commissioned
read-only design for the next generic reasoner increment while P051 validates.

Final refreshed independent validation:8 suites/159 tests passed in36.024seconds
in one command, typecheck exited0, all16 source/spec hashes unchanged. The39
independent holdouts include all reopened presence/read/store chains and capped
join effects/known failures. Root reviewed the final pure shared predicate and
all production/spec changes. No outstanding blocker in the declared P051 domain;
the separate dynamic safe-integer guard precision gap remains documented. Full
frozen-source suite and audit follow.

Full frozen-source validation at510e7cc:230 suites/6332 tests passed in219.086
seconds,46 historical skips unchanged; typecheck exited0. Source/test hashes
remained unchanged. The following commit records documentation/evidence only,
including four gap scans and the complete upstream skip inventory. Publication
requires exact-candidate CI success followed by fast-forward integration.
