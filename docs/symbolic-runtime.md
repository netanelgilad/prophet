# Prophet: symbolic environment to symbolic environment

## The core contract

Prophet is a use-case-agnostic **symbolic execution runtime / VM**. For a chosen
program and runtime semantics, its conceptual contract is:

```text
execute(program, runtime): SymbolicEnvironment -> SymbolicEnvironment
```

"Environment" here means the whole modeled machine/world state, not just
`process.env` or lexical scopes. The program, runtime and launch arguments
parameterize the transformation.

The input describes the environment at the start of execution. The output
describes that environment after executing the program, including conditional
outcomes and observable activity. Both use the same symbolic representation.
A concrete environment is an environment whose relevant values are known; it
does not require a separate concrete interpreter or a second state format.

This is the product direction agreed on **2026-10-02**. It supersedes the earlier
library-first `analyze(request) -> policy report` proposal. The existing
TypeScript VM implements scoped pieces of execution, not this complete public
CLI/state contract. Full JavaScript/Test262 coverage and advanced symbolic
reasoning remain engine goals. Security scanning, debugging, correctness and
performance analysis are consumers of execution results, not the VM's identity.

## CLI is the primary public surface

The durable interface is a command-line runtime that agents can launch, pipe and
redirect. A caller conceptually replaces `node` with Prophet and chooses the
runtime being modeled, preserving the target program's arguments.

