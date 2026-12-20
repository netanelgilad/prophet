# Next work after P270

## Current checkpoint

| Check | What it establishes | What remains unresolved |
| --- | --- | --- |
| [Direct Express call](../test/express-import.spec.ts) | A real registered handler reads LABEL only when the parsed ticket is open | The caller supplies plain request and response objects |
| [Express listen](../test/express-import.spec.ts) | The same package can create a server and retain both a waiting server and a failed bind | Zero incoming requests in this check |
| [Conditional form submission](../test/form-data-import.spec.ts) | SEND and DESTINATION determine the HTTP or HTTPS invocation and matching host and path | Client validation, connection and delivery |

### Next integration test

Use the registered GET route and the real listen method together. With one
incoming event allowed, keep the failed bind and no-arrival paths alongside
the request. The first probe reaches express/lib/middleware/init.js line 35.
Express assigns the application's request prototype to the native message.
A plain supplied object can already change its prototype, but the modeled
HTTP message carries additional state.

1. Verify genuine message identity and the original native prototype tail.
   Reject forged or incompatible replacements. Keep aliases and earlier
   snapshots stable when the receiver changes its prototype.
2. Check later writes through aliases of the new prototype. A replacement
   end method or headers getter must not be masked by a cached native value.
3. Compare the two ticket URLs against Node. Require the same status, header,
   environment reads and response body. No reading LABEL on the skipped path.
4. Check a missed route and two successive requests before increasing the
   event horizon. Keep unresolved histories alongside completed results.

### Downstream package review

The client test reaches a public method before validation. Next distinguish
rejected arguments from accepted invocation, scheduled network work and
eventual delivery. Keep authorization and malware classifications outside
the evaluator.

