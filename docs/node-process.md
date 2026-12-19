# Declared Node process environment

`createProcessModel({ cwd, warnings? })` composes a minimal POSIX process
with the existing [warning model](node-url.md). It returns `.process`, `.state`
and `.warnings`. Supply an already configured warning model to reuse its process
identity and optional shared next-tick queue. Without one, the factory creates
the existing explicit-delivery warning model. Runtime assembly should register
that same `.process` as the global process and CommonJS `process`/`node:process`
value. The CLI now performs that assembly from its captured filesystem cwd;
other embeddings still register their own environment explicitly.

The required `cwd` is a concrete canonical absolute POSIX directory string:
root `/` is accepted; relative paths, empty/dot/dot-dot components, trailing
separators, NUL and non-round-tripping UTF-8 strings reject. The factory neither
consults the implementation process's cwd nor checks or changes the host
filesystem. It represents a declared, stable, successfully retrievable cwd.
An embedding composing filesystem state must supply the same directory and
validate its own filesystem assumptions. Missing/unlinked/inaccessible cwd,
getcwd errors, chdir, native cached-cwd invalidation, concurrent changes, byte
names outside this UTF-8 domain and Win32 cwd remain unsupported under PROCESS-001.

`.state.cwd` holds the VM string. The process object's immutable
`hostSlots["node.process.environment"]` references this state and preserves its
existing warning/next-tick slots. `process.cwd()` reads the current persistent
state through the shared host-call model and records ordered call/return effects.
Its behavior never runs real getcwd/chdir. State inspection therefore sees the
same identities as execution and earlier contexts retain their own heap versions.
Embedding-level state construction is distinct from a modeled `process.chdir`;
there is no public cwd setter or resumable environment format in this slice.

The process's `cwd` member is mutable. Replacing it affects subsequent ordinary
calls; a captured original continues reading its process environment state.
Finite symbolic invocation choices retain their conditions and effects. Pinned
Node v24.21.0 reports the original method's name as `wrappedCwd`, length zero,
and ignores receiver and extra arguments after normal argument evaluation.
These values/calls are supported. Pinned Node also permits constructing this
function; the current model explicitly rejects construction rather than claiming
it is nonconstructible. Prototype/descriptor inspection, caller/arguments,
metadata writes and broader function APIs remain guarded.

Composition happens once, before interpreted execution. Reconfiguring an already
composed warning process rejects instead of mutating earlier declared process
state. This assembly API must not retrofit a process into previously executed
snapshots. The default process exposes modeled cwd and warning members. Without an explicit declaration, env is unavailable.
In embeddings without launch state, argv and execPath are unavailable.
Chdir, signals, exit/lifecycle behavior and the rest of Node's
process/EventEmitter API are neither invented nor read from the host.

[Process specs](../test/node-process-environment.spec.ts) compare metadata,
receiver/argument behavior, mutable methods and construction boundaries with
independent pinned Node v24.21.0 children. They also cover global/import aliases,
shared warning jobs, concrete and symbolic calls, effects, persistent snapshots,
graph references and rejected input/API domains. This is Node host compatibility
evidence, not a new Test262 selection or complete upstream process coverage.

Complete upstream process tests remain inactive:

