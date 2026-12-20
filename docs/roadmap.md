# Symbolic runtime roadmap

Prophet is a use-case-agnostic symbolic execution runtime / VM. For a chosen
program, runtime/version and launch arguments, it transforms the **symbolic
starting environment into the resulting symbolic environment**. Concrete values
and environments use that same representation. Output preserves state,
conditional completions, observable history and unfinished execution boundaries.
The authoritative [runtime/state contract](symbolic-runtime.md) records this
architecture and supersedes the earlier library-first policy-report proposal.

The **CLI is the primary public interface**. Agents should be able to substitute
Prophet for a runtime command, supply a symbolic environment file or use a
supported concrete default, and redirect one serialized result from stdout.
A JS library export is an optional convenience; neither the public protocol nor
the roadmap assumes that Prophet will remain implemented in JS/TypeScript.
JSON and possible JS environment builders are input-authoring choices, not a
requirement to use a particular programming language. The [first CLI schema](cli.md)
is an experimental graph projection; full environment input/output is future work.

Security, bug-finding/debugging, correctness and performance analysis are
higher-level consumers. They own sensitivity classifications, policies, verdicts
and approvals. The core provides values, relationships, state transitions and
effects. Generic origin/dependency information or operation observations can
support many consumers; application-specific meaning stays outside the VM.
Automatic witness generation is another consumer of execution results.

## Current package milestone

