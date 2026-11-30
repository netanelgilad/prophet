# P056 review record

Status: direct Codex implementation and independent review in progress. Root owns
cumulative semantic review, docs, audit and publication. P055 is published94b94a5
with exact-head CI46485518136 and all19 owner-file hashes verified.

The primary red captured37 failures/1074 passes/46 historical skips. Independent
initial red captured24 failures/4 passes; one failure was a reviewer fixture using
unsupported member ++ syntax, later replaced by equivalent explicit assignment.
That fixture failure is not construction evidence. Subsequent baseline/green runs
must bind exact hashes and distinguish root-requested supplemental cases.

Root found generic known TypeError message text was unsound for source-dependent
Node diagnostics. Both new nonconstructor and old nonConstructible branches now
retain known TypeError/name with unknown string message; native counterexamples
and mandatory-unknown equalities replace invented text. Reviewer independently
checked root's finding. No source-name recognition was introduced.

The generic internal construct hook dispatches before prototype lookup/allocation,
receives original selected constructor identity, and owns object/throw results.
Reviewer required Return/Break/Continue wrappers and primitive results to be
internal contract violations rather than escaping a new expression. Ordinary
primitive-return fallback remains separate. Completed leaves restore caller this;
stopped nested callbacks retain exact reached this/environment and skip cleanup.
Argument effects can mutate the constructor variable/prototype after selection;
review checks original identity and post-argument heap observations.

new Math revealed a prior raw unclassified properties record. Root approved a
partial ESObject representation preserving exact methods. All three reviewers
proactively identified partial-surface consequences: ordinary ESObject defaults
would falsely expose enumerability or '[object Object]' tagging. Use unmodeled
ownership, known prototype and typed missing-property/tag boundaries. This is
not an escaped handed-off defect. Math.round's separate raw-number return and
coercion debt is preexisting, recorded for a dedicated correction, not fixed here.

The partial Math guard exposed existing instanceof RHS behavior: its own
Symbol.hasInstance is absent, but an inherited hook must remain observable.
Root approved generic per-identity knownAbsentOwnSymbols metadata, checked after
actual own slots and only bypassing a partial own-symbol guard. Prototype traversal
and unknown-prototype/undeclared-key guards stay intact. Fake own Undefined would
incorrectly shadow an inherited hook and is explicitly rejected. Supplemental
red/native/own/inherited/identity tests precede final acceptance.

Hook consumers initially are embedding fixtures only; RegExp is the planned first
production consumer. Existing roots/nodes encode real callback capability as an
opaque function, not analyzed future behavior. No new schema node kind, security
policy, Reflect.construct, subclass, bound-construction or public new.target support
is claimed. All remaining upstream files and broader gaps stay explicit.

## Frozen independent acceptance

Final18 suites passed1412 tests with46 historical skips; typecheck0 and26 reviewed
hashes unchanged. Forty-five reviewer cases cover constructor identity/order,
invalid hook returns, callback stops, diagnostics and own/inherited symbol facts.
Evidence: independent-review.json. Original ten-symbol proofs took2295ms/2198ms.
The supplemental symbol red had3 expected failures/42 passes before the reader
change. Primary final14-suite run passed1369 tests/types; full55-file audit is saved.
Root inspected all four production files and accepted the scoped corrections.
No P056 semantic blocker remains; full suite/audits and exact-head CI precede
publication. Next prioritize the disclosed Math.round/legacy metadata soundness
correction, then RegExp consumer. The overall package/Node/security goal stays open.

## Final root validation

Frozen sourcec1695dc passed240 suites/6672 tests with46 historical skips in281.936
Jest seconds; typecheck0. All src/test/tools hashes stayed unchanged. Four complete
scans use deterministic path ordering; evidence.json records exact output hashes
and counts. The entire skipped-file inventory is unchanged; active Test262550
files/1091 variants,43 parse-negative files/85 variants. New guards/internal
invariants, partial intrinsic facts and residual Math defects are reconciled under
stable gap IDs. Evidence-only candidate follows; required checks must pass on its
exact head before FF publication. RegExp and the wider goal remain uncompleted.