- [`test-cwd-enoent.js`](https://github.com/nodejs/node/blob/955266bfdd854cd280dffd47548673914484e4c0/test/parallel/test-cwd-enoent.js)
  removes the current directory and launches a child, checking its exit behavior.
  It needs filesystem mutation, chdir, subprocess streams/events, worker detection
  and the common/assert harness. A declared cwd does not cover those transitions.
- [`test-process-chdir.js`](https://github.com/nodejs/node/blob/955266bfdd854cd280dffd47548673914484e4c0/test/parallel/test-process-chdir.js)
  changes directories, creates Unicode-named directories and checks argument
  errors. It needs filesystem mutation, chdir, ICU/string normalization, worker
  detection, process version fields and common/assert support.

These complete cases are not reduced to the local fixtures or counted passing.

The shared warning process now opts into typed partial-object boundaries, so
reached absent APIs such as chdir preserve supported branch siblings. The
cwd function itself retains its existing unmarked constructor/metadata guards;
this does not implement those APIs or broaden the declared environment.

## Declared process.env reads

The optional version 1 CLI section `process` accepts `env` and `execPath`, individually or together. Supply up to 256 case-sensitive POSIX names using the named value
grammar, also excluding names on Object.prototype. Each entry accepts a string
expression or literal JSON null for a known absent key. Null also works as a nested select arm in an environment entry.
Conditions and named definitions still require ordinary typed expressions.
Internal embeddings using conditional entries must seed the execution
context with the process model's initialHeap. The CLI does this automatically. All syntactic and expanded expression limits apply.
String literals reached through references and both alternatives must round
trip through UTF-8 and contain no NUL. An open string overapproximates POSIX
text and can include impossible values. The internal embedding API trusts its
input maps. The CLI validates the JSON before assembly.

The declared object belongs to the shared process. Named references retain
their VM identity. Known absence is represented separately from the partial
property table. Omission of the whole section retains the default process.
An empty env object allows access to its identity but supplies no names.
By default undeclared reads and enumeration stop the affected path.
Set `process.envComplete` to true alongside an explicit env object to
declare all variables. False keeps the default. Unlisted variables are
then absent as own properties in the complete case. Inherited lookup still
applies. The environment has a distinct prototype and lookup of its
constructor stops. Own descriptor inspection remains unsupported.

[Enumeration controls](../test/cli-env-keys.spec.ts) cover Object.keys,
spread and for-in. The host operation `process.env.keys` takes no arguments.
Its return snapshot contains only present own names in declaration order.
Spread also reads each selected value. A partial enumeration records an
attempt only. Conditional presence permits 16 nested choices and 128
splits per enumeration. Reaching the budget leaves unfinished branches
beside completed ones. The CLI limit remains 256 declared variables.
Deletion through an alias uses process.env.delete with one key argument.
The POSIX model assumes successful removal for supported variable names
in a complete environment. Removing a missing variable returns true.
The return heap reflects removal. The attempt heap retains the old value.
Assignment records process.env.set with the variable name and original
right-hand side. The operation returns that value and stores the converted
string in the persistent heap. Supported primitives are strings, numbers,
Booleans, null and undefined with concrete POSIX text after conversion.
A selected absent entry gets a fresh position when set. Replacing a present
entry keeps its position. Growth beyond 256 tracked names stops. Partial
inputs, unsupported keys, TZ, objects, open text and invalid POSIX values
stop after the attempt. Replacing process.env remains unsupported. The current slice does not
model operating-system mutation, startup interpretation of environment
flags, Windows key folding, or OS updates. Reads use the ordinary property model.
The host records `process.env.get` for concrete member reads and
`process.env.has` for presence checks through `in`. The receiver and target
are the environment object. The first argument is the key. A paired return
carries the actual result including undefined or false for known absence.
In a partial environment an undeclared lookup records its attempt before stopping. Aliases share the
registration. An unresolved key can stop before dispatch. Registration is
internal to live VM identities. Inspection of the graph cannot resume it.

[CLI scenarios](../test/cli-environment.spec.ts) compare unchanged tiny-invariant
with pinned Node. [Additional controls](../test/cli-process-env-review.spec.ts)
cover absent and empty values, isolation, correlated names and partial outcomes.
Complete upstream candidates still need additional support.

- [test-process-env.js](https://github.com/nodejs/node/blob/955266bfdd854cd280dffd47548673914484e4c0/test/parallel/test-process-env.js) exercises process spawning, mutation and own-key behavior.
- [test-process-env-delete.js](https://github.com/nodejs/node/blob/955266bfdd854cd280dffd47548673914484e4c0/test/parallel/test-process-env-delete.js) exercises assignment, conversion of undefined and deletion. Local projections cover these operations. The full upstream harness remains inactive.
- [test-process-env-sideeffects.js](https://github.com/nodejs/node/blob/955266bfdd854cd280dffd47548673914484e4c0/test/parallel/test-process-env-sideeffects.js) requires the inspector and initial mutation.

None of these complete Node tests is counted as passing. Test262 does not cover
this host API.

## Script launch state

A CLI script receives the same process through the global and both process
module spellings. Its initial argv is a mutable ordinary array. Index zero
shares the initial execPath. Index one is the resolved absolute launch name
before symlink dereference. Module source capture still uses the real path.
Following entries are verbatim target arguments, including empty strings
and tokens resembling Prophet options. Earlier snapshots stay unchanged
when the interpreted program writes the array.

The optional process.execPath declaration is a concrete absolute UTF-8 POSIX
file path without NUL, empty, dot or parent components. It shares the literal
input byte budget. Its spelling is a declaration with no existence or
permission guarantee. An omitted executable is an open symbolic string,
including possible non-path values. See [the real flag example](array-indexof.md).
The embedding API trusts launch options. The CLI does not add execArgv,
argv0, native flag handling, Windows behavior, spawning or entry preloads.

Pinned Node script comparisons cover launch spelling, argv aliases and
unchanged package behavior. The following complete tests remain outside scope.

- [test-process-argv-0.js](https://github.com/nodejs/node/blob/955266bfdd854cd280dffd47548673914484e4c0/test/parallel/test-process-argv-0.js) uses child streams and an exit handler.
- [test-process-exec-argv.js](https://github.com/nodejs/node/blob/955266bfdd854cd280dffd47548673914484e4c0/test/parallel/test-process-exec-argv.js) exercises subprocess and worker execution flags.
- [test-preload-print-process-argv.js](https://github.com/nodejs/node/blob/955266bfdd854cd280dffd47548673914484e4c0/test/parallel/test-preload-print-process-argv.js) creates a preload file and spawns a child.

### Declared pipe observations

See [CLI pipes](cli.md#output-pipes). Node v24.21.0 captured pipes provide
the native control. Remaining upstream candidates at 955266bfdd854cd280dffd47548673914484e4c0
include test/parallel/test-stdout-stderr-reading.js (socket reads),
test-stdout-stderr-write.js (writes) and test-os.js (OS APIs including tmpdir).
The opaque os export supplies identity only. These cases remain inactive.

### Declared platform

Optional `process.platform` accepts `"linux"` or `"darwin"` and is visible
through the global and imported process object. Omission leaves it unknown.
Changing this string does not emulate the target kernel or filesystem.
Writes stop. See [CI markers](supports-color-target.md#ci-markers).

## Pipe descriptor queries

The CLI shares tty and node:tty. isatty records a query and returns false
for 1 when stdout is a declared pipe and 2 when stderr is a declared pipe.
Known non-numbers, fractional numbers, negative descriptors and numbers
above 2147483647 return false without coercion, following the pinned
[public implementation](https://github.com/nodejs/node/blob/955266bfdd854cd280dffd47548673914484e4c0/lib/tty.js).
Other valid descriptors remain unresolved. The model never queries the
analyzer's terminal. The [upstream candidate](https://github.com/nodejs/node/blob/955266bfdd854cd280dffd47548673914484e4c0/test/pseudo-tty/test-tty-isatty.js)
requires a pseudo-terminal. Stream constructor and invalid-fd candidates
in the [verified inventory](agent-tasks/P084-debug-factory/review-upstream.json)
remain inactive.

## Proxy decisions in request 2.88.0

The [request proxy comparison](../test/request-proxy.spec.ts) uses a controlled caller of the unmodified helper. The native reference observes environment lookups during invocation. A wildcard exclusion skips proxy reads. Without that exemption an undeclared HTTPS_PROXY can stop the branch. The caller maps null to direct. No request is sent.