The [two-event Express Router check](real-world-target.md#express-router-over-two-events)
now isolates the exact request order that reads an environment value.
The [JSON package check](real-world-target.md#conditional-json-data) proves
nested and duplicate property values for two valid texts through unchanged
package code. The [middleware check](real-world-target.md#express-imports)
proves a conditional charset error before any body bytes are consumed.

The [collection checks](real-world-target.md#conditional-collection-effects)
show how deleting a key changes later reads. The [query serialization checks](real-world-target.md#express-query-serialization)
trace conditional values through the complete nested `qs` import and encoder.
The [query middleware check](real-world-target.md#conditional-query-reads)
follows flat, nested and repeated keys through real package code. A
[caller using the parsed value](real-world-target.md#query-controlled-https-invocation)
can skip an HTTPS call or reach it with one of two possible URLs. The graph
retains the calling module and argument identity. Transport remains unresolved.

The [Express request getter check](real-world-target.md#inherited-protocol-and-secure-getters-in-express)
tracks a caller read through two inherited getters on a declared connection.
The [form-data fixture](real-world-target.md#conditional-client-calls-in-unchanged-form-data)
constructs an empty form. When SEND selects submission, the dependency
parses the URL, creates a symbolic multipart header and calls the HTTP or
HTTPS client. The other path skips loading the package.

The [complete Express import](real-world-target.md#complete-express-import-under-a-declared-environment)
now returns the exported factory. The alternate path skips every package call.

The [destination selection check](real-world-target.md#conditional-form-submission-and-destination-selection)
now combines two possible URLs with an independent SEND choice. Both client
calls retain the matching host and path. The skipped path never reads a URL.

The [Express application check](real-world-target.md#express-application-creation-through-the-cli)
now calls the returned factory. The result links the request and response
prototypes to the app, initializes default settings and holds one mount
listener. It has not received a request.

The [GET registration check](real-world-target.md#register-a-route-on-the-returned-express-application)
retains the original handler after Express creates the query, initialization
and dispatch layers. The handler has not run.

The [direct application check](real-world-target.md#conditional-get-handler-effects-through-the-express-application)
then calls the returned app with two matching URL choices. Only the open ticket
reads LABEL. This is a direct call with plain request and response objects.

The [startup check](real-world-target.md#express-startup-and-conditional-bind-outcomes)
follows app.listen(0) and retains the waiting and failed bind histories.
This check stops before incoming delivery.

1. Support a modeled incoming message acquiring an application prototype
   without losing its native behavior. Preserve the native tail, historical
   aliases and writable request link. Check for later shadowing of native
   methods through aliases before using them.
2. Deliver the same two GET choices through a modeled HTTP event. Compare
   initialization, headers, conditional reads and response completion with
   Node. Add a missing route and an explicit scheduling bound.
3. Compare client argument validation with offline native controls. Preserve
   synchronous errors separately from successful calls and later delivery.
4. Measure runtime, graph size and uncertainty for these same fixtures as
   the supported package and request domains expand.

## What can be checked today

Prophet can answer a specific question about a package when the caller
declares the entry point, inputs and event horizon. A result applies only
to the paths that completed. For a universal claim, every relevant path
must complete and satisfy the assertion. Retain the condition and the
first unfinished operation for each unresolved path.

| Question | Evidence | Remaining limit |
| --- | --- | --- |
| What does the query encoder emit? | [Nested qs](real-world-target.md#express-query-serialization) preserves conditional date and text serialization and rejects swapped ASCII expectations. | Bounded ordinary layouts only. Unknown conversions can stop. |
| Which ordering reaches an HTTPS call? | [Repeated ticket values](real-world-target.md#query-controlled-https-invocation) select an endpoint read and a call only when the second value is open. | Two query orders, two destinations, no transport. |
| Which parsed query triggers a second caller read? | [Express query middleware](real-world-target.md#conditional-query-reads) selects the label only for the open ticket. | Direct middleware invocation over two URLs. |
| Can deleting a key prevent a later environment read? | [side-channel-map](real-world-target.md#conditional-collection-effects) preserves both histories. Only the surviving key triggers the caller’s second read. | Two deletion choices and one object key. |
| Which input selects a file read? | [sirv](sirv-target.md#p060-one-symbolic-get) distinguishes a 404 with no stream from a 200 with an HTML read. | Two unrestricted URL paths remain unresolved. |
| Which event order reads an environment variable? | [Express Router](real-world-target.md#express-router-over-two-events) isolates GET then POST. | One route, two methods and at most two parsed events. |
| Which request leads to a 415 error? | [body-parser](real-world-target.md#express-imports) distinguishes two content types with the same charset. | This observes the next callback before body consumption. |
| Can an assertion about parsed data be proved or disproved? | [json-parse-better-errors](real-world-target.md#conditional-json-data) produces true, false or a result dependent on the chosen input. | Two valid texts. The error formatter is untested. |
| Can a dependency find the right constructor by name? | [get-intrinsic](real-world-target.md#conditional-constructor-lookup) resolves three alternatives and repeats each lookup. | This check never calls the returned constructors. |
| Does the full Express entry load? | [The import spec](../test/express-import.spec.ts) records the last reached operation and a successful skipped import. | The load path remains unfinished. |

Track a package by entry point and outcome. Count an import, a factory
call and a delivered event separately. Extending the input domain should
retain the earlier concrete comparisons and introduce a negative control.
The number of enabled language tests cannot estimate npm coverage.

For a first useful dependency review, choose a pinned package update,
compare install, import and use histories, and show any new effect with
the responsible package, input condition and source location. Report
incomplete analysis alongside observed effects. See the
[security consumer plan](agent-security-analysis.md) for the remaining
work on outbound effects and incident validation.

## Earlier checkpoint — 2026-10-21

The reviewed Instinct P012–P034 integration is published at `573f8cc`. The unchanged
sirv factory and selected GET/HEAD/404/range/validator requests now complete with
explicit embedding-driven stream delivery; earlier application-frontier notes
below preserve history and no longer identify the next missing intrinsic.
Acceptance is bounded, not complete Node/JavaScript or arbitrary-package coverage.
See the [integration review](agent-tasks/integration-2026-10-21/review.md).

[P035](agent-tasks/P035-symbolic-environment/publication.md) is published at
`007afa2`: bounded `--environment` authoring supplies shared symbolic values,
resource facts and parsed request choices through the actual CLI. Optional
arrivals, failed binds/IO and unfinished siblings remain. Full resumption,
process.env authoring and general heap/filesystem snapshots remain separate work.

The owner's durable downstream product is a per-dependency capability gate for a
package.json plus resolved dependency graph, with prompts for newly possible
behavior deep in that graph. Follow the
[security consumer contract](agent-security-analysis.md#owner-product-clarification--2026-10-21).
[P036](agent-tasks/P036-effect-activation/publication.md), published at `348fe0c`, preserves generic dynamic
interpreted activations and direct source origins on existing host invocations.
This prepares file-to-package attribution; it does not establish package identity
or asynchronous registration causality. [P037](agent-tasks/P037-program-identities/task.md)
now exposes immutable captured source identities in the CLI graph so file origins
can be checked against exact bytes. [P038](agent-tasks/P038-net-submission/task.md)
adds pending IPv4 submission with cancellation and explicit unresolved failure,
without delivering connection completion. [P039](agent-tasks/P039-package-timers/task.md)
adds positional startup and persistent timeout configuration for the
[unchanged node-notifier subpath](node-notifier-target.md). It retains pending
callbacks rather than claiming completed package behavior. Next extend outbound APIs through their
actual attempt boundary, then build a benign transitive-dependency policy test,
pinned lifecycle/admission orchestration and an inert original Shai-Hulud benchmark.
An invocation can throw before attempting transport; an unsupported member lookup
establishes neither. A shared utility's direct source must not erase its active
caller. Permissions/verdicts remain outside the VM; analysis alone cannot enforce
capabilities on later native execution.

## Next milestone: pico startup through the CLI, with no environment file

Agreed on **2026-10-02**: run the pinned package's **unchanged Node HTTP startup
script** through Prophet, without supplying a symbolic environment file or
building VM/model objects in caller code. The existing upstream example is the
acceptance target; its package source and options remain unchanged.

Acceptance command (the bounded startup proof now runs through this path):

```sh
prophet --runtime node@24.21.0 -- test/fixtures/pico-static-server-3.0.3/package/examples/pico-http-server.js > result.json
```

Success criteria:

1. The CLI loads the entry script and its relative CommonJS imports from disk,
   preserving `__filename`, `__dirname`, source identities and the pinned package
   bytes. The shared VM executes the original factory, server creation, listener
   registration and listen call; no caller-supplied source graph is required.
2. Prophet builds a documented, read-only starting snapshot automatically, using
   the same symbolic state representation as future explicit input. Capture
   cwd, arguments and required source/runtime facts with provenance; expose
   uncaptured state and resource outcomes. No environment file is required.
3. One serialized symbolic graph appears directly on stdout. It retains modeled state,
   server/callback identities and lexical scope links, ordered effects, program
   output, pending work and modeled environment conditions. Implementation notes
   stay in docs rather than a prose report around the graph. Diagnostics use stderr; target completion
   and Prophet's own status stay distinct. Incomplete serialization is explicit.
4. A supported startup path reaches a modeled server ready and **waiting for
   requests**, after its listening callback and startup message. Top-level
   script completion does not imply server termination. Preserve unresolved
   startup alternatives and future input; do not invent a request to finish the
   run. A partial result stopped at bind is an intermediate step, not this goal's
   successful-startup evidence.
5. A missing environment file is not evidence that port 8080 is available or
   stdout healthy. Preserve modeled unknown bind outcomes as symbolic state;
   document remaining output/scheduling assumptions in the backlog without
   substituting prose for environment facts. Unsupported outcomes remain boundaries.
   No real socket, target filesystem write or native package execution occurs
   during symbolic execution. Separate pinned Node checks validate modeled
   behavior without establishing availability for the target's fixed port.
6. CLI subprocess specs exercise the real command and parse its output, alongside
   entry/import failures and partial execution. Retain package integrity checks,
   existing symbolic request regressions and independent Node startup evidence.

**Delivered so far:** [CLI subprocess specs](../test/cli.spec.ts)
now run the random left/right example with a shared `done` write and preserve
independent draws. The command now captures reached CommonJS/JSON/package sources
and package-format metadata through the shared loader, uses the shared VM and
emits a reference graph with initial and current state, conditional effects and
program completions. [Classified execution boundaries](execution-boundaries.md)
retain unfinished leaf state alongside completed siblings; legacy analysis
failures retain one checkpoint without a completion root. Both report reached
diagnostics on stderr with exit status 2. Stdout is exactly `{ roots, nodes }`, without the old
report envelope or its implementation prose. Output is a nonresumable projection,
not the full state contract. Console, HTTP and its shared EventEmitter builtin
are connected today.

[Import specs](../test/cli-imports.spec.ts) preserve module identities, main id
`"."`, cycles and branch-specific initialization while acquisition shares cached
source bytes and positive/negative probes. [Capture specs](../test/cli-source-capture.spec.ts)
keep read-only non-atomic acquisition distinct from target filesystem execution.
Unresolved bare packages, dependency symlinks/aliases, nonregular/invalid-UTF8
sources and acquisition errors remain explicit boundaries. The unchanged pico
example now enters its original `index.js` and completes its bounded startup.
HTTPS retains a guarded module with opaque APIs. URL and POSIX path use shared
models, even though startup does not reach their APIs. The CLI's `fs` module uses separately acquired
filesystem observations, preserving open/unobserved entries and symbolic resource
availability. No warning state is fabricated.

Supported HTTP setup now retains each bind attempt in the persistent heap.
The CLI uses symbolic success/failure without probing a real port; hostless
`listen` correlates its returned `listening` flag with that outcome. The generic
graph links servers/emitters to lifecycle/listener state through immutable host
metadata, preserving pending attempts and callback lexical identities.
[Binding specs](../test/node-http-binding.spec.ts) explicitly deliver these events
and check current listeners, unhandled errors and retries against [pinned Node
observations](../test/node-http-bind-reference.spec.ts). These are supported model
transitions, not a general event loop or all-callback analysis.

**Bounded startup proof delivered:** the CLI now drains a shared persistent FIFO
after normal entry completion. The unchanged pico subprocess retains both a
ready server with the original startup message and an unhandled bind-error
alternative without that message. Request listeners remain registered without
invented requests. [Queue specs](../test/jobs.spec.ts), [HTTP startup specs](../test/node-http-startup.spec.ts)
and [independent Node observations](../test/node-startup-reference.spec.ts)
check FIFO ordering, deferred explicit-host binding, retries, current captured
state and branch-local abrupt stops. The queue and active/pending jobs survive
graph inspection. This establishes the startup behavior in criterion 4, not
closure of all capture, provenance and serialization requirements above.

The [read-only filesystem adapter](node-filesystem.md#read-only-environment-acquisition)
now supplies the CLI's `fs` builtin and graph-linked state. [CLI specs](../test/cli-filesystem.spec.ts)
prove observed text reads versus descriptor exhaustion and observed missing-index
errors, preserve unobserved contents/children, and exercise actual subprocess JSON
output. Source capture and target filesystem capture remain separate non-atomic
observations. No target write runs natively and binary read/symlink/other capture
boundaries remain explicit.

Complete directory names are now acquired separately from child metadata; see
[enumeration](node-filesystem-enumeration.md).

The assembled CLI now composes this environment with bounded future requests,
POSIX path, process cwd and legacy URL models. Warning presentation and HTTP
notifications use the same FIFO. Unchanged pico automatically retains completed
OPTIONS/405 responses, waiting and bind-error alternatives beside unfinished
GET/HEAD leaves at open symbolic URL parsing. These leaves retain their source
frames and exact state; they do not prove future file-serving behavior.

**Next:** preserve the provider-selection and directory-alias review regressions,
then supply explicit symbolic starting environments through a runtime-oriented
input surface. Reproduce concrete/finite URL file reads and missing-index errors
without bespoke handler glue, and extend generic string/path knowledge toward
open request inputs. Keep transport/stdout assumptions visible.
Explicit environment authoring, arbitrary request exploration and full snapshot
resumption follow this milestone. Preserve the representation needed for them,
but do not make a complete input schema or general resumable VM a prerequisite
for this first no-environment-file run. See [the runtime contract](symbolic-runtime.md)
and gaps REPORT-001, CJS-001, HOST-002, HTTP-001 and CONSOLE-002.

The first bounded [automatic incoming-event checkpoint](external-events.md) is
available with `--max-events 1` or `2`: the Node provider supplies symbolic parsed
requests without a hand-authored concrete request, retaining waiting and failed
bind paths. Multiple/conditional servers share the generic persistent registry.
P040 extends the same horizon to pending TCP completions, invoking actual
connect/ready callbacks until a reached unsupported stream transition. The
[unchanged checkGrowl target](node-notifier-target.md) first reached socket.end
inside its real connect listener. P041 now queues fresh empty shutdown and lets
its actual caller callback report null,true. P042 models its fresh read(0)
registration and normal completion return, preserving pending input and shutdown
while the shared queue can proceed to actual jobs and another bounded event.
That report does not prove a service response or completed OS shutdown.
P043 adds pending shutdown callbacks and writable prefinish/queued finish under
the same horizon; ignored native status remains no syscall-success claim.
Timers, data/EOF and close are not providers, so this is not arbitrary schedule coverage.
Bounds above two explicitly reject; default zero preserves startup. Parsed
method/URL strings overapproximate wire-valid inputs; parser dispatch and
histories beyond two remain work. Preserve [callback summaries and invocation-state dependencies](symbolic-runtime.md#conditional-history-and-callback-knowledge);
retaining a function is not evidence that all its paths were analyzed. The
current startup milestone does not claim coverage of arbitrary future event
sequences. Keep Node public built-ins as the modeling boundary and generic
conditional state/effect graphs as the representation; derive HTTP-focused
inspection views in consumers.

The next larger immutable application is [sirv 3.0.2](sirv-target.md), including
three pinned runtime dependencies and independent Node request references. The
actual CLI imports all four unchanged packages, returns the interpreted factory,
and serializes its nested definitions without leaking native regex objects.
Calling the default factory creates two regex identities and appends them
through shared Array.push, bounded Array.concat and shared Array.forEach. The
default empty ignores list completes; totalist now executes its ordinary
for-loop and reaches sirv's RegExp.test beside a retained filesystem-failure
throw. RegExp.test is the next reached application blocker. Factory startup and
request analysis are still unfinished; regex matching, file metadata and streams
remain target needs.

[P003](agent-tasks/P003-for-statement/task.md) and
[P005](agent-tasks/P005-selection-membership/task.md) are integrated on master
in merge `f6da7af`: shared bounded for-loops preserve lexical cells, abrupt
completions and explicit per-path/shared-work stops. The original ten-item
minimum bound now proves `d[0] < minimum(d)` false for independent Math.random
values, using ordinary comparisons and local state. Generic selection reasoning
also proves the three-input membership assertion, independent of candidate order.
No function name or source recognition is used.

[P004](agent-tasks/P004-loop-min-specs/task.md)'s reviewed specs from
[PR70](https://github.com/netanelgilad/prophet/pull/70) landed unchanged: all9 pass.
Combined source `e18d18e` passes124 suites/3102 tests with46 unchanged skips and
typecheck. Independent semantic review covers14 loop probes and43 selection
probes, plus existing choice regressions. New membership refinement has local
limits (4 leaves, depth16, bounded prior assumptions, no new reentrant exploration);
its tested five-choice case remains unknown, while existing reasoning can still
prove other larger cases. These are precision/work limits, not input restrictions.
Both Muse threads are archived; one active worker/full review remains the policy.
The user's Oct10 instruction is to wait through future provider limits under
active supervision, without duplicate prompts or model rotation.

**Unknown-length loop milestone (P006):** the separately calibrated Atlas Codex
`gpt-6-sol` high worker implemented a verified loop transformation, reviewed at
source0785ba6. [Specs](../test/unknown-length-loop.spec.ts) prove minimum/maximum
bounds and selected-element knowledge for nonempty immutable dense finite-number
arrays across the default uint32 length domain. The VM checks the real base,
an arbitrary body/update transition, exact integer progress and exit, retaining
only verified candidate facts. It preserves prior output, observable counters,
unchanged bindings and private proof caches. No reducer name/source recognition
or enumeration of possible lengths is involved.

The first domain is a function-local loop with `i=1`, `i<a.length`, exact unit
successor and at most one numeric carry initialized from `a[0]`. Top-level loops,
other guards/initialization, multiple carries, calls, abrupt/effectful bodies,
NaN, empty/sparse arrays and mutation use existing ordinary execution or explicit
boundaries. These are open SYM-003/LANG-001 work, not JavaScript restrictions.
See [the proof boundary](for-statement.md#p006-bounded-unknown-length-verifier),
[wiki](wiki/unknown-length-loops.md) and [review](agent-tasks/P006-unknown-loop/review.md).
The source passes126 suites/3156 tests/46 unchanged skips and typecheck;24
independent root probes plus54 feature checks pass together. Full review and
one worker remain the calibration policy.

**Next application increment:** return to unchanged sirv's reached RegExp.test
boundary and scope the smallest shared string/RegExp behavior it needs, with
whole Test262 cases and Node comparisons. Broader loop inference remains a
separate reasoning track; it must not displace the real-application/CLI goal.

Import success is not completed server setup or request analysis. Do not rewrite
package code or equate retained handlers with analyzed requests.

**2026-10-07 resumed workflow:** the user supplied the new
[orchestrator/Atlas Muse playbook](agent-workflow.md). Start with one scoped
Array.concat pilot, independently review code/evidence, improve the prompt and
record knowledge in the [wiki](wiki/README.md) before increasing parallelism.
On 2026-10-08 that pilot was accepted after two implementation correction rounds
and evidence repairs: 120 suites / 2,909 passing tests / 46 unchanged skips,
plus typecheck and five independent reviewer probes. [P002](agent-tasks/P002-array-foreach/task.md)
then added shared forEach, accepted after one source correction round on
2026-10-08: 121 suites / 2,985 passing tests / 46 unchanged skips, typecheck and
12 independent review probes. The selected Test262 corpus is now 260 complete
files / 511 variants. Retain one worker and full review; neither task achieved
a first-review acceptance. External Atlas workers do not wake this orchestrator
automatically: keep active supervision or establish a verified completion trigger
before relying on unattended follow-up (see the playbook).
[Task status and calibration](agent-tasks/README.md) track actual results and
thread archival. [Read-only package scouting](wiki/package-candidates.md) records
serve-handler and http-server as later candidates with concrete analysis questions;
neither is an acquired or analyzed package milestone. The preceding [handoff](autonomous-development.md#handoff-at-the-pause)
is historical; implementation is resumed through workers.

## Following product milestones

1. Extend the first CLI/state contract with explicit symbolic and concrete
   starting environments. Exercise runtime selection, command arguments,
   program output captured inside the result, and distinct CLI/program status.
   Round-trip the supported state subset, preserving identities/correlations;
   expose unsupported serialization or unfinished execution explicitly.
2. Use the unchanged static-server milestone to validate that the public result
   preserves the already-proved outcomes, conditions, effects and unfinished
   responses. Keep source/runtime provenance and execution limits. No sensitivity
   or policy fields are needed to execute this program.
3. Extend generic observable-effect and value relationships through a small
   benign dependency fixture. Independent tools/specs can ask about possible
   network operations, exceptions or work/costs using the same result. Repair or
   reject reached inaccurate/unverified semantics for every consumer.
4. Develop the [downstream security use case](agent-security-analysis.md): pinned
   install/import/use executions, a controlled original Shai-Hulud first-effect
   benchmark with a clean control, and later an npm admission adapter. The
   adapter supplies initial state, invokes the runtime and applies its own policy.
5. Cover authorization gating as a downstream history query on the same result:
   prove that every represented sensitive operation was preceded by its
   required check on the same values, with violating and unknown controls kept
   distinct. This is the runtime-agnostic counterpart to the compile-time
   [`gdp-ts`](https://github.com/rauchg/gdp-ts) proof-passing pattern, asked
   after the fact on unmodified code. No proof, sensitivity or verdict fields
   enter the core representation; see the
   [security consumer note](agent-security-analysis.md#authorization-gating-as-a-history-query).

These priorities precede optional JS library packaging and deeper descriptor
internals without a scenario needing them. Filesystem/transport/language gaps
remain recorded. The [first real application](real-world-target.md) remains an
active regression milestone; full JavaScript/Test262 coverage and advanced
symbolic evaluation remain engine goals.

Longer term, extend the same runtime abstraction to **Bash and GNU tools**,
including cross-process state, pipes and effects when a shell launches Node.
Each runtime/tool needs its own compatible semantics and explicit unsupported
boundaries; this is not current support or permission for native fallbacks.

## Existing proof milestones and engine work

The [implementation gap backlog](implementation-gaps.md) is the durable register
of known missing semantics, assumptions, legacy audit debt, and unverified
coverage. Reconcile it in every increment, including any newly narrowed proof domain.
Do not remove an assumption such as successful binding merely because the next
application statement can execute; closing it needs the recorded evidence.

The first external application target is
[`udivankin/pico-static-server` 3.0.3](https://github.com/udivankin/pico-static-server/tree/6b553fb34e3b5b5bccf3c082bb2cae5f93b9e3be),
a published MIT-licensed static HTTP server with a 150-line implementation and no
runtime package dependencies. Its entire server factory includes imports,
request registration, filesystem access, and listening. The first useful question
is whether a request for an existing directory whose default file is absent can
escape as an unhandled exception, and under which request/filesystem conditions.
Prophet now classifies the bounded missing-versus-empty-directory case: 404 or
escaping ENOENT, with matching pinned Node witnesses. This is a symbolic finding
within its declared domain, not complete server analysis. Selection,
immutable provenance, input/environment domains, result criteria, and the growth
plan are in [the real-world target contract](real-world-target.md).

The earlier execution layers prioritized the language and Node operations needed
to execute this complete target and classify symbolic request/filesystem paths
with supported native witnesses. The next product step preserves that evidence
in the runtime's serialized resulting environment for agents and other tools.
Request streams, JSON, and the discount
endpoint remain valuable milestones, but are not prerequisites for a static
server that does not consume request bodies. Grow to larger real applications
after demonstrating useful analysis on this small one. Each session should
choose an increment that closes a named target gap or improves shared semantic
correctness, and update the target's status without weakening its success criteria.

Current target progress: the complete nine-file published package is vendored
and hash checked, with real HTTP/filesystem reference specs on pinned Node.
Synchronous arrow support lets Prophet load its unchanged module and return the
actual factory. Shared identifier default parameters now initialize its original
`customOptions = {}` for omitted/undefined arguments and preserve supplied
options. Shared data-object spread merges those options; numeric listen overloads
now let the unchanged factory return its actual HTTP server for default port 8080
and supplied port 0. This assumes successful wildcard binding in the declared
primary-process environment. Delivering the deferred listening callback now
executes its untagged template and records the original console message, assuming
healthy stdout. Shared writeHead serialization and the pinned status catalog now
complete OPTIONS/POST/DELETE responses. For an explicitly delivered request
event with an unknown method constrained to be neither GET nor HEAD, Prophet
proves an empty body, status 200 for OPTIONS or 405
otherwise, and the missing intended Allow field caused by reversed arguments.
This symbolically reproduces the native reference's header observation, not a
novel vulnerability. The scoped [POSIX path](node-path.md) and
[legacy URL](node-url.md) models now execute the original GET/HEAD path expression.
The shared [symbolic filesystem](node-filesystem.md) then proves a bounded
exception condition: for `/docs`, a missing directory completes 404, while an
existing empty directory makes the original readFileSync throw ENOENT for its
missing index before committing or ending a response. The tree choice stays
unknown, and all filesystem calls consult that same state. Four matching native
GET/HEAD witnesses independently reproduce the 404 or process-exiting exception.
Source provenance preserves installed-versus-checkout DEP0169 eligibility;
warning delivery stays separate. HTTPS remains opaque. Default readable-file
reads now return shared [Buffer values](node-buffer.md), including fresh identity,
byte length, indexed bytes and persistent symbolic mutations. The unchanged
GET/HEAD regular-file and populated-directory-index paths reach their actual
`data instanceof Error` expression, now false through shared prototype reasoning.
Twenty-six complete Test262 files protect the ordinary operator; symbolic specs
retain conditional relationships and errors. The original success branch now
uses path.parse during MIME selection and completes status 200, response.write,
end and explicit finish delivery. GET serves bytes and HEAD suppresses them;
symbolic index presence also distinguishes success from escaping ENOENT. The
original writeHead argument reversal still discards the intended content headers.
Queued Buffer references are consumed at synchronous end under a declared
healthy schedule without earlier flushes. Shared [choice equality](symbolic-choice-equality.md)
now proves the combined GET/HEAD and index-presence domain: every path reaches
the actual read, an absent index escapes as ENOENT, and success returns 200
with the corresponding body. The false 405 path is eliminated by shared facts,
without filtering. General disjunctive relationships remain unknown under SYM-001.
Shared symbolic effective read/search access and descriptor availability now
classify inaccessible traversal as 404, denied reads as EACCES, exhausted
descriptors as EMFILE, and permitted reads as 200 with the GET/HEAD body. One
symbolic execution retains all sixteen input combinations. Independent real
Node permissions/exhaustion fixtures validate error priority and replay actual
server failures. The platform input defaults to Linux and supports Darwin's
empty-path priority. The baseline applies at filesystem calls, not to a shared
process-wide FD pool: HTTP startup/acceptance still assumes success. Post-open
fstat/read/close failures, descriptor lifetime, namespace races, transport outcomes
and schedules remain backlog work; the runtime CLI/state milestones above set
the immediate priority.
Protocol-to-event dispatch remains a gap: Node treats CONNECT separately, so the
symbolic callback-input domain is not a claim that every wire method reaches it.
Broader property descriptors, later expressions, and the required Node operations
still need their own semantics and specs before broader server claims. Destructured/rest
parameters and implicit arguments remain separate language gaps.

The shared VM already handles selected symbolic branches, mutable objects,
closures, return/throw paths, recursive summaries, numeric bounds, and CommonJS
supplied-source execution, cached local module resolution, and JSON modules. Broader
host compatibility and server analysis remain future work. Each increment
starts with specs and is validated before pushing to `master`.

## CommonJS and require are a compatibility milestone

`require` is a Node host API, not an ECMAScript language feature. Test262 remains
the language conformance suite; it cannot establish compatibility with Node's
module loader. Model CommonJS explicitly and build a dedicated compatibility
suite before relying on it for package proofs. Do not treat loading
`tiny-invariant` once as evidence of general `require` correctness.

Use the [Node CommonJS documentation](https://nodejs.org/api/modules.html) and
[Node's tests](https://github.com/nodejs/node/tree/main/test) as the reference.
Pin an exact Node release and matching upstream test revision when adding the
suite, record them alongside its coverage, and compare behavior against that
release rather than whichever Node happens to run Jest. Use suitable complete,
unmodified upstream cases when feasible; label locally written compatibility
and differential specs separately. Never silently trim an upstream case to pass.

The compatibility backlog includes:

- **Module execution:** file-local scope, wrapper arguments and receiver,
  caller-relative `require`, `__filename`, `__dirname`, the initial `exports`
  alias, replacing `module.exports`, and reassigning `exports` independently.
- **Resolution:** relative and absolute requests, extension/directory handling,
  JSON, package lookup and entry points, package `exports`, built-ins, and
  missing or invalid requests. ESM interoperability, native addons, symlinks,
  platform differences, and further loader APIs remain explicit coverage gaps
  until implemented and tested.
- **Identity and state:** cache keys, repeated loads returning the same export,
  initialization effects occurring once per module instance, cycles exposing
  partial exports, failed initialization and retry, and isolated executions.
- **Failures:** missing modules, parse failures, and exceptions during module
  initialization must propagate with the appropriate observable error behavior.

Specs should run the same module fixture graph in Prophet and the pinned Node
runtime, comparing returned observations, reference identity relationships,
mutations, ordered effects, and error kinds/codes. Temporary fixture files belong
to spec setup; do not add standalone demo runners. The host runtime is an
independent concrete oracle, never a fallback for interpreted execution.

Symbolic specs add obligations that Node's concrete tests cannot cover: loading
a module on only one path must not mark it loaded on another; initializer effects
must not replay when evaluation forks; and exports, cache state, errors, and
effects must remain associated with the paths on which they occurred. A symbolic
module request needs an explicitly supported analysis strategy or an explicit
unsupported result; never pick a convenient concrete module name.

Implement this in reviewable layers: source-file execution and export semantics,
cache/cycles/failures, then the resolution and host support needed by the pinned
package. Track the supported subset at each step. CommonJS compatibility is a
continuing goal; broader Node support is not a prerequisite for the first scoped
package proof.

Current progress: `evaluateCommonJS` executes supplied source with private scope,
named wrapper parameters, receiver/export semantics, and normal/throwing paths.
`createCommonJSLoader` loads an immutable supplied graph through local relative
and absolute requests, with extension probes, directory main/index selection,
package type scopes, JSON modules, ancestor package lookup, self-reference, and
exact conditional exports. Its cache is part of each execution context,
so cycles, retries, retained effects, and conditional loads use ordinary VM
branch state. It supports finite choices of request names and rejects open
symbolic names. The [local compatibility suite](../test/commonjs/README.md) runs
against pinned Node v24.21.0. Export patterns, package imports, host disk
access, further module metadata, implicit arguments, and global eval declarations
remain explicit gaps; no complete upstream Node test is claimed as passing yet.
Shared Error construction and string conversion now support the package's
rejection paths; broader resolution remains a parallel backlog.
The loader also accepts explicit builtin VM modules, with canonical alias
identity and builtin precedence over package lookup. Missing models remain
analysis errors; native `require` is never an execution fallback.

## First published dependency proof

The [published invariant spec](../test/published-invariant.spec.ts) now interprets
the unmodified CommonJS build of `tiny-invariant` 1.3.3. Its complete published
tarball is vendored with verified integrity, per-file hashes, and its original
license; see [provenance](../test/fixtures/tiny-invariant-1.3.3/PROVENANCE.md). Its
[published metadata](https://registry.npmjs.org/tiny-invariant/1.3.3) uses nested
conditional exports: a require selects the default branches leading to
`dist/tiny-invariant.cjs.js`. Honoring only `main` would bypass the actual package
resolution path. Its Error, `String.prototype.concat`, module, and `process.env` behavior
must use shared VM implementations. Supply the modeled environment explicitly,
including development and production settings.

The percentage-normalizer milestone now passes. Its input is an unrestricted
JavaScript number: no finite or non-NaN assumption is supplied. Evaluating both
application and library proves rejection exactly when the range check fails,
or a result in [0, 1]. The lazy message runs once on development rejection,
never on success or in production. Rejection's Error name and message are
concrete. The accepted `Math.random() * 100` proof remains covered too.
Pinned Node comparisons check numeric edge inputs, callback/conversion failures,
and their effect order. The VM uses shared Error, ToString, concat, invocation,
and property operations; no rule recognizes the library's name or source.

One later proof milestone is a replayable counterexample: deliberately weaken
the application's guard, obtain a concrete violating number from the surviving
path constraints, and replay it against the same published package and application
in pinned Node. Start with supported numeric constraints and report unsupported
witness generation explicitly. A failed proof or unknown result alone is not
a counterexample. This is deferred while we build the effectful-server target.

## Side-effecting functions and a Node HTTP server

Model external interactions as part of execution: HTTP responses, logging,
file/database writes, and eventually network calls, timers, and asynchronous
callbacks. Ordinary JavaScript heap writes already have path-aware state;
external effects and their environment need an explicit model too.

A modeled operation must describe its observable arguments, ordered effects,
environment-state changes, possible return values and failures, and callback
behavior where relevant. Keep effects conditional on their execution paths,
preserve resource/reference identity, and let later reads observe earlier writes.
Failed operations may themselves have effects; throwing must not automatically
erase prior writes. External results cannot silently become fixed successful
values. Unmodeled interactions must be reported as analysis gaps, not treated as
pure calls or evidence that the program is safe. Model asynchronous ordering
explicitly as support grows; do not assume one convenient callback schedule.
Distinguish a proof over bounded schedules from a proof over every schedule.

The host boundary is Node's public APIs, starting with `node:http`. Express and
its dependencies are later ordinary interpreted JavaScript above that boundary.
There must be no special VM model for `express()`, `app.post()`, its routing, or
its body parser. Likewise, the model must not infer what an application handler
does from its name or source.

The first complete server proof lives in [the Node HTTP server spec](../test/node-http-server.spec.ts):
it imports `node:http`, creates a server, registers a request callback, listens,
and exports the server. GET `/health` responds with 200 and `ok`; other requests
take the application's 404 branch. The [README](../README.md#first-complete-server-proof-node-http)
shows the complete application source. Pinned Node v24.21.0 reference tests run
that source as a real CommonJS module and send real HTTP requests. They observe
listening, dispatch, completion, and closing, including HEAD's body suppression.
They do not invoke an extracted callback directly. Prophet now evaluates the
same entire module using a supplied `node:http` model. The old builtin-gap
assertion has been replaced with proof assertions over unknown method and URL
strings, alongside direct comparisons of modeled and real Node responses.

The first symbolic HTTP program meets these criteria for its scoped environment:

- The VM evaluates the complete module, including imports, `createServer`,
  callback registration, and `listen`. The server retains the interpreted
  listener in persistent state; creating or listening does not run it inline.
- The modeled environment later delivers a request event to that server. The
  shared VM invokes its registered listener with the appropriate receiver and
  request/response identities. It uses the current state and the closure's
  captured bindings, not a replay of the context at registration time.
- For a declared domain of valid request methods and targets, GET `/health`
  yields 200 and `ok`; other combinations take the 404 branch. Each delivered
  request makes exactly one call to `end`, with response state and effects
  belonging to that request. The route remains unknown when the inputs do.
- Application arguments to `end` and observable HTTP output are separate:
  HEAD suppresses the wire body even when the application supplies text.
  Completion state and event timing must follow the supported Node behavior.
- A thrown listener error is not silently translated into 500. Express's error
  middleware will eventually establish that behavior by executing its own code.

The initial proof domain is successful startup followed by one delivered request
and a successful connection/response. This is an explicit schedule and host
subset, not all Node server behavior. Listening failures, socket failures or
aborts, malformed requests, full EventEmitter behavior, repeated/concurrent
requests, and body-stream timing remain separate acceptance work. Every supported
host operation needs compatibility specs against the pinned Node version; use
suitable complete upstream Node cases where feasible and report missing runner
support. The symbolic method/URL strings are unrestricted: this overapproximates
parsed request fields and does not establish HTTP parsing correctness. These
reference specs are local cases, not upstream conformance.
See [Node's HTTP API](https://nodejs.org/api/http.html), while treating the
pinned runtime and corresponding source/tests as the behavioral reference.

The model supports optional/multiple request listeners, numeric
`listen(port[, callback])` and `listen(port, "127.0.0.1"[, callback])`,
explicit success/error listen notification and successful request/finish delivery, selected response fields,
direct writeHead, the pinned status catalog, string/Buffer writes and end payloads,
and falsy no-payload end. Resource state uses the persistent
heap, and callbacks use the current context and their captured environment.
Omitted-host calls attempt binding immediately while notifications stay deferred;
the explicit loopback-host form waits for modeled lookup/binding completion.
The optional bind transition supplies success or Error failure, including symbolic
choices; the default embedding still selects the older successful-bind domain.
The CLI supplies fresh unknown outcomes and drains supported startup jobs after
normal entry completion. It retains request handlers and any unexecuted tail on
throwing branches. Precise OS errors, address allocation, shared resource contention,
general scheduling and broader listen overloads remain gaps.
Unknown or invalid lifecycle transitions stop analysis instead of picking a
convenient path. A thrown callback remains a thrown or forked completion with
prior effects. The embedding may constrain a path and continue from that state.
Details, independent response observations, and complete upstream blockers are
recorded in [the HTTP coverage document](node-http.md).

Shared listener/event behavior now covers order, removal, one-time listeners,
callback failures, snapshots during dispatch, and conditional registration,
tested independently against pinned Node. HTTP uses that same mechanism for
request, listening, and finish events. Broader events, streams, metadata, and
warning behavior remain gaps; see [event coverage](node-events.md).
Next follow the real target's concrete language/host gaps before adding body
decoding and JSON solely for the saved-discount milestone. An incoming Node
request must not magically contain Express's parsed `req.body`.

## Existing discount proof and later Express integration

The [discount server spec](../test/discount-server.spec.ts) remains an existing
regression example and later integration target: an actual Express application
parses JSON, validates a percentage, writes its normalized value to a fixed UTF-8
file, and completes the response. Its handler source is shared by real Node
reference execution and Prophet's current direct handler proof. That supplied
request/response setup is not an implementation of `node:http`.

Acceptance criteria for the eventual full discount application proof:

- Invalid or missing percentage: exactly one 400 response and no attempted write.
- Valid percentage and successful write: exactly one write of `String(percentage / 100)`
  precedes exactly one 204 response. The converted number lies in [0, 1].
- Modeled write failure: no success response; Express dispatches to error
  middleware, which produces 500. File state follows the declared failure contract.
- Malformed JSON: Express rejects before calling the handler, sends 400, and
  performs no file write.

The reference pins [Express 4.22.1](https://github.com/expressjs/express/releases/tag/v4.22.1)
as an exact devDependency and pins its entire dependency graph through the lockfile
and Yarn cache. It uses actual HTTP and filesystem APIs on Node v24.21.0 inside
isolated spec setup. Concrete observations cover accepted numeric boundaries,
rejected values, absent input, malformed JSON, and a real ENOENT write failure.
These are local compatibility/differential specs, not upstream Node or Express
conformance cases. Use [Express's API reference](https://expressjs.com/en/4x/api/)
and matching source alongside independent concrete checks as coverage grows.

The first iteration now provides a generic synchronous host-function boundary.
Calls, returns, throws, receiver/argument identities, object snapshots, and
resource-state changes remain ordered under their path conditions. Missing
models raise analysis errors. Model implementation errors do not masquerade as
program exceptions. Pure recursive summaries must not discard external effects.
The [host-effect specs](../test/host-effects.spec.ts) cover conditional calls,
shared trace prefixes, failures after mutation, correlated outcomes, and snapshot
inspection. No real external operation runs during symbolic exploration.

The direct handler proof considers an unrestricted JavaScript number, including
NaN and infinities, plus separate nonnumeric domains. HTTP JSON cannot encode
NaN or infinities; the direct function's input domain is deliberately broader.
Its request body is an ordinary object. File state is explicitly either an
existing file with a successful write or an absent file/parent with a pre-write
ENOENT failure; absence is retained on that failure. Only a fixed path and UTF-8
string writes are modeled. Response `end` succeeds. Concrete observations of
this contract are compared with the real Node operation. Other failure modes,
partial writes, complete filesystem Error fields, socket failures, and arbitrary
host API arguments remain gaps, not guarantees established by this proof.

Continue in these increments, each with specs and a focused commit to `master`:

1. **Complete Node HTTP reference:** established; the exact source now also has
   symbolic proof assertions and concrete model/Node response comparisons.
2. **Builtin imports and server lifecycle:** the scoped canonical registry,
   `createServer`, `listen`, and deferred registered request delivery now pass.
   Broader overloads, listen outcomes, further EventEmitter APIs, and addressing remain.
3. **HTTP response behavior:** the scoped health-server proof passes, including
   completion flags, committed wire status, and HEAD body suppression. Numeric
   status conversion, null/empty payloads, 204/304, and UTF-8 edge cases have
   independent Node checks. Direct writeHead now commits explicit data/string
   header fields and a status/reason, with failure-order and snapshot checks.
   Ordered string/Buffer writes now assemble bytes at synchronous end, preserving
   alias mutation and symbolic paths. Normal write returns stay unknown without
   capacity facts. Progressive/framing headers, write callbacks/encodings, socket
   failures, backpressure events and richer completion schedules remain. No real sockets run in symbolic analysis.
4. **Shared event listeners:** the scoped registration, invocation order,
   removal, one-time listeners, mutation during delivery, failures, and
   path-dependent state now pass. HTTP listening/request/finish callbacks reuse
   that implementation, preserving current captured bindings and explicit event
   delivery. Metadata events, EventEmitter warning generation, streams, and
   broader APIs remain gaps. Scoped process warnings can now use the same
   next-tick FIFO as HTTP startup, with independent Node ordering checks.
5. **First real application:** follow [the pinned target contract](real-world-target.md).
   Whole-source provenance and Node reference specs are established. Arrow
   functions allow the actual module to load, and identifier defaults now run
   when invoking the factory. Shared data-object spread merges options, and the
   numeric omitted-host listen overload now returns its server under the stated
   successful-binding assumption. Shared templates and console effects now
   complete the original listening callback under healthy stdout. Scoped direct
   headers/status codes now complete OPTIONS/POST/DELETE, and explicitly delivered
   request events with symbolic non-GET/HEAD methods prove missing Allow plus
   conditional 200/405 responses. Wire-to-event dispatch remains unmodeled. The inspected
   fields exclude automatic Date/connection/framing. Scoped legacy URL parsing
   and POSIX join/normalize now compute the original GET/HEAD request path.
   A shared symbolic tree classifies missing-directory 404 versus empty-directory
   escaping ENOENT before any response commit. Matching native GET/HEAD/tree
   witnesses replay both conditions. Source-based DEP0169 eligibility and a
   default-warning state preserve the diagnostic boundary; an optional shared
   next-tick queue preserves warning/startup ordering. Successful
   default reads now return Buffer values and the shared `instanceof` check is false;
   path.parse now selects MIME and the original write/end/finish path serves files
   under the declared healthy consume-at-end schedule. Per-method symbolic index
   presence distinguishes successful bytes from escaping ENOENT. Shared equality
   refinement now proves the combined GET/HEAD domain too, preserving method/body
   correlation and excluding the impossible 405 without filtering paths. General
   disjunctive reasoning remains incomplete (SYM-001); P049 proves additional
   bounded guard relationships while retaining variable-result unknowns.
   Byte mutations reuse the persistent heap and retain symbolic correlations.
   Effective access and baseline descriptor availability now establish EACCES,
   EMFILE, 404 and successful GET/HEAD outcomes with native witnesses. Credential
   policy, cross-host descriptor accounting, post-open failures and races remain.
   Broader filesystem classification remains open. Continue filling shared language, response,
   URL/path, and filesystem gaps needed for concrete module execution. Add
   symbolic request and filesystem choices, classify exception
   paths, and replay supported violating cases. No body parser or Express model
   is needed to analyze the static server. Document remaining domains rather than
   claiming full application safety from the first bounded proof.
6. **Request streams and effectful application:** deliver body chunks/end/errors
   with explicit ordering, then decode and parse through supported semantics.
   Revisit the discount endpoint on raw Node HTTP with modeled filesystem writes
   and explicit application error handling. Expand failures and request sequences.
7. **Express as ordinary JavaScript:** load its unmodified package/dependency
   sources and evaluate its actual setup, routing, body parsing, and middleware.
   Missing language or other Node APIs become shared VM features with their own
   specs. No replacement Express implementation or source rewriting. Earlier
   source inspection identified `path.relative`, `process.cwd()`, and V8 stack
   APIs in its dependency tree; those remain later compatibility work.
8. **Richer environments and larger real applications:** additional filesystem failures, authentication,
   asynchronous storage, and scheduling alternatives. Authentication guarantees
   are relative to its modeled boundary; exploration bounds remain explicit.

A direct handler call alone does not establish Node HTTP setup/dispatch or
Express behavior. Samples and successful reference executions validate models
and regression cases; they never replace an all-input symbolic proof. Effect
snapshots currently inspect heap state and facts; they must not be used to
recreate stale environments for deferred callbacks. Event delivery needs the
current execution context and the listener's normal captured environment.


## String reasoning alongside the host boundary

The [symbolic string increment](symbolic-strings.md) adds shared concatenation
length relationships and slice inference over unrestricted string middles.
Known prefix/suffix extraction and removal now prove useful properties without
enumerating possible input text. Concrete/coercion semantics have complete
Test262 cases and independent pinned Node comparisons; unprovable content stays
unknown. This prepares richer request/path reasoning for the real target without
claiming filesystem containment from textual prefixes. Next string work includes
startsWith/endsWith, richer length/equality constraints and slice composition;
regex/search, characters, legacy split/substr and allocation failures remain in
the backlog. It is independent of the next HTTP response increment.


The bounded event registry now composes histories through two arrivals, keeping
waiting and shorter histories, current listeners/resources and classified stopped
siblings. CLI nextTick draining occurs between normal arrivals and after the last
one. A stateful `/arm` then `/fire` spec now reaches the second-request failure;
its one-event domain cannot fabricate the prior arming request. This is a bounded
history result, not a general callback summary or proof over arbitrary timelines.

Current continuation plan: [next work after P047](next-work.md).


## 2026-10-29 owner priority: broader unchanged-package coverage

The owner deferred the security CLI and requested continued generic syntax and
API support from real packages. [P044](agent-tasks/P044-array-map/task.md) follows
sirv's actual compression path: shared map for extension setup, then unshift for
gzip candidate order. Retain other TCP input/timer work as open, and select
further increments from reached package execution or concrete semantic defects.
This does not change the agnostic runtime/state contract or establish entire
Node/npm coverage. Brotli dispatch, percent-encoded paths, dev filesystem mode
and broader syntax remain useful future target paths with explicit boundaries.


P045 extends the unchanged sirv target through bounded ASCII /i matching and
String.startsWith: Brotli precedence/fallback and declared development filesystem
paths complete with pinned Node references. Non-ASCII case folding, codec/binary
fidelity and wider failures remain explicit. Next concrete API target: decodeURI
for percent-encoded request paths; custom-ignore RegExp construction is another
reached path. Continue generic VM support; security CLI remains deferred.

P046 adds shared bounded decodeURI and typed intrinsic tag-traversal boundaries.
Unchanged sirv now resolves encoded ASCII filenames and preserves reserved or
caught malformed paths. P054 removes the reached lowercase boundary using pinned
Unicode17 default mappings, contextual sigma, expansions and surrogate preservation.
Development-mode Unicode dispatch completes. P055 removes the next reached
`name.normalize()` stop with Unicode17 NFC/NFD/NFKC/NFKD. The original cached
request and an added decomposed-filename request complete on their declared
domains with native controls and original filesystem spelling preserved. Official
normalization corpus and every-scalar checks supplement whole upstream tests;
open strings/forms, exotic conversions and broader application paths remain open.
RegExp construction for custom ignores remains another demonstrated path.

P047 follows the user's three approved adversarial proof examples. Conditional
sorting already reduces through order facts; bounded exact-integer comparison
normalization proves transfer conservation across aliases, and a verified joint
counter invariant proves classification totals for symbolic length0..1000000.
Broken counterparts remain nonconstant or explicitly unfinished. This extends
reasoning rather than Node API surface; [domains and residuals](adversarial-proofs.md)
include IEEE restrictions, conservative heap checks and fallback merge limits.

P048 advances the user-prioritized adversarial reasoning track with bounded
nonlinear determinant preservation, alias-aware exception rollback and weighted
three-counter induction. [Domains and residual limits](adversarial-proofs.md#p048-nonlinear-exceptional-and-weighted-reasoning)
remain explicit; these do not imply general nonlinear or loop theorem proving.


P049 (independently reviewed; validation recorded in its task) follows with bounded mutable-array
compaction, sorted binary search and callback settlement. Shared conditional
member references and Math.floor remove demonstrated execution blockers; generic
finite-choice reasoning preserves aggregate order facts and bounded refinements. [Contracts](adversarial-proofs.md#p049-mutable-sequences-search-and-callback-state)
cover each fixed length0..4 and an explicit0..3 event horizon with single optional
reentry. Arbitrary-length mutable induction and automatic unbounded Node event
exploration are subsequent work, not consequences of these examples.

P050 adds direct persistent stores to ordinary arrays whose conditional layouts
have no shared element vector. This preserves mutation after finite length joins
and sparse holes, an incremental prerequisite toward unknown-length sequence
stores. It does not yet change symbolic snapshot mutability or prove compaction
for arbitrary lengths. See [task](agent-tasks/P050-joined-array-writes/task.md).

P051 follows with persistent numeric overwrites at proved-present concrete indices
of unknown-length dense arrays, snapshot isolation and symbolic read-over-write.
It preserves conditional stores through joins and declines immutable-template
summaries on changed snapshots. Next are symbolic-index stores and mutation-aware
invariants; full stable compaction over arbitrary lengths remains unproved.
See [task and review](agent-tasks/P051-symbolic-array-stores/task.md).

P052 adds bounded comparison reuse across equivalent safe-integer operands,
including remembered false comparisons without inferring reverse order under NaN.
The shifted root-length guard now establishes slice index presence on its original
input domain. This is a shared reasoning increment; symbolic-index stores,
mutation-aware arbitrary-length induction and broader package coverage remain
open. See [task and evidence](agent-tasks/P052-safe-integer-guards/task.md).

P053 develops proved-present symbolic-index stores with ordered guarded histories,
correct assignment evaluation order and persistent slice snapshots. This supplies
shared mutation semantics needed by unknown-length compaction proofs; arbitrary
length changes and store-aware induction remain subsequent work. See
[task/review](agent-tasks/P053-symbolic-index-stores/task.md) for current validation.

P056 adds catchable TypeErrors for known nonconstructors and generic intrinsic
construction dispatch with explicit selected identity before ordinary allocation.
Partial Math object and own-symbol absence facts preserve inherited hooks and
unknown metadata. This is a shared prerequisite; RegExp is still unimplemented.
Next correct the newly exposed preexisting Math.round/legacy method metadata
unsoundness, then consume the hook for unchanged sirv custom ignores with pinned
syntax validation. Symbolic length changes and store-aware induction remain open.
See [construction contract](intrinsic-construction.md) and task evidence.

P057 corrects the preexisting Math.round malformed-result/coercion/unknown-to-NaN
bugs and random/round native constructibility. Shared CLI Math now exposes the same
semantics with per-run persistent heap isolation. Known numbers/finite choices,
signed zero/ties and effects pass; open rounding remains unsupported rather than
concretized. Next consume intrinsic construction for unchanged sirv custom ignores;
Number.EPSILON and wider metadata remain conformance gaps, and store-aware symbolic
sequence induction remains an independent roadmap goal. See [rounding contract](math-round.md).

### P058: RegExp constructor prerequisite and retained HTML target

[P058](regexp-constructor.md) supplies shared RegExp call/new, IsRegExp, clone and
bounded independent syntax validation. Its conservative grammar/resource exclusions
remain visible, and matching stays in the existing domain. The SAME unchanged sirv
single:true/index.html custom-ignore scenarios advance to string += at build.js107.
Their desired request completion remains open; P059 should add shared compound
assignment and rerun the original domains. Neither an exact frontier assertion nor
native reference output establishes completed symbolic request execution.

### P059 shared addition and unchanged HTML fallback

[Addition](wiki/addition-assignment.md) completes the original custom-ignore
[request scenarios](sirv-target.md#p059-custom-ignore-and-html-fallback).
Next deliver one parsed GET with a symbolic URL to the same server. Prove that
the status, stream path, headers and body depend on the route. Also include
an independent open-string mode and preserve any stopped paths and prior
effects without inventing completed responses. Continue generic runtime work
with policy and package approval deferred.

### P060 URL alternatives and unfinished histories

The [single GET](sirv-target.md#p060-one-symbolic-get) now preserves outcomes
through both a normal join and a partial result. Open strings reach indexOf.
Next extend the declared environment to partial process.env reads through the
CLI and compare a real dependency under two modes sharing one flag. A variable
omitted from the declaration must never acquire the analyst's machine value.

### P061 process.env through the CLI

The [declared process model](node-process.md#declared-processenv-reads) preserves
one production flag across a dependency's initialization and lazy callback.
Next follow a declared mode into a nested dependency's deferred TCP attempt.
Check source identity, initiating callers, submission, unfinished siblings
and the absence of network calls on the disabled path. Use modeled transport.

### P062 transitive behavior under declared inputs

[One nested helper](node-notifier-target.md#p062-conditional-transitive-submission)
now demonstrates disabled import, unsupported host, actual submission and
callback histories. Next preserve who queued deferred work as a separate link
from the current dynamic caller. Require graph export to survive long chains.

### P063 and P064 queue origins and deep graphs

[Queued effects](interpreted-activations.md#fifo-scheduling-origins) can now be
traced to their scheduling activations. Long histories survive graph export.
Next run unchanged has-flag through the CLI to evaluate launch arguments,
symbolic queries and first-match ordering around the option terminator.

### P065 command-line argument search

[Unchanged has-flag](array-indexof.md) now distinguishes symbolic queries
before and after an option terminator. Next compose that dependency with
supports-color 6.1.0 to test actual environment key presence, standard
stream identity and flag precedence. Keep undeclared host facts visible.

### P066 conditional imports and configuration

[Unchanged supports-color](supports-color-target.md) initializes both stream
levels from the same symbolic override. An undeclared key stops the importing
branch. Follow with numeric overrides and broader terminal facts.

### P067 numeric extrema

[Numeric override](supports-color-target.md#numeric-override) joins two
levels in one graph. The shared numeric model also proves conditional
extrema bounds when values exclude NaN.

### P068 CI markers

[Conditional reads](supports-color-target.md#ci-markers) exercise shared
some and explicit platform. Follow the same question into the JSON-driven
rules in is-ci and ci-info.

### P069 vendor-list operations

[Universal predicates](wiki/array-predicates.md#universal-predicates)
support array-valued vendor rules. Next validate the full import, the
hidden list and the conditional output of a caller under pinned Node.

### P070 ordinary data attributes

The [CI fallback](ci-info-target.md) now distinguishes conditional output
through two unchanged modules. Next follow the vendor-specific switch
and trace conditional effects through an additional dependency.

### P071 switch and a transitive dependency change

[Two installed trees](transitive-update.md) isolate a nested adapter version
change. Shared JavaScript and host behavior explain the conditions and
origin of the new operation. Unknown DNS and immediate failure remain
visible. Next attribute environment accesses to their actual source.

### P072 observable environment access

The [update graph](transitive-update.md#environment-origins) preserves the
distinct locations of configuration reads and network activity. Continue
with conditional absence in the same declared input tree.

### P073 conditional absence and real release comparison

A [pinned package update](supports-color-target.md#release-comparison)
changes the read set and observable levels on a shared declaration.
Next examine environment enumeration in debug.

### P074 nested import

[debug and ms](debug-target.md) exercise package-local resolution and
a conditional import. Keep environment enumeration separate from a
single known variable read. Validate complete inputs against Node next.

### P075 reduction

[Finite reduction](../test/array-reduce.spec.ts) supplies the next
operation in debug option handling. Exercise it through the package
once the launch can specify a complete environment.

### P076 complete environment

[debug](debug-target.md) reaches the absent file descriptor setting
through a complete empty environment. The next language operation is
parseInt coercion. A partial declaration remains a required control.

### P077 ordered coercion

The [debug import](debug-target.md) now reaches a delete reference after
coercing an absent DEBUG_FD. Preserve member-reference order, conditional
presence and the exact effect prefix when modeling removal.

### P078 member delete

The [debug import](debug-target.md) now reaches regexp splitting with
the preceding removal visible. Preserve conditional names and insertion
order when adding assignments. Validate both against isolated Node launches.

### P079 literal fidelity

The global parseInt comparison from P077 now agrees with pinned Node.
[Numeric controls](../test/numeric-literals.spec.ts) keep a symbolic
choice unresolved when adjacent representable values differ.

### P080 unchanged debug import

With DEBUG absent, [debug and ms](debug-target.md) now finish import.
Compare an enabled namespace under the same process model next.

### P081 symbolic namespace choice

[debug](debug-target.md#a-namespace-choice) now exposes activation and the
corresponding environment transition in one run. Next validate inclusion
and exclusion expressions with the same setup.

### P082 wildcard exclusions

[Namespace matching](debug-target.md#excluding-a-namespace) distinguishes
the effect argument from the sequence of operations. Compare real package
releases under the same declared namespace alternatives.

### P083 two real resolutions

The [debug comparison](debug-target.md#two-releases) now distinguishes
added enumeration despite an unchanged exported result. Follow its factory
through pipe detection and namespace hashing before importing consumers.

### P084 terminal observations

The [color predicate](debug-target.md#color-selection) queries descriptor
2. Next reach the namespace calculation and verify creation against Node.

P085 reaches [disabled logger creation](debug-target.md#logger-creation).
Keep real package probes through the next caller, including the route
compiler in Express, with unfinished paths beside successful calls.

[P086](agent-tasks/P086-express-layer/task.md) The Express Layer import and direct request helper pass. Continue through capture-based parameter replacement in the constructor.

[P087](agent-tasks/P087-captures/task.md) Ordered split captures pass. Carry their spans through replacement callbacks in the Express path compiler.

[P088](agent-tasks/P088-replacers/task.md) Replacement callbacks reach the Express compiler loop and the debug uppercase operation. Follow those real package paths.

[P089](agent-tasks/P089-while/task.md) The Express compiler reaches RegExp.exec in a while guard. Continue through stateful matching and debug option normalization.

[P090](agent-tasks/P090-uppercase/task.md) The original debug option callback completes on both values of DEBUG_SHOW_HIDDEN. Continue through the Express compiler’s stateful matching.

[P091](agent-tasks/P091-exec/task.md) The path compiler reaches its negative assertion. Extend the ordered matcher and keep unsupported syntax explicit.

[P092](agent-tasks/P092-lookahead/task.md) The original compiler distinguishes the item route from a miss. Continue with ordinary property assignments on the resulting RegExp.

[P093](agent-tasks/P093-regexp-properties/task.md) The Express layer selects a literal route and clears state after a miss. Continue through encoded parameters and malformed input.

See the [real package checkpoint](real-world-target.md#real-package-checkpoint-at-p093) for entry points, observations and remaining limits.

[P094](agent-tasks/P094-decode-component/task.md) The original Layer decodes valid IDs and annotates malformed inputs with status 400. Follow these paths through queued HTTP arrivals.

[P095](agent-tasks/P095-layer-events/task.md) The CLI preserves all 13 response histories. Continue into Express Route registration and method dispatch.

[P096](agent-tasks/P096-http-methods/task.md) Express Route loads its verb methods. Continue through arguments collection and array-like slicing during registration.

[P097](agent-tasks/P097-arguments/task.md) Express Route registration reaches Array.prototype.slice.call(arguments). Support ordinary array-like receivers next.

[P098](agent-tasks/P098-array-slice/task.md) A registered GET handler answers the Express method predicate for HEAD and declines POST. Exercise invocation and next calls.

[P099](agent-tasks/P099-request-proxy/task.md) The unchanged request helper now distinguishes direct access and proxy selection. Continue through Express Router dependencies.

[P100](agent-tasks/P100-router/task.md) The original Router import reaches depd stack capture. Preserve this host boundary through the CLI.

[P101](agent-tasks/P101-dispatch/task.md) Express Route dispatch preserves normal and error continuations. Continue through the stack hook used by the Router factory dependency.

[P102](agent-tasks/P102-stack-hooks/task.md) Router import preserves the unsupported stack capture in depd. Model lazy stack access and supported call sites before completing this import.

[P103](agent-tasks/P103-source-sites/task.md) Direct CommonJS calls retain supported positions. Continue with stack capture and deferred formatting.

[P104](agent-tasks/P104-lazy-stack/task.md) A zero-frame capture supports a lazy user formatter. Use supported synchronous sites to model bounded nonzero captures.

[P105](agent-tasks/P105-route-events/task.md) An application-supplied request projection reaches Route.dispatch. Support ordinary writes to the actual incoming request next.

[P106](agent-tasks/P106-request-fields/task.md) Express Route.dispatch now uses the delivered request directly. Full Router import still needs stack call sites in depd.

[P107](agent-tasks/P107-call-sites/task.md) The CLI now formats verified synchronous frames. Determine how many additional opaque sites a fresh CommonJS require contributes.

[P108](agent-tasks/P108-loader-tail/task.md) The unchanged Router reaches Object.create(null) in depd after looking up the Express caller. Implement null and ordinary prototype creation next.

[P109](agent-tasks/P109-object-create/task.md) The warning dictionary in depd can now be created. Verify legacy Url construction before advancing the Router import.

[P110](agent-tasks/P110-legacy-url/task.md) The unchanged parseurl helper chooses between a cache hit and fresh parsing. Check which prototype helper the Router loads next.

[P111](agent-tasks/P111-router-dependencies/task.md) The setprototypeof helper needs the Object.setPrototypeOf intrinsic. Verify its identity before exercising the Router factory.

[P112](agent-tasks/P112-set-prototype/task.md) Check Router import against the native helper export, then model changes to the prototype of an interpreted function.

[P113](agent-tasks/P113-router-import/task.md) Router imports with the expected helper and methods. Next preserve function prototype links across assignments and symbolic joins, then compare Router creation and registration.

[P114](agent-tasks/P114-function-links/task.md) Wire persistent links into Object.setPrototypeOf for admitted interpreted functions and test a Router factory call.

[P115](agent-tasks/P115-constructor-links/task.md) Router creation and registration through route(path).get(handler) work. Exercise the shorter registration path through apply and array allocation inside dispatch.

[P116](agent-tasks/P116-apply/task.md) Verify router.get registration and exercise the array lengths used when Express saves request state.

[P117](agent-tasks/P117-array-overloads/task.md) Compare the full Express Router factory and its handling of a parsed request with Node.

[P118](agent-tasks/P118-router-http/task.md) A single parsed request now reaches the real Express Router. Broaden the histories and include routing conditions and incomplete branches before claiming wider coverage.

[P119](agent-tasks/P119-cache-presence/task.md) Extend request-level checks to a second arrival with distinct caches and state shared across invocations.

[P120](agent-tasks/P120-sparse-writes/task.md) Continue with joint Boolean proofs while retaining explicit limits on large and conditional arrays.

[P121](agent-tasks/P121-boolean-identity/task.md) Use shared decisions to verify when earlier inputs change later effects, while retaining the observed branch guard.

[P122](agent-tasks/P122-ordered-router/task.md) The unchanged Router preserves conditions across two requests. Follow the full Express import through body-parser and its lazy exports.

[P123](agent-tasks/P123-express-import/task.md) Verify the generated callable export supports named lazy getters before advancing the Express import.

[P124](agent-tasks/P124-getter/task.md) Verify body-parser creates all four getter slots without reading any parser implementation.

[P125](agent-tasks/P125-body-parser/task.md) Keep conditional dependency paths when an unmodeled builtin is encountered, then model the numeric operation reached by bytes.

[P126](agent-tasks/P126-builtin-boundary/task.md) Model numeric initialization in bytes.

[P127](agent-tasks/P127-pow/task.md) Preserve the identity of async_hooks on load.

[P128](agent-tasks/P128-opaque-host/task.md) Distinguish setImmediate detection from scheduling.

[P129](agent-tasks/P129-immediate/task.md) Evaluate Number conversions during statuses initialization.

[P130](agent-tasks/P130-number-call/task.md) Recheck the locked Express root and each delayed parser read.

[P131](agent-tasks/P131-express-frontier/task.md) Implement util.inherits for the parser path and inspect own descriptors before modeling the collection prototypes reached by object-inspect.

[P132](agent-tasks/P132-inherits/task.md) Check descriptor reads for ordinary properties and named getters.

[P133](agent-tasks/P133-descriptors/task.md) Follow status-code conversion through charAt.

[P134](agent-tasks/P134-char-at/task.md) Check the metadata changes used to name each generated HTTP error.

[P135](agent-tasks/P135-function-metadata/task.md) Model the Map and Set probes demanded by object-inspect.

[P136](agent-tasks/P136-collection-probes/task.md) Verify parser selection and HTTP class construction against Node.

[P137](agent-tasks/P137-parser-classes/task.md) Retain the identity of fs.ReadStream without executing a filesystem operation.

[P138](agent-tasks/P138-readstream/task.md) Inspect the remaining collection checks in object-inspect.

[P139](agent-tasks/P139-weak-probes/task.md) Preserve the sibling path when later prototype inspection hits an unavailable method.

[P140](agent-tasks/P140-conditional-imports/task.md) Load stream and zlib by identity, then expose Boolean.prototype.valueOf and continue testing unmodified imports.

[P141](agent-tasks/P141-stream-import/task.md) Unbox Boolean receivers during intrinsic inspection.

[P142](agent-tasks/P142-boolean-value/task.md) Evaluate the match operation borrowed from the String prototype.

[P143](agent-tasks/P143-string-match/task.md) Observe Node buffer string exports without exposing a partial list as full symbol-aware enumeration.

[P144](agent-tasks/P144-buffer-exports/task.md) Recognize the BigInt feature checks during query initialization.

[P145](agent-tasks/P145-bigint-probes/task.md) Verify shared Buffer prototype identity against filesystem results.

[P146](agent-tasks/P146-buffer-prototype/task.md) Compare Uint8Array.from with the distinct Buffer factory.

[P147](agent-tasks/P147-uint8-array/task.md) Verify safe factory selection and the next parser and Express boundaries in the CLI.

[P148](agent-tasks/P148-safer-buffer/task.md) Guard the missing symbol enumeration feature and model pinned process version reads before advancing more dependencies.

[P149](agent-tasks/P149-own-symbols/task.md) Use registered symbols for concrete identity checks.

[P150](agent-tasks/P150-node-versions/task.md) Trace the next import in the stream setup.

[P151](agent-tasks/P151-transform-prototype/task.md) Support descriptor maps for ordinary prototype creation.

[P152](agent-tasks/P152-symbol-identity/task.md) Share the same primitive identity model with host metadata.

[P153](agent-tasks/P153-enumerability/task.md) Follow descriptor-based creation in iconv-lite.

[P154](agent-tasks/P154-descriptor-maps/task.md) Apply reflection only to known prototype links.

[P155](agent-tasks/P155-prototype-reflection/task.md) Check Node metadata accessed by object-inspect.

[P156](agent-tasks/P156-inspect-custom/task.md) Check both loading and skipping unmodified dependencies.

[P157](agent-tasks/P157-guarded-imports/task.md) Implement prototype setters and path.extname, then rerun both package paths with declared alternatives.

[P158](agent-tasks/P158-posix-extname/task.md) Remove recursive key collection on large JSON dictionaries.

[P159](agent-tasks/P159-literal-prototypes/task.md) Model Number.isNaN for feature probes and rerun object-inspect.

[P160](agent-tasks/P160-key-iteration/task.md) Bound callback work separately while processing large MIME dictionaries.

[P161](agent-tasks/P161-number-isnan/task.md) Reach the array length descriptor feature probe.

[P162](agent-tasks/P162-foreach-visits/task.md) Compare the selected lazy exports on native Node and both CLI paths.

[P163](agent-tasks/P163-parser-exports/task.md) Read the own length descriptor on ordinary arrays, then verify the strict arguments probe and the next unchanged dependency paths.

[P164](agent-tasks/P164-array-length/task.md) Model the throwing callee accessor used to discover the intrinsic TypeError function.

[P165](agent-tasks/P165-arguments-callee/task.md) Follow has-symbols through actual Symbol creation.

[P166](agent-tasks/P166-fresh-symbols/task.md) Recheck global numeric conversion and activation after adding Symbols.

[P167](agent-tasks/P167-global-isnan/task.md) Verify conditional request skips through the unchanged JSON middleware.

[P168](agent-tasks/P168-middleware-skips/task.md) Follow Reflect.apply and exercise a matching unsupported charset through the same middleware.

[P169](agent-tasks/P169-reflect-apply/task.md) Track the prototype reads in the unchanged binding helpers.

[P170](agent-tasks/P170-error-stack/task.md) Carry native Error identity through prototype changes.

[P171](agent-tasks/P171-error-prototypes/task.md) Check the inherited prototype getter used by dependencies.

[P172](agent-tasks/P172-legacy-proto/task.md) Follow the constructor prototype chain in get-intrinsic.

[P173](agent-tasks/P173-error-data/task.md) Verify message and name on the unsupported charset path.

[P174](agent-tasks/P174-typed-array-links/task.md) Continue the get-intrinsic global checks.

[P175](agent-tasks/P175-json-charset/task.md) Follow the AggregateError check and then the subsequent global probes. Exercise actual stream paths separately.

[P176](agent-tasks/P176-aggregate-error/task.md) Follow ArrayBuffer identity during intrinsic discovery.

[P177](agent-tasks/P177-array-buffer/task.md) Follow the computed iterator access in get-intrinsic.

[P178](agent-tasks/P178-array-iterator/task.md) Verify the next global namespace read.

[P179](agent-tasks/P179-atomics-identity/task.md) Verify typed array globals on the same import path.

[P180](agent-tasks/P180-typed-array-constructors/task.md) Follow the DataView read during intrinsic setup.

[P181](agent-tasks/P181-guarded-constructors/task.md) Investigate numeric dates without assuming a live clock.

[P182](agent-tasks/P182-numeric-date/task.md) Exercise URI encoding during intrinsic discovery.

[P183](agent-tasks/P183-uri-encoding/task.md) Check global isFinite without conflating finite values and non-NaNs.

[P184](agent-tasks/P184-global-isfinite/task.md) Follow the JSON namespace and parse typed data.

[P185](agent-tasks/P185-json-parse/task.md) Check observable data keys through unchanged package code.

[P186](agent-tasks/P186-json-package/task.md) Enable empty Map and Set construction with guarded iterator identities.

[P187](agent-tasks/P187-empty-collections/task.md) Follow parseFloat in get-intrinsic and check Set on its own.

[P188](agent-tasks/P188-parse-float/task.md) Check the Promise and Proxy probes.

[P189](agent-tasks/P189-promise-proxy/task.md) Check string iterator lookup in the intrinsic table.

[P190](agent-tasks/P190-string-iterators/task.md) Check the intentionally caught null property read in get-intrinsic.

[P191](agent-tasks/P191-nullish-read/task.md) Confirm package resolution of the first newly reached ES module.

[P192](agent-tasks/P192-module-format/task.md) Model synchronous ES module linking and evaluation with explicit cycle and asynchronous boundaries.

[P193](agent-tasks/P193-module-declarations/task.md) Resolve the selected static binding to a CommonJS dependency under explicit format limits.

[P194](agent-tasks/P194-module-forwarding/task.md) Trace the selected wrappers through the JavaScript function constructors they import.

[P195](agent-tasks/P195-function-boundaries/task.md) Model the callable identity and constructor chain before interpreting suspension.

[P196](agent-tasks/P196-express-forwarding/task.md) Support async function creation and constructor identity, with explicit boundaries on unmodeled invocation.

[P197](agent-tasks/P197-async-expression/task.md) Model generator function identities and their distinct prototype objects.

[P198](agent-tasks/P198-generator-identities/task.md) Check constructor lookups through all three unmodified forwarding modules.

[P199](agent-tasks/P199-shared-exports/task.md) Compare cyclic evaluation and failure propagation with pinned Node before widening linking.

[P200](agent-tasks/P200-constructor-packages/task.md) Model array splice and ordered regular expression assertions before revisiting get-intrinsic.

[P201](agent-tasks/P201-array-splice/task.md) Check the paths that consume the splice function in unchanged dependencies.

[P202](agent-tasks/P202-assertion-captures/task.md) Check the package-level property path consumer using the unmodified dependency tree.

[P203](agent-tasks/P203-intrinsic-lookup/task.md) Model ordinary intrinsic method descriptors under explicit mutation guards.

[P204](agent-tasks/P204-intrinsic-methods/task.md) Check constructor ownership and accessors used by side-channel-map.

[P205](agent-tasks/P205-map-entries/task.md) Check these methods when retrieved through intrinsic reflection and invoked through bound helpers.

[P206](agent-tasks/P206-collection-reflection/task.md) Check package-level Map membership and removal across a symbolic input.

[P207](agent-tasks/P207-channel-effect/task.md) Check how the generic channel selects weak and strong stores for different key types.

[P208](agent-tasks/P208-weak-map/task.md) Compare removal of object and string keys through the real package wrappers.

[P209](agent-tasks/P209-weak-channel/task.md) Implement Number.prototype.toString radix conversion and verify the 256-entry table.

[P210](agent-tasks/P210-number-radix/task.md) Exercise the table in unchanged qs utilities.

[P211](agent-tasks/P211-cold-heap/task.md) Retain cold imports alongside integration checks for interpreted packages.

[P212](agent-tasks/P212-qs-overflow/task.md) Model the missing date serializer and recover finite choices inside join.

[P213](agent-tasks/P213-date-iso/task.md) Exercise the default date serializer through unchanged qs.stringify.

[P214](agent-tasks/P214-bitwise/task.md) Check the three multibyte encoder branches in the pinned query package.

[P215](agent-tasks/P215-qs-stringify/task.md) Extend the merged input and path component checks.

[P216](agent-tasks/P216-join-choices/task.md) Follow differing array lengths through the real multibyte encoder.

[P217](agent-tasks/P217-path-components/task.md) Follow the unchanged Express View import.

[P218](agent-tasks/P218-qs-unicode/task.md) Bound the variable-length case without losing holes or conversions.

[P219](agent-tasks/P219-number-match/task.md) Check cold execution as well as import success.

[P220](agent-tasks/P220-buffer-parent/task.md) Check alias identity across multiple physical package copies.

[P221](agent-tasks/P221-cold-match/task.md) Exercise additional package expressions against the shared matcher.

[P222](agent-tasks/P222-pattern-characters/task.md) Use the complete query parser from the Express middleware.

[P223](agent-tasks/P223-buffer-aliases/task.md) Continue through etag, checking builtin identity and unsupported operations independently.

[P224](agent-tasks/P224-crypto-import/task.md) Check constructor identity for file statistics reached by etag.

[P225](agent-tasks/P225-stats-identity/task.md) Check downstream import identity and guarded input alternatives.

[P226](agent-tasks/P226-join-layouts/task.md) Exercise middleware query parsing and its downstream caller effects.

[P227](agent-tasks/P227-query-effects/task.md) Follow a nested key through the same parser and measure retained graph cost.

[P228](agent-tasks/P228-array-pop/task.md) Check nested URL keys through the middleware, including percent-encoded delimiters.

[P229](agent-tasks/P229-stream-parent/task.md) Check the middleware with encoded nested keys and the network classifier imported by request.js.

[P230](agent-tasks/P230-nested-queries/task.md) Check repeated values entering array enumeration.

[P231](agent-tasks/P231-array-keys/task.md) Use repeated values to check branch-local effects.

[P232](agent-tasks/P232-heap-metadata/task.md) Track graph cost on other packages and keep alias checks in performance work.

[P233](agent-tasks/P233-client-invocation/task.md) Relate the original parsed query to the invocation through the public graph.

[P234](agent-tasks/P234-net-addresses/task.md) Verify the full Express startup prefix and conditional caller history.

[P235](agent-tasks/P235-query-client/task.md) Continue through the public request prototype while retaining unsupported members.

[P236](agent-tasks/P236-instance-enumeration/task.md) Preserve guarded writes and reads on host request prototypes.

[P237](agent-tasks/P237-incoming-message/task.md) Keep the protected request chain intact when defining ordinary getters.

[P238](agent-tasks/P238-form-data-import/task.md) Model fresh getter definitions and recheck both transport choices.

[P239](agent-tasks/P239-var-instantiation/task.md) Profile parameter setup independently before changing calls.

[P240](agent-tasks/P240-express-protocol/task.md) Evaluate fresh getter descriptors with inherited receivers.

[P241](agent-tasks/P241-ordinary-getters/task.md) Exercise property access through unchanged package code and compare conditional effects.

[P242](agent-tasks/P242-form-data-construction/task.md) Compare a bounded legacy protocol URL domain with pinned Node before moving to multipart handling.

[P243](agent-tasks/P243-express-secure/task.md) Resolve the native response prototype and validate extension lookup before claiming a complete Express import.

[P244](agent-tasks/P244-server-response/task.md) Separate importing the response module from constructing an Express application.

[P245](agent-tasks/P245-http-url/task.md) Follow the parsed destination through unchanged form-data code.

[P246](agent-tasks/P246-express-import/task.md) Verify Object.getOwnPropertyNames ordering and descriptors on EventEmitter.prototype before exercising the factory again.

[P247](agent-tasks/P247-form-data-destinations/task.md) Check absent data keys on a verified Stream prefix with a live Object.prototype.

[P248](agent-tasks/P248-stream-misses/task.md) Preserve the actual symbolic number used to build multipart headers.

[P249](agent-tasks/P249-own-names/task.md) Reconcile actual EventEmitter own names and descriptors with native Node.

[P250](agent-tasks/P250-bounded-floor/task.md) Render a single provable radix digit without enumerating every possible value.

[P251](agent-tasks/P251-symbolic-digit/task.md) Validate the multipart header in a real package before and after CLI transport.

[P252](agent-tasks/P252-form-data-client/task.md) Track additional symbolic inputs through request options and preserve failures before delivery.

[P253](agent-tasks/P253-protected-names/task.md) Verify descriptor flags and native method identities.

[P254](agent-tasks/P254-form-data-selector/task.md) Preserve source relationships for additional request options without assuming validation or success.

[P255](agent-tasks/P255-emitter-descriptors/task.md) Check copying each verified descriptor to an ordinary application function.

[P256](agent-tasks/P256-function-data/task.md) Run the application factory past the original mixin.

[P257](agent-tasks/P257-express-settings/task.md) Support configurable data updates while preserving omitted attributes and original snapshots.

[P258](agent-tasks/P258-configurable-data/task.md) Follow the application settings update into listener setup.

[P259](agent-tasks/P259-express-mount/task.md) Check first registration on a callable receiver with copied data properties.

[P260](agent-tasks/P260-function-listener/task.md) Validate the returned application and its historical registration snapshots.

[P261](agent-tasks/P261-express-application/task.md) Register a real route and compare native behavior before dispatching a modeled request.

[P262](agent-tasks/P262-function-for-in/task.md) Recheck registration through the unchanged query middleware.

[P263](agent-tasks/P263-emitter-diagnostic/task.md) Keep lifecycle error checks alongside the application route checks.

[P264](agent-tasks/P264-express-get/task.md) Implement persistent prototype changes and verify aliases in historical contexts before dispatching a request.

[P265](agent-tasks/P265-ordinary-prototype/task.md) Check certified request and response prototype tails before attempting direct Express dispatch.

[P266](agent-tasks/P266-http-prototype-tail/task.md) Check the request and response links after initialization by real Express middleware.

[P267](agent-tasks/P267-express-handler/task.md) Follow server.listen.apply before delivering the same GET through a modeled HTTP event.

[P268](agent-tasks/P268-http-apply/task.md) Exercise the actual application listen method through the CLI.

[P269](agent-tasks/P269-response-request/task.md) Recheck the initialization middleware with actual delivered messages and live aliases.

[P270](agent-tasks/P270-express-listen/task.md) Preserve live native message links and property ownership during request prototype changes before evaluating incoming GET events.