[Unchanged supports-color](supports-color-target.md) now branches on declared
environment presence and launch flags. Numeric overrides also pass for two declared strings. The CI marker loop
skips unknown lookups after a match. Shared every and Array.isArray now cover vendor-list operations. [Generic CI detection](ci-info-target.md) now completes through hidden
exports. The [transitive update](transitive-update.md) now connects vendor detection to a
conditional network attempt. Environment observations now preserve source identity. The [release comparison](supports-color-target.md#release-comparison) now
exercises conditional absence. [debug and ms](debug-target.md) reach environment enumeration. Filter and reduce are available. An empty environment completes debug import. A symbolic DEBUG choice now determines assignment or deletion. Wildcard exclusions now follow the same selection. The [debug upgrade](debug-target.md#two-releases) adds a key scan. Declared pipes now inform color selection. The disabled logger computes the namespace hash.

Instinct draft work is integrated and reviewed. The CLI exposes conditional state/effect graphs with exact source/package identity and actual call origins. It evaluates the unchanged node-notifier5.4.0 checkGrowl helper on explicit IPv4 inputs through TCP submission, selected connection completion, its actual empty end and user callback, first read registration, and selected empty-shutdown finalization. Pending input
and timer work remain visible. Tests retain waiting/failure/partial histories and bounded HTTP/TCP combinations. This is one package subpath, not full npm coverage or Shai-Hulud detection.

## Current owner priority — 2026-10-29

The user approved three adversarial reasoning examples after the API work:
conditional sorting, aliased transfer conservation, and two-counter classification
with symbolic array length. P047 adds exact-integer comparison normalization and
verified joint counter induction; sorting already passes through existing order
facts. [Proof domains](adversarial-proofs.md) and broken controls are explicit.
The security CLI remains deferred.

P048 adds the requested harder determinant, rollback and weighted-counter proofs.
See the [extended domains](adversarial-proofs.md#p048-nonlinear-exceptional-and-weighted-reasoning);
full review/validation and publication are recorded in its task evidence.

## Current reasoning increment

P049 implements bounded in-place compaction, binary search and competing
callbacks. [The contracts](adversarial-proofs.md#p049-mutable-sequences-search-and-callback-state)
state each fixed array length0..4, symbolic value domains and explicit0..3 event
horizon with optional single reentry. Independent semantic review is complete; task evidence records full validation
and exact-candidate CI before publication. All declared binary-search lengths0..4 now pass focused
checks; unknown controls remain distinct from concrete counterexamples.

P050 implements subsequent index/length writes after ordinary-array branches
retain different lengths or holes. P051 now adds persistent concrete-index stores
for unknown-length numeric arrays and guarded symbolic read-over-write. Aliases
observe the current snapshot, slices capture their snapshot, and stale template
or collection facts must not describe replacements. Its task records independent
review and final validation.

P052 addresses the demonstrated [equivalent safe-integer guard gap](agent-tasks/P051-symbolic-array-stores/remaining-precision.md)
with reusable bounded reasoning over remembered inequalities, preserving the
original slice domain. P053 extends stores to proved-present symbolic indices
with ordered guarded histories and correct reference/RHS ordering. Task evidence
records final review and validation status. Sequence-length changes and verified
stable-compaction invariants remain the next reasoning steps. Current min/counter/recursive
summaries must decline changed snapshots until their proofs incorporate stores.
Broader callback horizons and vector-dependent array methods are separate work.
Security CLI stays deferred; the runtime remains use-case agnostic.

## Next package execution decision

P045 completes bounded ASCII RegExp.test ignoreCase for sirv Brotli selection
and bounded generic String.startsWith for development filesystem lookup. Actual
Brotli precedence/fallback and dev plain/gzip/missing/outside-site scenarios now
pass pinned Node controls. Keep text-safe selection distinct from codec/binary
or transport support; non-ASCII /i remains an explicit boundary.

P046 executes shared decodeURI for percent-encoded paths: ASCII hits, reserved
escapes, once-decoding and caught malformed paths have pinned native/package
controls. P054 adds Unicode17 full default lowercase over bounded concrete strings
and correlated finite choices, with generated pinned mappings, contextual sigma,
expansions and surrogate preservation. Independent checks cover all Unicode
scalars, lone surrogates and byte-identical regeneration. Development-mode Unicode
sirv requests now complete on their original input domain.

P055 implements shared Unicode17 NFC/NFD/NFKC/NFKD. The original cached é.txt
request now completes setup/listen/request/stream/response with native body and
headers. A decomposed filename is cached under its composed key while retaining
its original filesystem path. This satisfies the cached normalization scenario
left open by P054, within its existing declared filesystem/stream domain. Final
validation/publication status is in the task ledger; broader package coverage is
not implied. Open symbolic strings/forms and exotic conversions remain boundaries.

P056 fixes known nonconstructor guest errors and supplies explicit intrinsic
construction dispatch before ordinary prototype allocation. Math becomes a partial
modeled object; own-symbol absence facts preserve inherited hooks. P058 supplies its first production consumer, bounded RegExp construction.

P057 corrects Math.round raw-result/coercion/unknown-to-NaN defects and random/round
constructibility. The CLI now consumes the same partial Math model with independent
heap isolation. Concrete rounding and finite choices work; open symbolic rounding
remains a typed stop after effects. Number.EPSILON and broader metadata remain gaps.

P060 preserves both [sirv responses and open input paths](sirv-target.md#p060-one-symbolic-get).
P061 supplies [partial environment reads](node-process.md#declared-processenv-reads)
through the CLI. P062 connects a symbolic flag to the [nested helper](node-notifier-target.md#p062-conditional-transitive-submission).
P063 and P064 add [queue origins](interpreted-activations.md#fifo-scheduling-origins)
and iterative graph export. P065 supplies [launch arguments and first-match search](array-indexof.md).
The [supports-color pair](supports-color-target.md) now covers conditional
overrides and CI markers. Compare pinned versions with the same inputs. External event registration and open URL
search remain future work.
RegExp matching beyond existing flagless/ASCII-i Boolean behavior, grammar guard
exclusions, source/flag getters and public metadata remain separate gaps.
The independent reasoning track remains symbolic sequence length changes and
store-aware loop invariants. Sparse unshift deletion, implicit arguments/rest and
other syntax remain open; package increments do not replace those requirements.

## Pending network event decision

P043 implements the pending shutdown callback and synchronous prefinish/queued
finish sequence. afterShutdown ignores its asynchronous status: writable finish
still does not establish successful shutdown syscall. Current reads and timers
remain pending, with explicit waiting and bounded event histories.

Next, scope incoming data/EOF/error or timer delivery from a concrete unchanged
application path. First establish pinned native behavior and the external input
contract. Decide how each new event competes with existing providers within the
declared horizon. EOF can change autoDestroy and end behavior; timer expiration
must preserve actual listener semantics and may occur before connection completion.
Do not silently impose chronological order, default successful I/O, or broaden
repeated-end/destroy support without independent specs.

Then model incoming data/EOF/error and timeout delivery where demonstrated package behavior needs them. Each increment must retain unknown/unsupported paths and current cancellation/resource facts. Broader resumption, event horizons, DNS/default localhost, read/write overloads and stream listeners remain gaps. Continue unchanged sirv/pico paths and grow the pinned package corpus as shared semantics improve, with source and dependency provenance.

## Supply-chain direction

Keep capability policy downstream of Prophet. Build a package/dependency inventory from package.json plus lockfile provenance, consume conditional effect graphs and attribute effects to actual executing package sources. Define per-package network/domain, file, process and environment capabilities. Diff old/new dependency graphs transitively and request approval for newly reachable effects, including effects whose destinations or reachability remain unknown. A lack of modeled effects is not permission or a safety proof.

Only after sufficient execution coverage, add a pinned, isolated incident-reproduction corpus for Shai-Hulud behavior, with expected detections and benign controls. Do not execute real exfiltration or claim incident detection from these networking fixtures. Report the declared input/environment domains and coverage limits with every security result.

## Validation and publishing

Use specs first, complete unmodified upstream language/host cases when supported, pinned Node comparisons and independent semantic review. Run affected tests, the full suite and typecheck; reconcile four gap scans and every historical skip. Publish only the exact CI-validated candidate to origin/master. Preserve owner files, keep the ledger/wiki current, and never use reset credits or external paid services without authorization.
