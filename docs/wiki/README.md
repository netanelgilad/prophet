# Prophet LLM wiki

Persistent working knowledge for the orchestrator and implementation agents.
Read the relevant article before a task; contribute a correction or useful lesson
with every completed task. Specs and source remain authoritative. This wiki does
not add fields to Prophet's runtime output.

- [Instinct integration review](../agent-tasks/integration-2026-10-21/review.md): cumulative review, independently reproduced failures, corrections and exact-source validation.

- [Presence, absence and incomplete hosts](presence.md)

- [Numeric extrema and NaN](extrema.md)

- [Short-circuit callback searches](array-predicates.md)

- [Data descriptors and enumeration](data-descriptors.md)

- [Switch selection and conditional effects](switch.md)

- [Attributing environment observations](observations.md)

## Start here

- [Agent workflow](../agent-workflow.md): roles, evidence, review, rate limits and archival.
- [Atlas operations](atlas-operations.md): observed thread/model/permission controls.
- [Provider quotas](provider-quotas.md): measured resets, shared limits and workload planning.
- [Model trust register](../agent-models.md): separate calibration for each model/task family.
- [VM foundations](vm-foundations.md): persistence, boundaries and common traps.
- [Socket idle timers](socket-idle-timers.md): public configuration versus active schedule, invalid writes and unchanged package startup.
- [Pending TCP submission](pending-tcp.md): public return versus deferred work, resource timing and unfinished socket lifecycle.
- [Captured program identities](program-identities.md): exact byte identities, acquisition unions, immutable snapshots and publication limits.
- [Interpreted activations](interpreted-activations.md): dynamic call origins, branch restoration, proof exclusion and honest generated sources.
- [CLI environment inputs](cli-environment.md): named correlations, fresh arrival templates, normalized state and bounded validation.
- [Persistent symbolic sequence stores](symbolic-array-stores.md): alias updates, snapshot isolation and stale-fact boundaries.
- [Joined ordinary-array writes](joined-array-writes.md): conditional presence, length, holes and persistent mutations.
- [Bounded Array.concat](array-concat.md): current heap, holes, branches and host work limits.
- [Bounded Array.forEach](array-foreach.md): captured length, current-state visits and flat host iteration.
- [Bounded generic UTF-16 substring](string-substring.md): ordered conversion, late admission and the measured Stats.size frontier.
- [Bounded UTF-16 lastIndexOf](string-lastindexof.md): mandatory conversion order, independent work caps and retained unary frontier.
- [Bounded ASCII lowercase](string-lowercase.md): conversion effects, Unicode boundaries, caps and actual lastIndexOf frontier.
- [Shared String.trim](string-trim.md): current coercion state, UTF-16 edge whitespace and pre-scan bounds.
- [Bounded RegExp.test](regexp-test.md): UTF-16 Boolean matching, conversion order and explicit NFA budgets.
- [Bounded for loops](for-statement.md): lexical iteration cells, abrupt completions and explicit work limits.
- [Loop minimum proof](loop-minimum.md): ten-input bounds and bounded selected-value membership.
- [Selection membership](selection-membership.md): prior equalities, candidate order and NaN-safe inference limits.
- [Unknown-length loops](unknown-length-loops.md): guarded symbolic indices, verified prefix facts, private proof state and alias-safe carry selection.
- [Package candidates](package-candidates.md): pinned read-only scouting beyond sirv.
- [Task ledger](../agent-tasks/README.md): actual prompts, evidence and review outcomes.
- [Runtime contract](../symbolic-runtime.md), [roadmap](../roadmap.md),
  [gap backlog](../implementation-gaps.md), [sirv target](../sirv-target.md).

## Article format

State the question, the current rule, source/spec links, a minimal executable
spec pointer, limits, verified commit/date, and any superseded claim. Distinguish
observed fact, inference and proposal. Do not copy whole docs or transcripts.
Agents own their task article; the orchestrator curates this index and resolves
contradictions during review. Unknown facts stay labeled unknown. Never persist
credentials or private provider payloads. Claims from a worker are provisional
until review is recorded; a model-generated article is not independent evidence.

