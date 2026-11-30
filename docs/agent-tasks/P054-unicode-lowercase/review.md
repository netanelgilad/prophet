# P054 review record

Status: frozen independent semantic acceptance; root publication checks pending. Root owns
documentation, provenance, audit and integration. The implementation and reviewer
agents have disjoint source/spec ownership in the P054 worktree; P053 is published; its worktree remains frozen.

The chosen increment removes an observed blocker in unchanged sirv3.0.2 and
mrmime2.0.1. Both existing Unicode cases must retain their source and input domains
while replacing stopped analysis with actual setup/request/response outcomes.
All symbolic-array and adversarial proofs remain regressions. Sequence length
changes and store-aware induction are still subsequent reasoning work.

Root verified official Unicode17 inputs and recorded byte counts/SHA256s under
docs/unicode-lowercase/sources.json. Pinned Node24.21.0 reports Unicode17.0 and
ICU78.3. Installed Unicode12 property data is unsuitable. The generated data must
be reproducible from those exact inputs, with accompanying Unicode license.

Independent preflight requires full scalar mapping/property comparison to pinned
Node, all lone surrogate units, original-input sigma context with Case_Ignorable
precedence over Cased, finite symbolic choices, conversion/effect order and
resource boundaries. The131072-unit output maximum is reachable using65536 U+0130
inputs; an over-output case within the supported input domain must not be invented
if the pinned maximum expansion is two units. Four complete Test262 files are
initial activation candidates; remaining files retain explicit whole-file reasons.

## First red evidence and newly reached package frontier

The first implementation red attempt exhausted host memory while Jest formatted
a large failed completion, not while proving a successful Unicode result. Compact
boundary assertions fixed diagnostics; the corrected red run had52 expected
feature failures/1237 passes/46 historical skips. Initial reviewer expectations
for repeated sigma and sigma-before-dotted-I were wrong in native Node and were
corrected before production; they are not VM defects. The corrected review red
contained25 expected failures and one passing native context oracle. Large
historical diagnostic logs remain local and are hashed without printing them.

Full lowercase implementation advanced development-mode Unicode dispatch to the
expected response. Cached setup now passes mrmime and reaches another unchanged
statement at sirv/package/build.js:163: name.normalize(). Shared normalize still
rejects non-ASCII text. The desired cached-completion assertion failed in
/tmp/prophet-p054/implementation-green1.log (1288 passes/1 failure/46 skips).
Root independently inspected that source and normalize.ts. Preserve the original
cached filename/request domain, expected native response and reached boundary;
its initial completion requirement remains OPEN. P054 does not claim cached
dispatch complete. Unicode normalization is a separate shared semantic increment
per the playbook; no ad hoc identity rule or package rewrite substitutes for it.

P053 was published on resume at4ec3987 after exact-head CI46479535248 passed;
remote readback and all19 owner-file hashes were verified.

## Frozen independent acceptance

Implementation and review were direct Codex agents, with root semantic review;
no inherited external-worker output is attributed as new work. Independent final
run passed12 suites /1403 tests /46 historical skips and typecheck. All18 bound
source/spec/provenance hashes stayed unchanged;8 new upstream variants passed.
Evidence: /tmp/p054-independent.json. Regeneration and same-length corruption
checks, all1,112,064 scalars and2,048 lone surrogate units passed. Root inspected
helper/generator/conversion and original-domain sirv migrations, including normal
listen/request/stream/response completion assertions. The cached observation is
not an independent desired-completion red; implementation retained that red.

Decision: accept shared bounded Unicode lowercase and completed development-mode
scenario. Cached application target is explicitly PARTIAL at normalization, with
its original completion requirement open. Root full-suite/typecheck, four audits,
skip inventory and exact-candidate CI precede publication. No trust/concurrency
gate relaxation or all-path package claim follows from these results.

## Full-suite migration correction

Initial full run at04849a6 passed234 suites/6483 tests and failed2 older
P009/P012 assertions still requiring the removed Unicode lowercase boundary;
46 historical skips unchanged, types passed. This was a migration omission, not a
new production defect. Root preserved both original input sets/native controls,
asserted correlated completed values and final mutation count in P009, and actual
mrmime results for every original P012 filename. No production source changed.
Both migrated suites passed57 tests. The failed full run remains hashed evidence;
independent migration review and a new full run bind the corrected source.

Independent correction acceptance at a1562a4 passed both suites /57 tests with
six source/spec hashes unchanged; production matches the earlier review. See
migration-review.json. Root's correction is disclosed, not a hidden holdout.

## Final root validation

Frozen correction a1562a4 passed236 suites /6485 tests,46 historical skips,
in231.928 Jest seconds; typecheck0. Full src/test hashes stayed unchanged. Four
scans produced928 guards,22 assertions,1 skip marker and3134 boundary matches.
The complete Test262 inventory is531 files/1053 variants,43 parse-negative files/
85 variants,46 historical skips unchanged. Removal of the old non-ASCII guard
is reconciled with new bounded helper input/output guards under STRING-001/002/003;
all exotic/open conversion and global resource residuals remain documented.
Source, generator, provenance and independent-review hash checks passed.
Evidence-only commit follows; both required CI jobs must pass on that exact head.