The [CLI slice](cli.md) now supports both commands below for a bounded
CommonJS domain with automatic acquisition of reached source dependencies,
console output, bounded HTTP startup with symbolic bind outcomes, and
[pending IPv4 connection submission](node-net.md) with unresolved admission. The first
command accepts the [bounded JSON authoring schema](cli.md#declaring-a-starting-environment),
not an arbitrary machine snapshot:

```sh
prophet --runtime node@24.21.0 --environment initial.json -- app.js arg1 > final.json
prophet --runtime node@24.21.0 -- app.js arg1 > final.json
```

The first form supplies named Boolean/string inputs, two filesystem facts and
a parsed HTTP request template. The second captures supported local facts while
retaining unknown resource, bind and future-request inputs; it is not wholly
concrete. Both use the same VM value/state model.
The selected runtime/version defines program semantics; it is distinct from the
implementation language or the runtime that happens to run Prophet itself.
Naming a version is not evidence of complete support. Current compatibility
specs and the CLI's only accepted profile use Node v24.21.0; arbitrary Node
versions are not yet implemented profiles.

Write the machine-readable symbolic graph directly to stdout. The current shape
is `{ roots, nodes }`; there is no separate report envelope or hand-written
model-domain/limitation narrative in the payload. Actual environment constraints
belong in modeled state; development limitations belong in docs/backlog. Runtime
diagnostics use stderr. A portable graph versioning contract remains future work.
The analyzed
program's own stdout/stderr belongs inside the modeled environment/observations,
so it cannot corrupt the result stream. Prophet diagnostics and progress use its
own stderr. Distinguish the CLI process's failure/status from modeled program
exit codes, throws and conditional completion. A policy rejection is a consumer
decision, not a VM exit classification.

A JavaScript library export can be a convenient optional embedding interface.
It is not the product priority, a prerequisite for the CLI, or a promise that
Prophet will remain implemented in JavaScript/TypeScript. The serialized contract
must remain useful across implementation languages. Keep internal object layouts
and language-specific APIs out of that public compatibility boundary.

## Initial environment

The input is **the symbolic starting environment**, not a security-scanning
request with policy fields attached. It can include concrete or unknown values,
constraints and correlated choices for:

- Process arguments, environment variables, cwd and other runtime state.
- Program/module artifacts and their resolution environment.
- Memory, object/reference identity, filesystem contents and host resources.
- Available events, external input, runtime/OS facts and scheduling state.

Named values/references let multiple locations refer to the same unknown. A
missing environment variable and an unknown present string are different states.
Known, partially known and wholly unknown values remain the same kind of VM
values. Never choose convenient independent results for operations that consult
the same resource state.

The current supported authoring format is bounded strict JSON, with named
Boolean/string values, references and typed finite selections. Named values are
shared across declared process reads, filesystem facts and incoming fields; inline request-template
unknowns are fresh per selected arrival. The complete named Map, normalized
request domain and exact-file identity remain in the global `node.environment`
host slot, including unused values and a horizon-zero template. Without an
environment file, that slot is absent. Its state schema and capture limits are
[documented with the CLI](cli.md#declaring-a-starting-environment).

[Declared process variables](node-process.md#declared-processenv-reads) are part of the initial global process object. [CLI launch arguments](node-process.md#script-launch-state) supply argv without a separate override. Full process snapshots and cwd overrides, arbitrary filesystem trees and heap
snapshots remain future authoring work; there is no JavaScript/shell builder.
Any future builder must prepare initial state without becoming an implicit
native-execution fallback for the target. Explicit authoring does not supply
full snapshot import, portable resumption, unrestricted scheduling or consumer
permission policy.

When no environment is supplied, constructing a concrete environment is a
possible default. Its capture scope and provenance must be visible: captured
files/variables/runtime facts are concrete facts about that starting snapshot,
not about every machine or future interaction. Inputs that cannot be captured,
future network responses and concurrent changes must be represented explicitly
or left as unsupported boundaries, never guessed to be empty or successful.
Snapshot acquisition is distinct from executing the target. Even a fully
concrete run updates modeled state; it does not authorize real network sends,
filesystem writes or native subprocess execution during exploration.

Budgets are execution controls, not facts that shrink the input domain. A time
or step limit does not turn an unfinished execution into a final concrete state.

## Resulting environment and execution history

The result is the symbolic environment resulting from execution, not one chosen
path, a list of sampled runs, or a use-case-specific verdict. It must preserve:

- Final/retained memory and resource state, including aliases and closures where
  observable, with the conditions selecting alternative values/states.
- Normal completion, return/exit, thrown exceptions and pending continuations.
- Ordered observable interactions: file accesses/mutations, stdout/stderr,
  attempted network operations, process launches and other modeled effects.
- Value expressions, dependencies, path conditions and source/artifact origins
  needed to relate observations to starting state.
- Unresolved work, unsupported operations, exploration limits, assumptions and
  the execution scope actually represented.

History is part of the environment representation. A request or failed file read
may leave no lasting heap/filesystem change but still occurred. Its arguments,
ordering and condition must survive. API invocation, attempted external operation
and successful delivery are distinct facts. Unknown effects cannot disappear
because the VM performs no real external I/O.

For example, if a symbolic Boolean selects whether to make a request, the result
retains the conditional request and its symbolic destination. It does not label
that destination approved or malicious. If execution then reaches an unsupported
operation, earlier state/effects remain available along with that unfinished
boundary; downstream tools cannot infer that later activity is absent.

The same-representation goal requires stable graph references, not a raw dump of
current JavaScript objects. Preserve cycles, shared objects, functions' lexical
environments, host resource identities and expression/fact sharing. Include the
program/artifact identities, runtime/model versions and capture assumptions needed
to interpret a result. Versioning and round-trip tests must make any difference
between an initial state, a terminal state and a suspended state explicit.
Complete serialization/resumption is future work; today's private WeakMaps and
internal execution contexts are not already a portable snapshot format.
The initial CLI transport preserves graph references, maps, special primitives,
conditional histories and available function definitions, but labels its output
as an inspection projection in its documentation. Server/emitter `hostSlots`
metadata now links ordinary graph references to persistent lifecycle/listener
state, including pending bind attempts. The global `node.nextTick` link retains
pending/active jobs in the shared persistent queue. These links are not guest properties
or initialization proofs; the selected heap and private receiver registries still
matter. Native closures and remaining private resource associations are opaque,
so the links do not establish resumability. Classified unsupported operations and
exhausted budgets now retain [execution boundary leaves](execution-boundaries.md)
alongside completed siblings. Exact leaf contexts retain source frames and
remaining statement sequences, not resumable native continuations. A completion
tree with `state: "partial"` pairs with its common base checkpoint; consumers must
inspect leaf states rather than treat that aggregate as final. Untagged legacy
failures still retain one checkpoint and omit the completion root. Both kinds of
analysis stop report diagnostics on stderr with exit status 2. Captured source identities, resolver observations and launch parameters now
appear in the separate program root; complete run provenance remains future work. See [the current schema](cli.md).

After normal entry completion the CLI drains its supported startup jobs, invoking
listening/error callbacks with current state. A throwing branch retains later
jobs without executing them; an analysis stop can retain active work. A drained
queue does not imply the whole process finished or that future request handlers
were explored. The [queue boundary](jobs.md) remains distinct from a general
scheduler or process recovery. Optional [bounded event exploration](external-events.md)
follows this checkpoint with `--max-events 1` or `2`; zero remains the default.
The current provider set includes parsed HTTP requests, pending shutdown callbacks
and admitted TCP completion
prefixes under one shared horizon. Unsupported callback/read transitions retain
an active delivery; retained timers have no expiration provider. Supported jobs
drain between normal arrivals and after the final one.
A symbolic event path is a permitted timeline plus its conditions, and can stand
for many concrete executions. Preserve shared prefixes and conditional states;
the first startup-queue component does not enumerate all possible timelines or
establish coverage beyond its modeled events and budgets.

General programs may not terminate, and some executions exceed supported
semantics or budgets. The conceptual environment transformation therefore needs
an explicit partial/suspended result in those cases. Such a result is not a
claim that execution completed or that every possible continuation was covered.

## Captured program identity

The [program root](program-identities.md) retains launch parameters and captured
source hashes/byte lengths with resolver observations. It is an immutable final
acquisition union, separate from initial/current machine states and conditional
execution history. Consumers verify bytes against these identities; the graph
does not attest npm package integrity or supply a full source archive. Publication
has explicit metadata limits and fails without truncated output when exceeded.

## Interpreted execution origins

The [activation contract](interpreted-activations.md) records actual dynamic
interpreted entries and freezes the current file/activation on each modeled
host invocation. Returns and guest throws restore the caller; analysis stops
retain active leaf checkpoints. Function creation and callback registration
are not invocation. Generated/eval source can remain unknown, and proof trial
executions do not become application activations. The graph preserves target
and parent aliases. [FIFO scheduling records](interpreted-activations.md#fifo-scheduling-origins)
link a delivered job to its enqueue origin. Package identity, source coordinates,
general asynchronous lineage and native stack reconstruction remain separate work.

## Conditional history and callback knowledge

The **Node public built-in API boundary** remains the current runtime target.
Its models may describe HTTP operations/resources; the shared VM preserves their
symbolic arguments, identities, state and conditional effects. Interpreting Node's
own JavaScript internals is not a prerequisite for this boundary. A flat top-level
HTTP-request list is not the execution representation: consumers may derive such
views from the graph while preserving conditions and ordering.

The current [effect trace](../src/effects/model.ts) already represents an empty
history, an event referring to its predecessor, or a choice between histories.
This is a foundation for portable output, not a full event-loop graph or a
resumable snapshot yet. Retain state/reference graphs, conditional history and
pending work together. Console `inspectOutput().chunks` is a test inspection
view of separate writes, not a symbolic-string field or a committed public schema.
Backlog IDs are development bookkeeping, not semantic fields in the runtime API.
Actual environment constraints and branch facts remain part of symbolic state;
unimplemented behavior needs an explicit execution boundary, not an invented
successful outcome decorated with a gap ID.

A function value retains its code and lexical environment identity. Its existence
does not establish that it was called or that all of its behavior has been derived.
A future callback summary can describe the conditional transformation:

```text
(arguments, receiver, captured state, host state)
    -> (completion, effects, resulting state)
```

The runtime can derive this knowledge by symbolically evaluating possible calls.
Users should not have to invent a concrete HTTP request by hand: the Node model
can eventually introduce valid symbolic request events and schedule the registered
callbacks automatically. It still needs a model of event eligibility, arguments,
receiver, resource identities and ordering. A function on an unreachable branch,
or a removed listener, must not acquire reachable effects merely because its body
contains them. A generic function summary can describe hypothetical behavior
without claiming it happened during startup.

Invocation-time state matters. A handler may set a captured `armed` flag on an
`/arm` request and throw on `/fire` only when that flag is true. The same function
cannot throw this way on its first request from `armed = false`, but can after a
prior `/arm`. Summaries must retain that dependency, and exploration must connect
each invocation to the state produced by earlier events. Registration-time values
are not a frozen substitute for current captured bindings.

One CLI invocation should eventually discover and analyze such reachable event
behavior automatically. This does not promise exhaustive enumeration of arbitrary
programs or indefinitely many events. Reusable summaries/invariants may cover
unbounded cases; explored domains, unsupported transitions and unfinished work
must remain visible. HTTP delivery can now be embedding-driven or automatically
supplied through `--max-events 1` or `2`. The two-event `/arm` then `/fire` case
retains invocation-time state, shorter histories, and stopped siblings. Each
normal arrival drains supported Node jobs before the next. Histories beyond two
and general event sequences remain unsupported. The existing
recursive summaries cover a restricted pure subset, not eventful callbacks.

## Consumer tools own interpretation

The VM does not assign values a security `sensitivity`, decide whether behavior
is malicious, select a policy, or produce approval/violation verdicts. Its domain
is execution semantics: values, relationships, state transitions and effects.

Higher-level tools consume the same result for different purposes:

| Consumer | Interpretation outside Prophet's runtime semantics |
| --- | --- |
| Security scanner / npm admission wrapper | Map input identities to external classifications, examine possible effects/data relationships, evaluate allowed destinations or protected resources, and request approvals or block execution. |
| Bug finder / debugger | Examine exceptions, unfinished responses and conditions producing unwanted states; present or derive a feasible witness. |
| Performance analyzer | Examine operation counts, symbolic work or costs under an explicit cost model. Prophet's own wall-clock analysis time is not the modeled application's runtime. |
| Other agent tooling | Compare resulting states, inspect outputs, ask new questions or prepare another starting environment. |

Generic provenance/dependency tracking may support many consumers. Security
labels, redaction/classification rules, noninterference questions, budgets-as-
business-policy and admission verdicts remain external interpretations. Current
symbolic expressions are not a complete information-flow or performance model;
consumers must account for those limits instead of inventing missing evidence.
See the [security use-case roadmap](agent-security-analysis.md) for that consumer.

## Beyond Node

The same abstraction can later model **Bash and GNU tools**, including a shell
launching Node and preserving shared files, pipes, process state and observations.
Each runtime/tool needs its own execution semantics and compatibility evidence.
This is a longer-term extension, not current support and not a reason to execute
unknown shell/native commands on the host. Node is the first runtime target;
the public CLI/state format should not assume the implementation language is JS.

## Next increment and acceptance

The bounded startup slice now [runs the unchanged pico HTTP startup script
through the CLI without an environment file](roadmap.md#next-milestone-pico-startup-through-the-cli-with-no-environment-file).
It constructs its supported starting state and returns conditional server state:
successful binding reaches startup output and waiting for future requests;
failure retains an unhandled Error without that output.
This is an execution snapshot, not evidence that a long-running server terminated
or that every future request was explored. Keep unknown bind/host outcomes
explicit; a partial bind boundary alone is not successful-startup evidence.

The CLI uses the shared loader/VM and a generic persistent queue. Its filesystem
module uses read-only observations with open unobserved entries and symbolic
descriptor availability. Shared process cwd, POSIX path and legacy URL models compose with one warning/HTTP
queue; HTTPS/querystring exports remain opaque. Parsed-event exploration through
two arrivals is available; wire-valid domains and longer sequences remain work. Preserve existing symbolic input
correlations, completion/effect paths and native reference comparisons when
connecting them. Caller-supplied environment files and full resumption remain
subsequent increments.

Then cover explicit symbolic and concrete inputs using the same representation,
captured/default-state boundaries, program stdout inside the result, deterministic
state identities, conditional completion, and partial/unsupported output. Test
round trips for the supported state subset and reject serialization gaps rather
than silently omitting state. Do not introduce sensitivity/policy/verdict fields
to satisfy a particular consumer. An optional library export can follow without
changing the CLI contract.

Then extend generic execution and observable-effect support as actual consumer
examples require. Keep debugging/performance uses visible alongside security;
the Shai-Hulud objective remains a downstream benchmark. Deeper filesystem or
transport work follows demonstrated semantic blockers, with every remaining
gap retained in the [implementation backlog](implementation-gaps.md).


The filesystem acquisition adapter now represents unobserved directory children
and file contents explicitly, and records reached facts in persistent VM state.
Its first observations are stable across branches, but their acquisition is
on demand and non-atomic. See [the precise capture boundary](node-filesystem.md#read-only-environment-acquisition).
The adapter's native observation cache is not a resumable environment, and its
native closure cache is not serialized. CLI registration and graph state are
covered by specs; full request/file coverage and resumption remain work.

Directory enumeration retains its own knowledge: a complete name list does not
imply that every child type/content has been acquired. Open directories without
complete names stop explicitly; conditional listings, prior observations and
later child acquisition use persistent branch state. See the
[filesystem enumeration boundary](node-filesystem-enumeration.md).

The [shared array layer](array-push.md) uses one empty array intrinsic with the
ordinary Object prototype parent. Bounded push updates the current persistent
heap, preserving holes, aliases, value identity and branch conditions. Unknown
current layouts and unsupported descriptors/receivers stop explicitly; no
unknown suffix is silently replaced. Array.prototype mutation remains guarded
until host models also preserve observable intrinsic dependencies.

### Observable host property operations

The host trace can represent property operations on a registered object.
For the current environment reads the target and receiver reference that
object, and the single argument identifies the key. Operation names are
host-defined. Calls, paired returns and unfinished attempts have the same
ordering, snapshots and origins as other host operations. No guest callable
is synthesized. Ordinary objects do not acquire observation behavior from
the spelling of a key. See [the process model](node-process.md#declared-processenv-reads).

## Synchronous CommonJS call positions

An internal live host operation can inspect up to 32 synchronous source sites. The prefix ends at a module wrapper, a missing edge or the requested limit. Wrapper adjustment accounts for line offsets and UTF-16 columns. Indirect calls, escaped or parenthesized forms and eval can leave a shorter prefix. No fields are added to the public graph.

## Persistent prototype links for interpreted functions

An interpreted function can have a current internal prototype link in its heap entry. The entry belongs to the execution context, including the heap captured at an effect. A join selects between the effective links on both paths. The initial link remains the fallback when a path has no override. Constructor prototype properties stay ordinary guest properties.

## Sparse array writes at extreme indices

For large array writes the heap can retain a property table with an explicit length and no materialized elements vector. Truncation permits vector recovery at 65536 slots or fewer when the retained layout is definite. Holes, stored undefined and non-index keys remain distinct. Operations requiring a vector may still stop on larger or unresolved layouts.

## Joint Boolean proofs across conditional prototype links

A bounded truth table can collapse a pure Boolean identity when all rows agree. It uses up to four independent inputs, 64 evaluations and depth 12, sharing already evaluated nodes by identity. Mixed rows, extra inputs or non-Boolean operations yield no extra inference. The underlying observation can remain unknown even when an assertion relating it to its inputs is proved.

## Lazy named getters on interpreted functions

Getter-only named properties on ordinary interpreted constructor functions retain the getter function in a heap slot. Read-only attributes suppress assignment in sloppy code and cause a TypeError in strict code. The original receiver travels with prototype lookup. The internal slot is distinct from a guest property containing a function. The model defers setters, indexed names, conversion hooks and other exotic paths.

## Unsupported CommonJS builtins

A recognized builtin without a registered model stops its path as unsupported. Independent branches remain available for inspection.

## Exponentiation in bytes

Math.pow supports classified operands with ordered coercion and bounded branching. Math.E and Math.PI reads support numeric initialization. This advances bytes without replacing its code.

## Opaque module identity and unknown globals

The CommonJS async_hooks object has stable identity. Its operations remain unsupported. Unresolved global probes in the CLI preserve a typed boundary and sibling results.

## Recognition of setImmediate

The CLI recognizes setImmediate as callable. A call records an attempted operation and ends that path as unsupported. No scheduling success or callback execution follows from the trace.

## Number conversion and statuses

Calling Number on supported primitive inputs performs numeric conversion. This covers the conversion during statuses initialization. General object conversion and wrapper construction remain separate work.

## Prototype linking through util.inherits

The util.inherits model links interpreted constructor prototypes and supports Error as parent. Existing instances follow the updated link. An attempted cycle and invalid nullish inputs have separate error paths. Replaced prototypes and unclassified native parents remain outside the supported domain.

## Own descriptor inspection

Object.getOwnPropertyDescriptor takes a fresh snapshot for supported data and function getter slots. Reflection does not invoke a getter or consult inherited values. The key may itself run guest code. Recursive coercion has a depth limit of 16.

## UTF-16 character selection

String.prototype.charAt performs ordered conversion and bounded UTF-16 selection. A known position outside the string yields the empty string. Unresolved segments can prevent an exact answer.

## Function reflection and compatible name changes

Source function name and length descriptors expose configurable, non-enumerable and non-writable data. Compatible name changes preserve these flags and function identity in the heap. A guarded flag change keeps each supported alternative after conversion. Direct assignments, arbitrary descriptor changes and general deletion remain separate.

## Map and Set prototype inspection

Map and Set have stable constructor, prototype, forEach and size getter identities. A fresh descriptor can expose the getter. Invalid receivers can throw TypeError. Valid construction, storage and iteration remain unsupported.

## Filesystem stream constructor identity

The filesystem module exposes a stable ReadStream function reference. The reference does not create a stream. Calling or constructing it and testing unclassified receiver brands remain unresolved. Both embeddings and the CLI use the same filesystem boundary.

## Weak collection and WeakRef probes

WeakMap, WeakSet and WeakRef expose callable and prototype identities for has or deref. Their incompatible receivers have explicit errors for supported types. Reachability, storage and garbage collection remain unmodeled.

## Stream and compression imports

The CLI shares stream with node:stream and preserves its Stream self-reference. The zlib module is a known noncallable object. Unchanged destroy can import both. This models neither the use of compressed data nor a stream lifecycle.

## Boolean prototype value extraction

Boolean.prototype.valueOf preserves the underlying primitive, including unresolved decisions on supported sloppy wrappers. The intrinsic prototype has value false. Invalid modeled receivers throw TypeError. Unknown host brands stop their own branch.

## Bounded String match dispatch

String.prototype.match uses the ordered VM matcher. The supported global subset uses g, i and y with bounded UTF-16 advancement. A guarded cursor mutation stops before the write after observable input conversion. Captures, failure and cursor reset remain distinct outcomes.

## Node buffer string exports

The CLI models the default Node 24.21.0 buffer export identities and enumerable string names in native order. Object.keys and for-in may use these snapshots. Spread cannot use them because Buffer has an enumerable symbol. Writes to the snapshot and unsupported allocation or encoding calls stop their paths.

## BigInt intrinsic checks

The BigInt callable and prototype are available for inspection. Modeled invalid operations throw guest errors where established. Calls requiring an actual BigInt result and arithmetic remain unsupported.

## Shared Buffer prototype and inherited instance checks

Modeled file reads share the exposed Buffer.prototype and its UTF-8 toString method. The ordinary inherited hasInstance hook checks the actual prototype chain. Partial decoder operations keep an explicit stop. No byte allocation behavior follows from the constructor reference.

## Typed array factory identity

Uint8Array exposes its inherited from function. Calling the constructor without new throws a TypeError after argument evaluation. Construction and from calls cannot establish storage or buffer allocation yet.