- [Number-domain unary bitwise NOT](number-bitwise-not.md): late ToNumeric admission, signed32 conversion, callee-before-argument frontier; integrated before this cumulative review.
- [Bounded Node Stats.size](stats-size.md): declared-fact acquisition, P012-R1 precedence, boundary-marked Stats; frontier now stats.mtime; reviewed in the 2026-10-21 cumulative integration.
- [Bounded Node Stats.mtime](stats-mtime.md): declared-observation bounded Date, clipped getTime and deterministic toUTCString; frontier now String.prototype.normalize; reviewed in the 2026-10-21 cumulative integration.
- [Unicode String.prototype.normalize](string-normalize.md): P055 pinned four-form normalization, conversion order, stable canonical ordering, composition and retained open/exotic boundaries; historical P015 checkpoint retained.
- [Bounded no-match RegExp String.prototype.replace](string-replace.md): replacement coercion and lastIndex bookkeeping before the Boolean matcher's no-match answer; reviewed in the 2026-10-21 cumulative integration.
- [Bounded Function.prototype.bind](function-bind.md): captured receiver/partials, computed length, forwarding calls; unchanged sirv factory returns its request handler; reviewed in the 2026-10-21 cumulative integration.
- [Bounded sloppy receiver boxing](sloppy-boxing.md): fresh ToObject wrappers with bounded String primitive slots; bound viaCache handler callable; reviewed in the 2026-10-21 cumulative integration.
- [Bounded generic UTF-16 String.prototype.indexOf](string-indexof.md): forward scan, NaN-as-+0 positions, shared budgets; delivered sirv GET completes @polka/url parse; reviewed in the 2026-10-21 cumulative integration.
- [Bounded ordinary-array call spread](call-spread.md): proven intrinsic iteration, holes as undefined, conditional operand splits; sirv extns.push spread completes; reviewed in the 2026-10-21 cumulative integration.
- [Bounded String.prototype.charCodeAt](string-charcodeat.md): ToIntegerOrInfinity positions, single-unit reads, no scan budget; viaCache lookup completes on the delivered sirv GET; reviewed in the 2026-10-21 cumulative integration.
- [Bounded for-in enumeration](for-in.md): snapshot keys, native mutation semantics, per-iteration cells; send header loop completes on the delivered sirv GET; reviewed in the 2026-10-21 cumulative integration.
- [Response getHeader/setHeader surface](response-headers.md): lazily-created raw store, writeHead merge, pinned error codes; sirv send reaches the content-length projection decision; reviewed in the 2026-10-21 cumulative integration.

- [TCP completion prefixes](tcp-completion-prefixes.md): event selection, stable outcomes, timer refresh and active stop checkpoints.

- [Pending shutdown](pending-shutdown.md): derive local admission from runtime state and keep future OS results distinct.

- [Normal callback prefixes and pending input](pending-read.md): preserve symbolic histories when a previous boundary becomes normal.

- [Shutdown arrival and writable finalization](shutdown-finalization.md): ignored native status, synchronous prefinish and queued finish ordering.

- [Bounded map](array-map.md): fresh sparse results, current callback state and reached inherited lookup guards.
- P044 unshift: dense snapshot writes require proving new destination Set cannot invoke inherited setters; constructor/species are irrelevant. See [array boundary](../array-push.md#shared-bounded-unshift-p044).

- [Package matching/prefix semantics](package-apis.md): ASCII ignoreCase, ordered startsWith conversion, intrinsic match precedence and strict URI decoding.

- [Adversarial proof lessons](adversarial-proofs.md): exact arithmetic, aliases, verified joint counters, and bounded mutable-state contracts.

- [Equivalent safe-integer guards](safe-integer-guards.md): bounded comparison-only endpoint reuse, NaN-safe false facts and scoped work limits.

- [Intrinsic construction](intrinsic-construction.md): guest nonconstructor errors, selected identity, stopped callback state, partial Math and own-symbol absence facts (P056).

- [Math.round soundness](math-round.md): Number representation, unknown-input stops, signed zero/ties, builtin construction and shared CLI Math (P057).

- [RegExp constructor](regexp-constructor.md): call/brand/order, branch-local identity, validator compatibility and explicit admission (P058).
- [Addition and captured references](addition-assignment.md) covers assignment timing, conditional conversion and the pinned eval discrepancy.
- [Conditional URL dispatch](symbolic-routes.md) covers shared identity, comparison stops and path-specific streams.
- [Declared process variables](declared-process-env.md) covers partial inputs, names, aliases and uncertainty.
- [Imported, called and submitted](transitive-submission.md) distinguishes source presence, invocation and transport attempts.
- [Following a queued effect](scheduling-origins.md) distinguishes delivery, enqueue origins and serialization order.
- [First-match reasoning](first-match.md) covers conditional holes, captured length and the executable argument.

- [P086 Express handler names and dispatch](../agent-tasks/P086-express-layer/task.md) — Infer names when creating functions. Reusing a function through an alias must preserve the original name.

- [P087 ordered capture groups](../agent-tasks/P087-captures/task.md) — Reset captures in a repeated atom before a new attempt. Retain the prior successful snapshot for backtracking.

- [P088 capture substitutions and interpreted callbacks](../agent-tasks/P088-replacers/task.md) — Snapshot spans and reset global lastIndex before the first callback. Guest writes during callbacks must remain visible to later callbacks.

- [P089 bounded while loops](../agent-tasks/P089-while/task.md) — Empty trailing blocks can preserve earlier eval completion values. Propagate the demand through compounds and stop if a loop discarded a needed result.

- [P090 Unicode uppercase and debug options](../agent-tasks/P090-uppercase/task.md) — A camel-case replacement can expand a single character. Count UTF-16 units after conversion and preserve unmatched surrogates.

- [P091 Stateful regular expression execution](../agent-tasks/P091-exec/task.md) — Global and sticky executions reset the index on a miss. An empty match does not advance the index inside exec.

- [P092 Negative lookahead in ordered matching](../agent-tasks/P092-lookahead/task.md) — A negative assertion may inspect the remaining text without consuming it. Captures from a failing attempt must not leak.

- [P093 Ordinary RegExp properties and route matching](../agent-tasks/P093-regexp-properties/task.md) — Adding an annotation to a regular expression should preserve both object identity and matching state. Keep intrinsic protocol names guarded.

- [P094 Decoding route parameters](../agent-tasks/P094-decode-component/task.md) — decodeURI preserves reserved escape spelling. decodeURIComponent decodes it and raises URIError on invalid UTF-8.

- [RegExp test transport](../agent-tasks/P094fix-stdin/task.md) — A growing Test262 selection can exceed the platform limit for a single argument. Send variable-sized source through stdin and keep the command fixed.

- [P095 Two arrivals through Express Layer](../agent-tasks/P095-layer-events/task.md) — Project symbolic return values with the path facts. A merged value can lack a concrete payload while its result on each path is exact.

- [P096 HTTP methods and Express Route import](../agent-tasks/P096-http-methods/task.md) — Construct shared mutable built-in data per launch. Changing an alias in one execution must leave another execution intact.

- [P097 Unmapped arguments in interpreted functions](../agent-tasks/P097-arguments/task.md) — A missing actual and an explicit undefined can have equal values and different own index presence.

- [P098 Slicing ordinary array-like receivers](../agent-tasks/P098-array-slice/task.md) — Length precedes bound conversion. Element presence and values come from the resulting state.

- [P099 Proxy decisions in request 2.88.0](../agent-tasks/P099-request-proxy/task.md) — A configured proxy and a proxy actually selected on this path are different observations.

- [P100 POSIX relative paths and Router dependencies](../agent-tasks/P100-router/task.md) — Look up resolve again for the second operand. Resolving the first one can change it.

- [P101 Conditional Express Route dispatch](../agent-tasks/P101-dispatch/task.md) — Returning from next resumes the caller. Inspect effects on both sides of that call.

- [P102 Node stack hooks and capture boundaries](../agent-tasks/P102-stack-hooks/task.md) — A missing host operation and a guest TypeError have different continuations. Only the latter can enter the guest catch block.

- [P103 Synchronous CommonJS call positions](../agent-tasks/P103-source-sites/task.md) — A call site is a source position on an actual invocation. Identical function objects can be called at different locations.

- [P104 Deferred formatting of zero-frame stacks](../agent-tasks/P104-lazy-stack/task.md) — Snapshot the capture settings at invocation. Resolve the current global Error and formatting hook only when reading an uncached stack.

- [P105 Queued requests through Express Route](../agent-tasks/P105-route-events/task.md) — Preserve the direct request boundary beside the ordinary record projection until the real host object is supported.

- [P106 Application properties on parsed requests](../agent-tasks/P106-request-fields/task.md) — Request fields written by middleware must stay attached to the same object. A reserved API read can stop one branch while a sibling reaches end.

- [Direct dispatch integration](../agent-tasks/P106release-order/task.md) — Exercise direct imports of the resolver as well as the public runtime. A suite that starts at the public entry can hide an intrinsic initialization cycle.

- [Constructor spread](../agent-tasks/P106input-native/task.md) — Check the candidate inventory for callers of a newly supported operation. Constructor tests can begin passing when arguments objects become available.

- [P107 Bounded synchronous stack capture](../agent-tasks/P107-call-sites/task.md) — Capture the locations immediately. Materialize CallSite objects at formatting time so a retry can reuse the positions with new identities.

- [P108 Opaque loader frames for nested CommonJS modules](../agent-tasks/P108-loader-tail/task.md) — The function identity of a module wrapper can outlive the loader invocation. Track its first activation separately.

- [P109 Null and ordinary prototypes in Object.create](../agent-tasks/P109-object-create/task.md) — A null-prototype dictionary should start without inherited names and remain independently writable.

- [P110 Legacy Url construction and parseurl cache identity](../agent-tasks/P110-legacy-url/task.md) — Cache behavior requires preserving the request’s previous parsed object and its raw input across calls.

- [P111 Express Router dependency initialization](../agent-tasks/P111-router-dependencies/task.md) — A feature detection branch can take the wrong fallback even when the package loads successfully. Check which export was selected.

- [P112 Object.setPrototypeOf validation and unchanged links](../agent-tasks/P112-set-prototype/task.md) — Validate the proposed prototype even when the target is a primitive. The helper’s fallback should stay unevaluated.

- [P113 Unchanged Express Router import](../agent-tasks/P113-router-import/task.md) — Verify feature detection and module identity while keeping initialization and subsequent calls separate.

- [P114 Persistent prototype links for interpreted functions](../agent-tasks/P114-function-links/task.md) — A resumed snapshot needs the prototype link at the time of the event. Reading a later shared pointer would change the meaning of the event.

- [P115 Function prototype mutation and Router registration](../agent-tasks/P115-constructor-links/task.md) — Making a callable inherit methods from another function should leave new and the constructor prototype property independent.

- [P116 Ordered Function.prototype.apply calls](../agent-tasks/P116-apply/task.md) — Installing apply changes feature detection in other host models. Verify any listener fast path still distinguishes a replaced method from the intrinsic.

- [P117 Array constructor overloads](../agent-tasks/P117-array-overloads/task.md) — Array(3) contains three absent keys. Array("3") stores a single string. The distinction is observable before any assignment.

- [P118 Symbolic HTTP dispatch through Express Router](../agent-tasks/P118-router-http/task.md) — A property lookup can be concrete even while the request is symbolic. Recording every such decision inflates later joins without refining the request.

- [P119 Request URL cache presence](../agent-tasks/P119-cache-presence/task.md) — Reading undefined does not establish whether an application has attached a cache. Inspect the presence condition as well.

- [P120 Sparse array writes at extreme indices](../agent-tasks/P120-sparse-writes/task.md) — Growing a sparse array changes its length without creating every intervening property. Truncation can make a small definite vector available again.

- [P121 Joint Boolean proofs across conditional prototype links](../agent-tasks/P121-boolean-identity/task.md) — A property can hold under every valuation while the event it describes remains conditional. Check both the property and the event.

- [P122 Two-request conditions through Express Router](../agent-tasks/P122-ordered-router/task.md) — Only identical persistent entries are shared across a join. Changed entries still need guarded presence, descriptor, prototype and value merging.

- [P123 Pinned Express import graph](../agent-tasks/P123-express-import/task.md) — A dependency graph records what can be resolved. Only the captured execution identifies which sources were actually read.

- [P124 Lazy named getters on interpreted functions](../agent-tasks/P124-getter/task.md) — An internal getter slot must remain inert during graph capture. Invoke it only on the selected property read, preserving the receiver.

- [P125 Body-parser import and parser demand](../agent-tasks/P125-body-parser/task.md) — Source capture before and after a property read distinguishes a registered callback from an executed callback.

- [P126 Unsupported CommonJS builtins](../agent-tasks/P126-builtin-boundary/task.md) — A recognized builtin can still lack a runtime model.

- [P127 Exponentiation in bytes](../agent-tasks/P127-pow/task.md) — Conversion order matters even when an exponent determines the result.

- [P128 Opaque module identity and unknown globals](../agent-tasks/P128-opaque-host/task.md) — Importing a module does not establish the behavior of its members.

- [P129 Recognition of setImmediate](../agent-tasks/P129-immediate/task.md) — A callable host value and a completed host effect supply different evidence.

- [P130 Number conversion and statuses](../agent-tasks/P130-number-call/task.md) — A complete mapping check distinguishes successful initialization from merely obtaining an export.

- [P131 Express and lazy parser imports](../agent-tasks/P131-express-frontier/task.md) — Each delayed parser needs a separate observation after import.

- [P132 Prototype linking through util.inherits](../agent-tasks/P132-inherits/task.md) — Reusing the original prototype object lets old instances observe later links.

- [P133 Own descriptor inspection](../agent-tasks/P133-descriptors/task.md) — A returned descriptor describes the property at read time. Later changes must leave that snapshot intact.

- [P134 UTF-16 character selection](../agent-tasks/P134-char-at/task.md) — An empty result for an out-of-range position still requires the evaluation of the position.

- [P135 Function reflection and compatible name changes](../agent-tasks/P135-function-metadata/task.md) — A compatible descriptor can be proved on just one branch even when its flags are symbolic.

- [P136 Map and Set prototype inspection](../agent-tasks/P136-collection-probes/task.md) — A size getter can be observed without materializing an instance. Borrowing it still requires the right receiver.

- [P137 Delayed parser imports through HTTP errors](../agent-tasks/P137-parser-classes/task.md) — Parser selection changes import order even when each path stops at the same operation.

- [P138 Filesystem stream constructor identity](../agent-tasks/P138-readstream/task.md) — Reading a constructor proves neither an open file nor the presence of an initialized instance.

- [P139 Weak collection and WeakRef probes](../agent-tasks/P139-weak-probes/task.md) — Pin runtime semantics explicitly when an archived test predates a language change.

- [P140 Conditional Express and stream imports](../agent-tasks/P140-conditional-imports/task.md) — A diagnostic alone cannot show that a skipped dependency still completed. Check the conditional graph as well.

- [P141 Stream and compression imports](../agent-tasks/P141-stream-import/task.md) — Identity can be cyclic even when a call remains unresolved.

- [P142 Boolean prototype value extraction](../agent-tasks/P142-boolean-value/task.md) — A boxed Boolean owns a private primitive value. Its truthiness alone cannot identify that value.

- [P143 Bounded String match dispatch](../agent-tasks/P143-string-match/task.md) — A global search needs one budget across repeated matches, including zero-length progress.

- [P144 Node buffer string exports](../agent-tasks/P144-buffer-exports/task.md) — An exact string list leaves symbol-aware copying unresolved.

- [P145 BigInt intrinsic checks](../agent-tasks/P145-bigint-probes/task.md) — Feature detection only needs intrinsic identity. A successful value conversion needs its own representation.

- [P146 Shared Buffer prototype and inherited instance checks](../agent-tasks/P146-buffer-prototype/task.md) — An unclassified input cannot prove that a value lacks a particular prototype.

- [P147 Typed array factory identity](../agent-tasks/P147-uint8-array/task.md) — An inherited function must remain distinguishable from an own override.

- [P148 Unchanged safer-buffer import and conditional parser dependencies](../agent-tasks/P148-safer-buffer/task.md) — A borrowed method can write to a fresh Boolean wrapper without changing the primitive. The same rule must hold while advancing imports.

- [P149 Own symbols on complete string-only values](../agent-tasks/P149-own-symbols/task.md) — A list of known string properties alone cannot exclude symbol properties.

- [P150 Pinned Node version in the launch state](../agent-tasks/P150-node-versions/task.md) — Runtime version is part of the input state.

- [P151 Node Transform identity and prototype](../agent-tasks/P151-transform-prototype/task.md) — A callable export lets the interpreter follow setup without running a stream.

- [P152 Symbol identity, conversion and guarded numeric paths](../agent-tasks/P152-symbol-identity/task.md) — A TypeError proof needs both a known symbol and a classified operation. Partial writes must be checked first.

- [P153 Own enumerability after key conversion](../agent-tasks/P153-enumerability/task.md) — A key conversion can change the property being inspected.

- [P154 Descriptor maps and stream inheritance](../agent-tasks/P154-descriptor-maps/task.md) — Even a registered string snapshot cannot certify a complete descriptor map or ancestor.

- [P155 Object and Reflect prototype reads](../agent-tasks/P155-prototype-reflection/task.md) — An object property named prototype is separate from the internal prototype link.

- [P156 Node custom inspection symbol](../agent-tasks/P156-inspect-custom/task.md) — A metadata read may succeed without proving anything about later callbacks.

- [P157 Guarded Express and MIME dependency paths](../agent-tasks/P157-guarded-imports/task.md) — Prior initializer writes and console output belong on the stopped path. The skip path gets neither.

- [P158 POSIX path extension lookup](../agent-tasks/P158-posix-extname/task.md) — The extension returned by path.parse can differ from extname for dot segments.

- [P159 Object literal prototype setters](../agent-tasks/P159-literal-prototypes/task.md) — A new object may acquire a prototype during initialization without rewriting an existing alias on another path.

- [P160 Iterative enumeration of large dictionaries](../agent-tasks/P160-key-iteration/task.md) — Concrete iteration can stay linear while unresolved presence requires separate branch-local lists.

- [P161 Noncoercing Number.isNaN](../agent-tasks/P161-number-isnan/task.md) — A predicate on the same symbolic number must remain consistent with later equality checks.

- [P162 Large forEach inputs and bounded callback continuations](../agent-tasks/P162-foreach-visits/task.md) — Raising a per-array iteration limit requires separately bounding the number of symbolic continuations.

- [P163 Four lazy body-parser exports and conditional effects](../agent-tasks/P163-parser-exports/task.md) — A successful load can still yield distinct function values and effects for each symbolic choice.

- [P164 Snapshots of ordinary and symbolic array lengths](../agent-tasks/P164-array-length/task.md) — Validity of the initial array cannot establish validity of the current heap vector.

- [P165 Throwing callee accessor on unmapped arguments](../agent-tasks/P165-arguments-callee/task.md) — A descriptor observation and a direct assignment require separate runtime comparisons.

- [P166 Fresh guest Symbol identities and description conversion](../agent-tasks/P166-fresh-symbols/task.md) — Even an ordinary receiver may inherit an unobservable primitive conversion hook.

- [P167 Coercing global isNaN](../agent-tasks/P167-global-isnan/task.md) — Global isNaN applies numeric conversion. Number.isNaN inspects the input type directly.

- [P168 Conditional JSON middleware and Express imports](../agent-tasks/P168-middleware-skips/task.md) — Invoking a factory and calling the returned middleware are two different observations. Both require direct evidence.

- [P169 Reflect.apply argument collection](../agent-tasks/P169-reflect-apply/task.md) — A callable target must be checked before observing argument getters.

- [P170 Lazy Error stack capture](../agent-tasks/P170-error-stack/task.md) — Recording stack creation does not establish the formatted stack text.

- [P171 Conditional Error prototype changes](../agent-tasks/P171-error-prototypes/task.md) — Brand each constructed object before merging symbolic message paths.

- [P172 Legacy prototype getter](../agent-tasks/P172-legacy-proto/task.md) — An inherited getter receives the lookup receiver even when the getter came from a different object.

- [P173 Error data descriptors and property key conversion](../agent-tasks/P173-error-data/task.md) — A fallback conversion method cannot be selected while an earlier method may still be callable.

- [P174 Typed array constructor links](../agent-tasks/P174-typed-array-links/task.md) — A known constructor link can be inspected independently of storage semantics.

- [P175 Conditional JSON charset rejection](../agent-tasks/P175-json-charset/task.md) — A conditional error can be proved before any request bytes are consumed. Establish exactly which callback observed it.

- [P176 AggregateError identity and native error constructor links](../agent-tasks/P176-aggregate-error/task.md) — A presence check needs the correct constructor and parent identities even before a call is attempted.

- [P177 ArrayBuffer constructor identity](../agent-tasks/P177-array-buffer/task.md) — Calling ArrayBuffer without new fails before the length argument can be coerced.

- [P178 Conditional array iterator identity](../agent-tasks/P178-array-iterator/task.md) — A symbol description is insufficient evidence of key identity. Prototype checks must use the current branch.

- [P179 Atomics namespace identity](../agent-tasks/P179-atomics-identity/task.md) — Recognizing a namespace does not establish what operations on it will do.

- [P180 Shared typed array constructors](../agent-tasks/P180-typed-array-constructors/task.md) — Twelve distinct constructors can share one inherited factory without conflating their identities.

- [P181 Guarded built-in constructors](../agent-tasks/P181-guarded-constructors/task.md) — A known prototype and a verified failure without new can coexist with unresolved allocation.

- [P182 Bounded timestamp construction](../agent-tasks/P182-numeric-date/task.md) — TimeClip on known milliseconds needs no local timezone. Local date construction requires additional environment facts.

- [P183 URI encoding and conversion](../agent-tasks/P183-uri-encoding/task.md) — An isolated surrogate raises URIError before subsequent code can observe a result.

- [P184 Global finite number predicate](../agent-tasks/P184-global-isfinite/task.md) — A number known to differ from NaN can still be infinite.

- [P185 Bounded JSON parsing](../agent-tasks/P185-json-parse/task.md) — An own __proto__ data key does not change the parsed object prototype. Only module loading strips a leading BOM.

- [P186 Conditional JSON data through a real dependency](../agent-tasks/P186-json-package/task.md) — A useful package proof should change when only one branch or both branches violate the assertion.

- [P187 Empty Map and Set construction](../agent-tasks/P187-empty-collections/task.md) — An inherited size getter needs the original branded receiver. Copied object metadata cannot establish that identity.

- [P188 Decimal prefix conversion](../agent-tasks/P188-parse-float/task.md) — A shared function must preserve its identity across bindings as well as its numeric behavior.

- [P189 Guarded Promise and Proxy identities](../agent-tasks/P189-promise-proxy/task.md) — Constructibility cannot be inferred from the presence of a public prototype property.

- [P190 String iterator identity](../agent-tasks/P190-string-iterators/task.md) — Primitive strings do not consult a replaced toString when allocating an iterator. A boxed receiver can.

- [P191 Nullish member read exceptions](../agent-tasks/P191-nullish-read/task.md) — A nullish property read can be an intentional way to discover an intrinsic prototype. Guest exceptions must remain catchable.

- [P192 Conditional ES module boundary](../agent-tasks/P192-module-format/task.md) — A chosen file format is an observation. An unsupported loader cannot silently substitute another export condition.

- [P193 Static module declarations and source spans](../agent-tasks/P193-module-declarations/task.md) — A valid export name may be a string that cannot appear as an identifier.

- [P194 Synchronous CommonJS export forwarding](../agent-tasks/P194-module-forwarding/task.md) — ES module snapshots and mutable CommonJS module records need separate identities. A relative ESM file URL cannot use the CommonJS package search algorithm.

- [P195 Conditional async and generator boundaries](../agent-tasks/P195-function-boundaries/task.md) — Preserving a completed alternative gives a useful partial answer even before the selected function kind can be created.

- [P196 Express reaches an async function expression](../agent-tasks/P196-express-forwarding/task.md) — Track the first unfinished expression inside a dependency alongside all of the sources actually reached.

- [P197 Async function identity without invocation](../agent-tasks/P197-async-expression/task.md) — A package can read a function constructor without scheduling a single asynchronous operation.

- [P198 Generator and async generator identities](../agent-tasks/P198-generator-identities/task.md) — A generator expression has an own prototype even though the function cannot be used as a constructor.

- [P199 Shared CommonJS snapshots across ES module wrappers](../agent-tasks/P199-shared-exports/task.md) — An uninitialized record, a completed undefined export and a failed job have different future behavior.

- [P200 Three constructor helpers across one input choice](../agent-tasks/P200-constructor-packages/task.md) — Resolving all helper packages is distinct from executing the consumer that combines them.

- [P201 Dense array splice with persistent mutations](../agent-tasks/P201-array-splice/task.md) — A property read and the vector entry for the same selected index must agree before a bulk mutation can return a value.

- [P202 Positive lookahead and decimal backreferences](../agent-tasks/P202-assertion-captures/task.md) — A successful positive assertion discards its internal alternatives while exposing its chosen captures at the original position.

- [P203 Conditional constructor lookup through get-intrinsic](../agent-tasks/P203-intrinsic-lookup/task.md) — A helper returning the correct constructor and the consumer finding it by a parsed property path are separate checks.

- [P204 String method descriptors at call-bound startup](../agent-tasks/P204-intrinsic-methods/task.md) — Keep current values separate from installation-time evidence for descriptor attributes.

- [P205 Persistent finite Map entries](../agent-tasks/P205-map-entries/task.md) — A missing key and a present key whose value is undefined must remain distinct across joins.

- [P206 Collection property ownership and reflection](../agent-tasks/P206-collection-reflection/task.md) — Ownership is different from inherited presence. The getter function still inherits properties from the current Function prototype.

- [P207 Conditional side-channel membership and caller effects](../agent-tasks/P207-channel-effect/task.md) — The caller decides how to use a membership result. Its next effect can remain conditional after the library returns.

- [P208 Live-key WeakMap operations](../agent-tasks/P208-weak-map/task.md) — A weak entry cannot silently acquire strong reachability when histories join.

- [P209 Conditional weak and strong side-channel keys](../agent-tasks/P209-weak-channel/task.md) — The selected key controls the collection used internally. Testing both choices detects accidental sharing or deletion across stores.

- [P210 Number receivers and radix conversion](../agent-tasks/P210-number-radix/task.md) — Base conversion has to observe the receiver before coercing the radix. Invalid bases can throw inside the guest program.

- [P211 Cold loading of the heap and boxed primitives](../agent-tasks/P211-cold-heap/task.md) — A warm runtime can hide a circular dependency. Passing the string factory when boxing a receiver avoids accessing it during module initialization.

- [P212 Conditional overflow markers and percent encoding](../agent-tasks/P212-qs-overflow/task.md) — Two equivalent caller expressions can expose different precision in the VM. Keep the merged form as a regression target.

- [P213 Numeric Date slots and ISO serialization](../agent-tasks/P213-date-iso/task.md) — Numeric construction can retain an invalid Date. Reading its time and producing an ISO string have different outcomes.

- [P214 Ordered right shift and bitwise AND](../agent-tasks/P214-bitwise/task.md) — Symbol errors must respect both operand evaluations and earlier conversion hooks. A right symbol cannot skip the conversion on the left.

- [P215 Conditional query serialization with dates](../agent-tasks/P215-qs-stringify/task.md) — The default serializer calls a captured method on a Date. Getter and method lookup alone do not exercise its receiver.

- [P216 Finite primitive choices in array joins](../agent-tasks/P216-join-choices/task.md) — A missing element vector can represent a conditional write. Losing the vector does not establish an empty array or effect-free conversion.

- [P217 POSIX directory and base name operations](../agent-tasks/P217-path-components/task.md) — The basename suffix is validated before the path. A suffix matching the component can behave differently from one matching the full path.

- [P218 Unicode query serialization and safe-buffer import boundary](../agent-tasks/P218-qs-unicode/task.md) — A surrogate pair needs two input code units but emits one array element. The other two-unit string emits two. Finite choices alone do not recover a missing vector.

- [P219 Numeric pattern and replacement protocol lookup](../agent-tasks/P219-number-match/task.md) — Prototype registration affects more than ordinary reads. The symbol protocol can consult an inherited hook before converting the receiver.

- [P220 Guarded inheritance from Buffer.prototype](../agent-tasks/P220-buffer-parent/task.md) — A known prototype identity permits a new link without establishing arbitrary inherited data or effects.

- [P221 First-import string matcher execution](../agent-tasks/P221-cold-match/task.md) — Successful imports alone do not show that stored method implementations are callable.

- [P222 Extended non-Unicode pattern characters](../agent-tasks/P222-pattern-characters/task.md) — Check for a complete quantifier before applying repetition limits to the digits that follow a brace.

- [P223 Nested safe-buffer aliases and the etag import](../agent-tasks/P223-buffer-aliases/task.md) — Different physical package records can legitimately export a shared object. Preserve both source identities.

- [P224 Opaque Node crypto module imports](../agent-tasks/P224-crypto-import/task.md) — A shared module reference permits comparison and forwarding even with an unmodeled API.

- [P225 Filesystem Stats identity and Date observations](../agent-tasks/P225-stats-identity/task.md) — The underlying timestamp is useful for checking capture consistency. Reading the Date as Node exposes it avoids truncating away a rounding difference.

- [P226 Finite conditional array layouts in joins](../agent-tasks/P226-join-layouts/task.md) — Use current presence, length and stored values under each branch. Reconstructing an impossible dense array can drop effects.

- [P227 Query middleware conditions and transitive import history](../agent-tasks/P227-query-effects/task.md) — Correlate the input, read history and returned label on each path. A set of possible strings alone loses that relation.

- [P228 Ordinary array pop and query compaction](../agent-tasks/P228-array-pop/task.md) — Validate backing slots before treating an element as absent. Presence and storage can disagree in a supplied state.

- [P229 Verified stream inheritance and prototype identity](../agent-tasks/P229-stream-parent/task.md) — An inherited key can be shadowed when the actual chain permits it. Unknown parent descriptors cannot establish writability.

- [P230 Encoded nested keys in the Express middleware](../agent-tasks/P230-nested-queries/task.md) — Both the path and the parsed value matter when relating a request input to a caller effect.

- [P231 Bounded own key enumeration of ordinary arrays](../agent-tasks/P231-array-keys/task.md) — Array length need not equal the number of enumerable own slots. A hole and an own undefined value contribute different keys.

- [P232 Retain ordinary writes without duplicate metadata](../agent-tasks/P232-heap-metadata/task.md) — A missing override on a complete ordinary table has a defined fallback. Reuse that representation while retaining separate heap versions.

- [P233 Conditional HTTP client invocation histories](../agent-tasks/P233-client-invocation/task.md) — A call event gives the consumer the reached public API and original values. It cannot show that Node accepted them or made a connection.

- [P234 Node IP address classification](../agent-tasks/P234-net-addresses/task.md) — A classification result is separate from transport availability and address resolution.

- [P235 Conditional HTTPS invocation after repeated query parsing](../agent-tasks/P235-query-client/task.md) — A selected call can retain an independent destination choice. Its caller may differ from the package that computed the condition.

- [P236 Guarded original prototype enumeration](../agent-tasks/P236-instance-enumeration/task.md) — A nonenumerable constructor slot is sufficient reason to avoid enumerating a raw property bag.

- [P237 IncomingMessage identity and inherited property checks](../agent-tasks/P237-incoming-message/task.md) — Inherited write permissions depend on the current descriptor. An embedding can replace it before evaluation.

- [P238 Conditional form-data import and offline submission controls](../agent-tasks/P238-form-data-import/task.md) — The import path can encounter stream prototype accessors before a caller creates a form.

- [P239 Batch creation of hoisted variable bindings](../agent-tasks/P239-var-instantiation/task.md) — A group of absent bindings can be published before observable initializers run. Existing arguments and parameters keep their bindings.

- [P240 Protocol getter definition in unchanged Express](../agent-tasks/P240-express-protocol/task.md) — Definition of a getter is a separate operation from calling it with a request receiver.

- [P241 Fresh getters and inherited receivers](../agent-tasks/P241-ordinary-getters/task.md) — Reading a getter twice can cause two effects. Copying its internal record or caching the first result would both be wrong.

- [P242 FormData construction and conditional URL parsing](../agent-tasks/P242-form-data-construction/task.md) — Changes to a constructor after loading must leave the earlier inheritance return snapshot intact.

- [P243 Inherited protocol and secure getters in Express](../agent-tasks/P243-express-secure/task.md) — A caller's conditional read can depend on two getters in a dependency. Both must see the supplied receiver.

- [P244 Response prototype identity and protected message chains](../agent-tasks/P244-server-response/task.md) — Reusing a method dictionary as prototype storage can overwrite an unrelated host constructor.

- [P245 Legacy HTTP and HTTPS URL parsing](../agent-tasks/P245-http-url/task.md) — A parsed URL remains an object with a live prototype. Native initialization cannot safely bypass inherited constraints.

- [P246 Complete Express import under a declared environment](../agent-tasks/P246-express-import/task.md) — Importing the callable, invoking it and delivering events are separate proof obligations.

- [P247 HTTP and HTTPS destinations before multipart generation](../agent-tasks/P247-form-data-destinations/task.md) — A complete URL parse can coexist with an unresolved upload.

- [P248 Stream inherited lookup through verified data keys](../agent-tasks/P248-stream-misses/task.md) — A missing own Stream property can still resolve on the live Object prototype.

- [P249 Conditional own string names and reflection limits](../agent-tasks/P249-own-names/task.md) — Enumerating names requires complete key metadata. Reading an accessor is a different operation.

- [P250 Symbolic floor and representable endpoints](../agent-tasks/P250-bounded-floor/task.md) — An open real bound can become an attained floating-point result after rounding. Use representable operands and closed output bounds.

- [P251 Single-digit rendering and exact string lengths](../agent-tasks/P251-symbolic-digit/task.md) — An unknown digit has a known length. Its identity does not settle equality with another draw.

- [P252 Conditional client calls in unchanged form-data](../agent-tasks/P252-form-data-client/task.md) — The operation belongs to the dependency. Its caller supplies both the destination and the condition. Unknown header digits need not obscure either fact.

- [P253 EventEmitter prototype name order](../agent-tasks/P253-protected-names/task.md) — A complete name inventory can exist before individual descriptors are available.

- [P254 Conditional form submission and destination selection](../agent-tasks/P254-form-data-selector/task.md) — The destination and decision to submit are separate inputs. Reading one should not force a read of the other.

- [P255 Protected EventEmitter descriptors and method identity](../agent-tasks/P255-emitter-descriptors/task.md) — A partial host API needs guarded assignment as well as guarded invocation.

- [P256 Fresh function data descriptors](../agent-tasks/P256-function-data/task.md) — Copying a descriptor must preserve attribute flags and alias identity even on a callable target.

- [P257 Express application settings initialization](../agent-tasks/P257-express-settings/task.md) — The first additional host effect belongs to the factory invocation. Loading the package alone cannot establish that effect.

- [P258 Configurable ordinary data updates](../agent-tasks/P258-configurable-data/task.md) — Omission retains an existing attribute. Explicit false changes it. A later state cannot retroactively change an earlier descriptor.

- [P259 Conditional application listener registration](../agent-tasks/P259-express-mount/task.md) — The last recorded call can be incomplete even after the settings have been updated.

- [P260 First borrowed listener registration on functions](../agent-tasks/P260-function-listener/task.md) — The application function owns public listener state. Reusing a mutable host record across branches could make an unregistered listener appear present.

- [P261 Express application creation through the CLI](../agent-tasks/P261-express-application/task.md) — Importing a package and calling its factory are different proofs. A completed factory can still have pending callbacks.

- [P262 Verified empty enumeration of interpreted functions](../agent-tasks/P262-function-for-in/task.md) — An own prototype field added to an arrow can be enumerable even though an ordinary constructor has a nonenumerable prototype.

- [P263 Preserve the emitter initialization diagnostic](../agent-tasks/P263-emitter-diagnostic/task.md) — Both a reported failure and its classification can be part of callers’ expectations.

- [P264 Register a route on the returned Express application](../agent-tasks/P264-express-get/task.md) — A registered handler has identity and order before it has any observed request effects.

- [P265 Persistent ordinary prototype reassignment](../agent-tasks/P265-ordinary-prototype/task.md) — Prototype identity is part of the execution state. Updating the original object would corrupt prior aliases and alternative paths.

- [P266 Cycle checks on protected HTTP message prototypes](../agent-tasks/P266-http-prototype-tail/task.md) — Knowing that a particular receiver is absent from a hidden prototype chain says nothing about native member values.

- [P267 Conditional GET handler effects through the Express application](../agent-tasks/P267-express-handler/task.md) — A caller can supply a label to a handler even when the package supplies the routing and query parsing. Both the environment read and the response depend on the same input.

- [P268 Inherited apply for HTTP server setup](../agent-tasks/P268-http-apply/task.md) — The receiver supplied to apply and the function that provided the method can differ. Inspect both before changing server state.

- [P269 Response link to the arriving request](../agent-tasks/P269-response-request/task.md) — A public link may change while an earlier decision such as HEAD body suppression still depends on the original request.

- [P270 Express startup and conditional bind outcomes](../agent-tasks/P270-express-listen/task.md) — A complete listen call and a later failed bind notification can both occur. A registered route has no request effects until delivery.
