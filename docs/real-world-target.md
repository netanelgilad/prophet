# First real-world analysis target

## Goal and current status

Make Prophet useful to a developer of an existing Node application: identify the
conditions under which a request can cause an unhandled exception or an unwanted
effect, and prove useful behavior for the remaining declared domain. Start with
a small external project, keep its code unchanged, and then grow to larger
applications and dependency graphs. Application names and source patterns must
never become VM inference rules.

**Bounded header, file-serving and exception proofs established; broader application analysis remains incomplete.** The first target is
[`udivankin/pico-static-server` 3.0.3](https://github.com/udivankin/pico-static-server/tree/6b553fb34e3b5b5bccf3c082bb2cae5f93b9e3be).
The complete published fixture is retained with its license and integrity
records. Independent Node specs now exercise its real server and reproduce an
escaping filesystem exception. Prophet loads the unchanged module and returns
its actual arrow factory. Invoking it now evaluates its identifier default
parameter and both options spreads, creates the modeled HTTP server, registers
its real callbacks, and returns that server from `listen(port, callback)`.
Specs cover omitted/undefined options (port 8080) and supplied port 0 under an
explicit successful-binding assumption. Delivering the deferred listening event
now executes the original template and console call, capturing its exact startup
message under the healthy-stdout assumption. Registered OPTIONS, POST and DELETE
requests now complete through generic `writeHead`, `end` and finish delivery.
For an explicitly delivered request event with an unknown method known to be
neither GET nor HEAD, Prophet proves that the
response has an empty body and omits the intended Allow field: the status is 200
for OPTIONS and 405 otherwise. The application's reversed writeHead arguments
produce numeric header names instead. Pinned Node had already exposed this
behavior; this is now a symbolic finding in the declared domain, not a novel
vulnerability claim. Shared [POSIX path](node-path.md), [legacy URL](node-url.md)
and [filesystem](node-filesystem.md) models now classify a GET/HEAD request for
`/docs` over one symbolic tree: a missing directory completes 404, while an
existing empty directory causes the original readFileSync of its missing index
to throw ENOENT out of the registered listener before a response is committed.
Both conditions are proved without deciding which tree was supplied. This
symbolically reproduces the native reference's exception, under the declared
environment. Readable-file success now returns a Buffer, passes the original
`instanceof` check, and parses the filename for MIME selection. It commits status
200 and completes write/end/finish under the declared healthy transport schedule;
reversed writeHead arguments still discard the intended MIME/length fields.
Source placement determines DEP0169 eligibility; HTTPS remains opaque. No native
implementation runs during symbolic exploration.

## Role in the symbolic runtime

The bounded CLI startup milestone now runs the vendored, unchanged
[`examples/pico-http-server.js`](../test/fixtures/pico-static-server-3.0.3/package/examples/pico-http-server.js)
as Prophet's CLI entry script **without specifying an environment file**. It
loads the original package, configures its static directory through `__dirname`,
and requests port 8080. The [CLI subprocess spec](../test/cli.spec.ts) checks its
actual command output: a successful bind reaches a waiting server and executes
the original startup message; a failed bind throws an unhandled Error without
that message. The [startup queue](jobs.md) supplies notification ordering and
uses current listeners/captured state without opening sockets. No request is
invented with the default zero-event bound; the real handler is retained.
Optional `--max-events 1` or `2` now starts generic parsed-event exploration,
with current state and supported jobs between arrivals. The assembled CLI now
completes the original OPTIONS/405 response paths while retaining GET/HEAD as
unfinished leaves at open symbolic URL parsing. Waiting and bind-failure
alternatives remain in the same result; this is not full request coverage.

The CLI acquires the package through the shared CommonJS loader. It composes
actual shared fs, POSIX path, process cwd and legacy URL models, with warning
presentation and HTTP startup using one persistent queue. Filesystem observations
are read-only and non-atomic, descriptor availability is symbolic, and unseen
entries remain open. HTTPS stays opaque. The [CLI environment specs](../test/cli-node-environment.spec.ts)
and [subprocess graph specs](../test/cli.spec.ts) validate the original entry
without an explicit environment file. Explicit starting-environment authoring,
open URL/path reasoning, full source/environment provenance and resumption
remain work. Existing manually supplied request/file proofs remain regressions;
they do not establish default CLI GET/HEAD coverage.

This unchanged server is a regression target for the proposed
[runtime CLI/state contract](symbolic-runtime.md): supply a symbolic starting
environment, execute the program under declared runtime semantics, and retain the
resulting symbolic environment with its conditional state, completions and
observable history. A debugger, correctness checker, performance analyzer or
security tool can interpret the same result. Security policies and sensitivity
labels do not belong to the VM's values. The [security roadmap](agent-security-analysis.md)
retains dependency admission and controlled Shai-Hulud benchmarks as downstream
uses. Prioritize the CLI/state representation; optional JS exports do not bind
the implementation language. Deeper host features follow actual semantic blockers.

## Why this project

The published package is an actual static-file server, with HTTP and HTTPS
entry points, a documented public factory, and runnable upstream examples. Its
[implementation](https://github.com/udivankin/pico-static-server/blob/6b553fb34e3b5b5bccf3c082bb2cae5f93b9e3be/index.js)
is one 150-line file (including comments/blanks), 3,864 bytes. It imports Node's
`http`, `https`, `url`, `fs`, and `path`; its
[manifest](https://github.com/udivankin/pico-static-server/blob/6b553fb34e3b5b5bccf3c082bb2cae5f93b9e3be/package.json)
has no runtime package dependencies. Its
[MIT license](https://github.com/udivankin/pico-static-server/blob/6b553fb34e3b5b5bccf3c082bb2cae5f93b9e3be/LICENSE)
allows a reproducible fixture with attribution. This is a small, older project,
not evidence that Prophet already scales to a modern production service.

Candidates considered on 2026-09-29:

| Candidate | Fit for the first proof |
| --- | --- |
| `pico-static-server` 3.0.3 | Selected: one small server implementation, no runtime package graph, direct HTTP/filesystem behavior, and concrete exception/effect questions. |
| [`watson/http-echo-server`](https://github.com/watson/http-echo-server/tree/a5d14b567e3d99314c5257add85dce117cdb00a5) | Also small, but its [implementation](https://github.com/watson/http-echo-server/blob/a5d14b567e3d99314c5257add85dce117cdb00a5/index.js) uses raw TCP, timers, event interception, and `get-port`/Promises. It would shift the immediate work away from our HTTP boundary. |
| [`Ealenn/Echo-Server` 0.9.2](https://github.com/Ealenn/Echo-Server/tree/2b735482f942cbd889f1d49f3ff892364d0519ac) | Real deployment/debugging tooling, but its [runtime dependency graph](https://github.com/Ealenn/Echo-Server/blob/2b735482f942cbd889f1d49f3ff892364d0519ac/package.json) includes Express, parsers, configuration, and logging. A later candidate after ordinary interpretation of those dependencies is feasible. |

## Immutable source and execution boundary

Pin these together when adding the fixture:

- Repository commit: `6b553fb34e3b5b5bccf3c082bb2cae5f93b9e3be`.
- Published package: `pico-static-server@3.0.3`;
  [registry metadata](https://registry.npmjs.org/pico-static-server/3.0.3) identifies
  that commit as `gitHead`.
- [Complete package tarball](https://registry.npmjs.org/pico-static-server/-/pico-static-server-3.0.3.tgz):
  `sha512-wn397s0nIVy5dGwfJuiWJklF+WCLtCZr6XVs+dG1QbL2Yg/+nVEampmxRbT6Dt+0hulsj5mYdUa8u6d6VZUyTg==`.
- `index.js` SHA-256:
  `5f7d9176fbc286a8d2582840c273b0c0db1cd0281d86c67dca1233f613f3c597`.
  The tarball and pinned Git source were compared during target selection and
  match. Recheck integrity when vendoring; retain the entire archive's files,
  license, and a per-file manifest, as with `tiny-invariant`.
- Concrete behavioral reference: our pinned Node **v24.21.0** and corresponding
  upstream Node revision documented in [HTTP coverage](node-http.md). Record the
  OS/path semantics too; the first filesystem domain is POSIX. This establishes
  behavior on that runtime, not every historical runtime this package used.

The spec supplies a small driver that imports the unmodified published factory
and calls its public API with declared options. Prophet evaluates the whole
package module, the factory, its actual listener registration, and `listen`.
Requests enter through the registered server callback. A direct call to an
extracted handler or a rewritten copy is not this milestone. The upstream HTTP
example is an additional reference fixture; a spec driver may choose an
ephemeral port through the public factory options without changing package code.

Only Node APIs are modeled. All application and future package dependency code
is interpreted by the shared VM. The package imports `https` even in HTTP mode:
preserve that import and module identity, and report unsupported member use;
do not delete it to get the HTTP proof through. Import availability must not
claim HTTPS behavior has been modeled. No application-specific static-server,
Express, routing, or filesystem-success shortcut is allowed.

## First questions with practical value

| Question | Useful result |
| --- | --- |
| Can an ordinary request cause an exception to escape its request listener when the requested directory exists but its default file does not? | Now proved for GET/HEAD `/docs` over the missing/empty-directory choice: the empty directory causes ENOENT at the original index read. Both conditions, ordered effects and unfinished response state have matching native witnesses. |
| Does the response actually contain the Allow field the application supplies? | Now proved absent for the declared delivered-request-event domain with method neither GET nor HEAD because writeHead receives reversed arguments; retain conditional status, actual numeric header fields and the successful-transport assumptions. |
| Which request methods reach filesystem operations? | A proof relating the method to attempted filesystem reads, rather than a handful of successful requests. |
| For a readable existing file or an absent path, what response is committed? | Absent paths now complete 404 with an empty body. Readable-file reads return Buffer values, pass the actual instanceof check and parse the extension for MIME selection. Status 200 is committed, but reversed writeHead arguments discard the intended MIME/length fields. The original write/end/finish path now serves GET bytes and suppresses the HEAD body under the declared healthy transport schedule. |
| Can a filesystem failure leave a response unfinished, or can the application's apparent error-response branch actually handle it? | The bounded missing-index proof leaves headersSent and writableEnded false: the throw prevents the subsequent `data instanceof Error` branch from running. Effective access and descriptor availability now also classify EACCES/EMFILE before response commitment; later read/close/allocation failures remain open. |

The first question came from inspecting the original source: it checks the
requested path, may append a default filename, calls `readFileSync`, and examines
the returned value afterward. The independent Node reference first reproduced
the failure described below; the shared filesystem model now establishes its
bounded symbolic condition and the matching native witnesses. This remains a
reproduction of known behavior, not a claim of a novel vulnerability.

Later questions include whether a requested path can read outside the configured
root, including symbolic links and filesystem changes between operations. These
need richer string/path/filesystem reasoning and a carefully stated containment
policy. Merely proving normalized string paths stay under a prefix cannot prove
filesystem containment. Invalid persisted state remains a goal for the later
write-based discount application; this first server primarily reads files.

## Current executable evidence

The [reference specs](../test/pico-static-server-reference.spec.ts) load the
original package, invoke its public factory, and send real HTTP requests in
isolated Node v24.21.0 children. They record filesystem calls and response state;
an `uncaughtExceptionMonitor` observes failures without recovering them.

- GET and HEAD for a directory missing its default file throw ENOENT from
  original `index.js:126`, terminate the child with exit code 1, and never commit
  headers or end a response. The later `data instanceof Error` branch is not
  reached because `readFileSync` throws.
- Existing files and a present directory index respond successfully; HEAD
  performs the read but sends no wire body. An absent requested path returns
  404. OPTIONS, POST and DELETE do not reach request filesystem operations.
- The reversed arguments in `writeHead(code, headers, http.STATUS_CODES[code])`
  omit the intended Content-Type, Content-Length, and Allow headers on the pinned
  Node release. Characters of the status text become numeric header names. The
  reference records this behavior without repairing the package source.
- Legacy `url.parse` emits Node's DEP0169 warning for this checkout fixture,
  whose path is outside node_modules. The installed-package path is a different
  warning environment: pinned Node suppresses this application deprecation there.

The [Prophet analysis specs](../test/pico-static-server-analysis.spec.ts) load the
same package entry source and metadata without rewriting arrow syntax. Loading
creates the actual exported function without server or filesystem effects.
Factory invocation initializes the original `customOptions = {}` parameter and
merges options through shared object spread. HTTP cases then create the modeled
server, register the actual request callback, and return the server from
`listen(options.port, listenCallback)` at original `index.js:141`. The specs
assert that this returned identity is the same one recorded by the ordered
create/listen effects. No embedding-only server substitute is needed. Omitted
and undefined options use port 8080; the supplied configuration uses port 0.

The declared primary-process environment assumes successful wildcard binding,
so the hostless call exposes `listening === true` immediately while its callback
remains deferred. Explicit `completeListen` delivery now completes the original
callback at `index.js:138`, including its untagged template and modeled console
output. The ordered trace records the message ending in the configured port
(8080 or 0) and a newline. Earlier contexts retain no output. This establishes
startup only in the declared successful-bind/healthy-stdout domain; no real
socket or stdout write occurs, and allocation, bind errors, and output failures
remain open in the [gap backlog](implementation-gaps.md).

Valid request delivery enters the actual registered handler. Concrete OPTIONS,
POST and DELETE cases now complete with empty bodies, numeric character header
fields and no explicit Allow field. The symbolic case supplies an unknown string
method with the explicit facts `method !== "GET"` and `method !== "HEAD"`, an
unknown URL, the original configuration with port 0, and one successful request
and finish schedule. Its string representations overapproximate valid parsed
methods/URLs supplied to a request event; they do not implement or prove HTTP
parsing or protocol-to-event dispatch. In particular, Node diverts CONNECT to
its separate connect/upgrade handling, so not every symbolic method is a feasible
wire request reaching this callback. Concrete OPTIONS/POST/DELETE requests are
independently checked. These routes do not read the URL. It proves
`method === "OPTIONS" ? status === 200 : status === 405`, an empty body and the
missing Allow field while `status === 200` remains unknown. Both effect paths
retain the actual registered callback and one writeHead/end sequence.

The [header projection](node-http.md#explicit-response-headers-and-status-catalog)
contains explicit serialized fields, excluding automatic Date/connection/framing
output. Values under numeric header names preserve literal spaces from `"Method Not Allowed"`,
which a client's parser may trim. This supports the missing application Allow
finding; it does not claim all wire headers are absent or fully modeled.

GET and HEAD now execute the original expression
`path.join(options.staticPath, path.normalize(url.parse(request.url).pathname))`.
For `/folder/../missing?download=1` and staticPath `/site`, it computes
`/site/missing`, including the explicit normalize call and the current normalize
call inside join. The shared closed filesystem declares `/site` empty, so
existsSync returns false and the original handler completes 404 with an empty
body. A read-only lookup observer still records the actual preceding scope and
effects; it does not provide filesystem results. This establishes the supplied
path's absence within the declared tree, not URL decoding, containment or
successful file serving.
The generic [URL](../test/node-url.spec.ts) and [path](../test/node-path.spec.ts)
specs separately cover their concrete and finite-choice domains and boundaries.

The installed virtual filename `/app/node_modules/pico-static-server/index.js`
correctly suppresses DEP0169. The identical source at
`/app/fixture/package/index.js` schedules one warning, matching the native checkout
fixture's eligibility. Source filenames are captured by interpreted functions,
so the actual callback retains its origin after module loading. No warning is
delivered while this synchronous handler is still running. Independent
[warning specs](../test/node-warnings.spec.ts) cover deferred default presentation
under its declared healthy-stderr environment; arbitrary flags/listeners and a
general scheduler remain open.

The new symbolic GET/HEAD case keeps the URL `/docs` and configuration fixed,
and chooses `/site/docs` between `ESNull` and an empty directory. The unknown
`directoryExists` Boolean is reused through the shared filesystem state. If
false, the handler attempts only existsSync and completes 404. If true, it calls
statSync/isDirectory, appends the original default `index.html`, and the actual
readFileSync at `index.js:126` throws ENOENT (`open`, `/site/docs/index.html`).
That completion escapes `http.server.request`; headersSent and writableEnded
are false and no writeHead occurs. No read result reaches the later
`data instanceof Error` check, so its apparent 500 branch cannot handle this
failure. Both leaf conditions are established; directoryExists still remains
unknown after merging. The model neither chooses the convenient tree nor
independently guesses the three filesystem results.

This is a bounded symbolic reproduction of the independently observed native
failure, under the no-process-recovery-hook assumption. It is not an all-filesystem
proof or a newly discovered vulnerability. Four concrete reference specs now
replay the same `/docs` request for GET/HEAD and each directory-state alternative
under an isolated native static root: absent yields 404; empty directory yields
uncaught ENOENT for `docs/index.html`, exit code 1 and no completed response.
These are explicit supplied witnesses, not automatic satisfying-input generation.
Readable regular-file and populated-directory GET/HEAD cases now return a
modeled Buffer from the original readFileSync. A read-only binding observer
records that exact value and its completed read effect; the specs verify its
10-byte UTF-8 contents for `café 😀`. The shared `data instanceof Error` operation
now follows the real Buffer prototype chain and returns false. The original
success branch calls getMimeType and parses the filename extension. Six GET/HEAD
cases cover a regular .txt file, a populated directory index (.html), and an
unmapped .unknown extension using the fallback. The original respond function
then commits status 200, with numeric O/K headers from its reversed writeHead
arguments instead of the intended MIME/length fields. Read-only observers and
effect records verify both computed and committed headers. The original
write/end now consumes the file bytes, with HEAD suppression and explicit finish
delivery. For each GET/HEAD method, symbolic index presence classifies successful serving
versus escaping ENOENT. Shared choice-aware equality now proves the combined
GET/HEAD domain too: every path reaches readFileSync, an absent index throws
before commitment, and a present index gives status 200 with the GET bytes or
empty HEAD output. The impossible 405 is eliminated through shared branch facts,
not filtered from inspection. General guard-relationship precision remains SYM-001. The shared [Buffer model](node-buffer.md)
supports byte reads, persistent numeric writes and UTF-8 decoding, including
correlated mutations and mandatory unknowns. The [HTTP schedule](node-http.md)
assumes no flush between synchronous writes and consumption at end; normal write
returns remain unknown without capacity facts. A new proof supplies independent
unknown effective search access, index read access and filesystem-call descriptor
availability alongside GET/HEAD. All sixteen combinations are retained: denied
traversal yields 404, then EMFILE takes priority over EACCES at the read, with
status 200 and the matching body on success. Native GET/HEAD witnesses use actual
chmod denial or exhaustion after request acceptance; both exceptions escape the
original `index.js:126` read. No application source is rewritten. Descriptor
availability is not yet coupled to HTTP socket allocation. Post-open
fstat/read/close failures and descriptor lifetime remain tracked gaps. Wider URL forms, filesystem environments and
schedules remain expansions. Overriding `protocol` to `https` still reaches the opaque
`https.createServer` member.
The [fixture provenance](../test/fixtures/pico-static-server-3.0.3/PROVENANCE.md)
records the concrete domain, original wildcard listen behavior, and file hashes.

## Explicit first analysis domain

The first useful proof is deliberately bounded and must be labeled that way:

- HTTP mode, trusted concrete factory configuration, successful startup,
  one server and one parsed request, successful transport/completion where the
  application reaches a response, and no process-level exception recovery hook.
- Symbolic request method over the declared supported parsed-method domain, and
  initially a finite symbolic choice of request targets: a regular file, an
  absent path, and a directory. Include GET, HEAD, OPTIONS, and another method;
  broaden method strings and URL strings as their semantics become supported.
- A closed, case-sensitive UTF-8 namespace with selected Linux/macOS read/error
  behavior and a valid cwd. Shared root/entry choices now correlate existsSync,
  statSync and readFileSync; they are not independently chosen return values.
  The first target exception proof chooses a missing path or an empty directory.
  UTF-8 file reads return strings; default reads return fresh Buffer values.
  Finite choices of contents and numeric byte writes are supported, while open
  symbolic bytes, broader Buffer APIs and backing-store views remain gaps.
  The target's successful read passes its `instanceof` check, determines MIME,
  and completes headers/write/end/finish under the declared healthy consume-at-end
  schedule. This is not a proof over all transports or flush timings.
  Effective read/search access and per-call baseline descriptor availability
  may be symbolic; defaults select allowed/available, with Linux the default
  explicit platform and Darwin selectable. Credential/ACL/mode policy, shared
  process-wide FD accounting, post-open/allocator failures, symlinks and concurrent
  namespace changes remain outside the domain. Metadata/atime and
  partial-I/O effects are not proved absent; their observation remains unmodeled.
- Synchronous filesystem exceptions and listener propagation follow pinned Node.
  Add post-open failures, races, raw Buffer contents, richer URL forms, repeated
  requests, startup/network failures, and other schedules as separate expansions.

Finite URL/tree choices are an initial coverage limitation, not an implicit
assumption for a claim about all URLs, filesystems, requests, or executions. A
full-module analysis means all code actually reached by this scenario uses the
real source. It does not mean all possible configurations and behaviors have
been analyzed. Keep both source coverage and domain coverage visible.

## Success criteria and next increments

1. **Reference specs and provenance: established.** The pinned complete package
   has integrity/license records and byte-for-byte Git verification. Specs own
   the driver, public options, filesystem setup, requests, and assertions for
   success, missing path/default file, HEAD, and non-reading methods. Child
   termination is distinct from ordinary HTTP errors. Preserve these cases as
   the independent reference; they are not a symbolic proof.
2. **Concrete whole-module execution in Prophet.** Close shared language gaps
   required by this source. Synchronous arrows now support module loading, and
   identifier default parameters execute when the actual factory is invoked.
   Shared data-property spread merges the original options, and numeric Node
   listen overloads now let the unchanged factory return its server under the
   declared successful-binding environment. Deferred delivery now completes its
   original template and console output under a healthy-stdout assumption.
   Scoped direct response headers and the pinned status-code catalog now complete
   OPTIONS/POST/DELETE responses. Scoped legacy URL parsing and POSIX
   join/normalize now compute the actual GET/HEAD request path, and shared
   filesystem state completes absent-path 404 or propagates the missing-index
   ENOENT. Source-based warning eligibility distinguishes the installed
   package from the checkout; default warning delivery is a separate transition.
   Successful default reads now return Buffer values; shared `instanceof` evaluates
   false; path.parse selects MIME and the actual success branch commits status 200
   and serves the file through write/end/finish under the declared transport schedule;
   broader Buffer, URL/path APIs and filesystem environments remain.
   Any uncovered `instanceof`/property semantics need shared support and relevant
   complete Test262 cases. Add the required Node response/Buffer, URL/path,
   filesystem, and broader listen
   behavior using compatibility specs, not target-name rules. Establish the
   actual gap list from execution rather than assuming these features work.
3. **Symbolic classification.** Run the same entire module with symbolic request
   and correlated filesystem choices. Retain every reachable normal/throw path,
   exception location, condition, ordered effects, and final resource state.
   The supplied request-event domain with a non-GET/HEAD method now proves the missing Allow field and conditional
   200/405 status. The GET/HEAD directory-state choice now also proves absent-path
   404 versus an escaping missing-default-file ENOENT, with the unfinished
   response state. Continue through readable-file and broader environment paths.
   Assert a valid property, a violating path if one exists, and a result that
   must remain unknown. An unsupported operation must be recorded as a coverage
   gap, never counted as a safe path.
4. **Actionable result and replay.** Turn a feasible violating path into a concrete
   request, configuration, filesystem fixture, and event schedule, then reproduce
   the observation in pinned Node against the same unmodified source. The bounded
   GET/HEAD `/docs` proof now has four matching, manually supplied native witnesses
   for absent versus empty-directory state. Automatic extraction remains future
   work. The initial
   finite choices allow a selected concrete witness without requiring a general
   string/SMT solver. Add a general witness mechanism only when the execution
   representation supports it; failed proof and unresolved constraints are not
   evidence of a bug. A concrete reference test alone is not a symbolic finding.
5. **Expand rather than declare completion early.** Cover additional input and
   environment families, then a larger real application with more dependencies
   and writes. Preserve this target as a regression. The raw-HTTP JSON discount
   milestone and eventual Express interpretation exercise request streams,
   validation, write failures, and unwanted persisted state as that work becomes
   relevant. Express and its dependencies remain ordinary source above Node.

Shared event listeners, arrow functions, identifier defaults, data-object
spread, numeric listen overloads, untagged templates, scoped console output and
direct response headers now support startup and the non-GET/HEAD response proof.
POSIX join/normalize, path-only legacy URL parsing and shared symbolic filesystem
state now classify the bounded 404/escaping-ENOENT case in the original server.
Default reads return Buffer values, and shared `instanceof` now establishes they
are not Errors. POSIX path.parse now determines MIME and the original code commits
headers and completes write/end/finish. Shared choice-aware equality now also
proves the combined GET/HEAD domain and its body relationship. Effective access
and descriptor availability add EACCES/EMFILE/404 outcomes and matching native
witnesses. Retaining those results through the runtime CLI/state contract is next; broader
filesystem errors, inputs and schedules remain expansions that preserve successful
and throwing paths together. Broader headers and transport remain separate work;
the current header projection does not include automatic fields. Spread over
accessors, symbols, unknown key domains, arrays, functions, and legacy intrinsic
layouts remains a separate language backlog; these cases stop analysis explicitly.
Destructured/rest parameters and implicit arguments likewise remain gaps.
Request body streams/JSON are not needed by this static
server; do not make them a gate before demonstrating its first useful
exception/effect result.

A higher-level analysis consumer must distinguish **proved within domain**, **violation with
feasible evidence** (and whether replay passed), **unknown**, and **unsupported**.
These are consumer requirements, not VM value classifications or an implemented API.
The runtime result must provide source
revision, Node/OS reference, assumptions, schedules/bounds, coverage gaps, and
path conditions. Only claim all relevant exception paths within a domain once
every path is accounted for, including analysis gaps and exhaustion. General
JavaScript does not guarantee that arbitrary programs can be fully analyzed.


The [filesystem acquisition adapter](node-filesystem.md#read-only-environment-acquisition)
now supplies a generic open observational environment for ordinary static-file
reads: observed files/directories and verified missing names are correlated,
while unvisited names remain unobserved. Independent temporary-fixture specs
cover readable content, directory reads and missing default files. CLI specs
now cover module registration, observed/resource outcomes and graph state. This
does not yet execute a pico request or close the broader runtime milestone;
binary/symlink/nonregular files, acquisition races, broader failures and future
request domains remain explicit gaps.

## Growing beyond the first target

The next larger pinned target is [sirv 3.0.2 with its actual dependencies](sirv-target.md).
Its complete fixtures and pinned Node references are retained. The assembled CLI imports its complete dependency graph and returns the actual
factory; default factory execution stops at a regular-expression literal. This
is not completed startup/request analysis. Advance shared VM semantics from that actual
blocker while preserving pico's existing proofs.

## Real package checkpoint at P093

A useful unit of progress is one entry point, its declared inputs, and an observable result that agrees with the reference runtime. Count an unfinished path separately, even when another input finishes. The rows exercise different domains and do not form a percentage of Node.js.

| Entry point | What the checks establish | Limit of the evidence |
| --- | --- | --- |
| [pico-static-server](../test/pico-static-server-analysis.spec.ts) | Selected GET and HEAD paths distinguish a missing file from an escaping missing-index exception. | The request and filesystem domains are explicit. Changing the protocol to HTTPS reaches a host boundary. |
| [sirv](../test/sirv-request.spec.ts) | The real request handler parses URLs and handles selected validator and range cases. | The embedding supplies parsed events and controls stream delivery. |
| [node-notifier checkGrowl](../test/node-notifier-startup.spec.ts) | Selected IPv4 paths preserve deferred TCP submission and callback order. The default localhost path stops at DNS. | Pending reads and timers remain possible. The fixture exercises a helper. |
| [Transitive update](transitive-update.md) | Changing a nested adapter introduces a conditional network attempt. The graph identifies its source and activation. | The adapter and parent are controlled fixtures that call unchanged package code. No install or admission decision runs. |
| [debug](debug-target.md) | A version change adds environment enumeration even when the exported result agrees. | The checks declare environment, namespace and descriptor choices. |
| [Express Layer](../test/debug-import.spec.ts) | Conditional literal paths select a handler or miss. Matching then missing clears the layer state. | Calls target the Layer helper directly. Encoded parameter handling still needs decodeURIComponent here. |

For a new package, pin its bytes and runtime, choose one actual import or invocation, and record the first unsupported operation. Compare ordered effects, returns, exceptions and unresolved alternatives separately. The [test inventory](../test/test262/README.md) measures selected language cases. It cannot predict whether a package will finish.

## Express Router over two events

The [CLI spec](../test/debug-import.spec.ts) named “only GET then POST” uses
the unmodified Express Router in a small application. Two handlers share a
Boolean variable. GET sets it. POST can consume it. The chosen inputs permit
at most two requests, each independently GET or POST on `/ticket`. The
environment contains `TICKET_LABEL=issued`.

| History | Arguments passed to response end, in order | Reads of TICKET_LABEL |
| --- | --- | --- |
| Bind failure | None | 0 |
| Listening without an arrival | None | 0 |
| GET | open | 0 |
| POST | closed | 0 |
| GET, GET | open, open | 0 |
| GET, POST | open, issued | 1, during the second handler |
| POST, GET | closed, open | 0 |
| POST, POST | closed, closed | 0 |

The assertion compares distinct projections of the CLI graph with concrete
handler observations from pinned Node. The two startup outcomes are checked
separately from the native request emits. This establishes a condition on a
specific read within the declared horizon. The fixture uses parsed events,
does not establish wire delivery and does not cover the full Express entry.
No policy decision follows from the read alone.

## Express imports

The [import spec](../test/express-import.spec.ts) pins Express 4.22.1 and its
installed graph across 74 package copies, 689 files and 131 edges. At P131,
loading the root reaches the Map check in object-inspect through qs. Loading
body-parser alone succeeds. Reading any of its four lazy exports reaches
util.inherits via http-errors. The skipped alternative retains the export
and avoids the parser load. Both stops are incomplete evaluations.
These probes measure import progress separately from the Router histories.

At P140, all four lazy reads progress through the 42 inheritance calls
needed for the abstract HTTP error and its 41 concrete subclasses. The
[review](agent-tasks/P140-conditional-imports/independent-review.json)
also compares the names, status codes, exposure flags and links in pinned
Node, the VM and the CLI graph. The parsers stop in destroy at the stream
import. Express itself progresses through Map, Set, WeakMap, WeakSet and
WeakRef probes and reaches Boolean.prototype.valueOf in object-inspect.
The skipped alternatives remain complete. No collection storage, request
body decoding or full Express startup follows from these probes.

At P148, unchanged destroy and safer-buffer import successfully. [The CLI
check](../test/express-import.spec.ts) shows that safer-buffer retains the
original Buffer prototype, constants and safe factories while excluding
allocUnsafe, allocUnsafeSlow and SlowBuffer. The four parser paths reach
process.versions inside iconv-lite. The Express entry encounters
Symbol.iterator in object-inspect, but the earlier getOwnPropertySymbols
lookup still requires separate validation. A skipped dependency remains a
completed alternative. Loading the wrapper does not exercise allocation or
prove that any caller uses its factories safely.

At P157, the Express path reaches the prototype setter in object-inspect
after reading the Node custom inspection symbol. Each parser now loads
iconv-lite including its stream setup, then reaches path.extname after
reading mime-db through type-is. The [review](agent-tasks/P157-guarded-imports/independent-review.json)
checks guarded imports of object-inspect and type-is in isolation as well.
The CLI retains a successful skipped branch beside each incomplete import.
Earlier initializer effects remain on the branch that evaluated them.
These checks cover package setup. Codec execution and request parsing
remain separate work.

At P163, each of the four lazy parser imports completes after traversing
the 2,279-entry MIME database. The [package spec](../test/express-import.spec.ts)
checks the names and arity of json, raw, text and urlencoded, the exact
source list and hashes, and ordered host calls. Native Node independently
confirms that selecting each getter loads just that parser. For the
conditional JSON getter, the decoded CLI graph retains both alternatives.

| LOAD | Export | Modeled host calls |
| --- | --- | ---: |
| yes | json factory | 56 |
| no | original body function | 6 |

These are counts of call events for the declared launch and environment.
They include setup and environment reads. The test does not deliver a
request body or establish what calling the factory will do. The full
Express import still stops at the array length descriptor probe inside
gopd. The alternative that skips Express completes.

At P168, the unchanged JSON factory rejects an invalid verify option. A
default middleware instance receives an object with empty headers and a
symbolic previously processed flag. The [spec](../test/express-import.spec.ts)
compares pinned Node on both concrete inputs and checks the joint proof in
the VM and the CLI. The middleware returns undefined and calls next once
without an error in both cases. It creates an empty body only for the fresh
request. The test directly supplies the request. It does not cover incoming
HTTP delivery, stream consumption or JSON decoding.

The full Express entry now loads 104 pinned dependency files and reaches
Reflect.apply in call-bind-apply-helpers. The load path is unfinished.
The sibling path that skips Express returns false with just the LOAD read.

At P175, the [same spec](../test/express-import.spec.ts) holds content length
at one byte and charset at iso-8859-1. A symbolic choice selects either
application/json or text/plain. In the first case next receives an error
with status 415, type charset.unsupported and the supplied charset. In the
second it receives no error. Both paths call next once, return undefined
and leave _body falsy. Pinned Node checks the concrete inputs. The VM and
CLI each reduce the combined assertion to true. This proves callback
behavior before stream consumption. It establishes no HTTP response.

The Express import passes Reflect.apply and reaches the AggregateError
presence check in get-intrinsic after the same 104 pinned dependency
files. The VM and CLI preserve the unfinished path and the completed
alternative that skips loading Express.

At P186 the import of Express 4.22.1 retains the same 104 dependency files
and ordered startup observations. It now reaches the empty Map constructor
in get-intrinsic at line 98 (line 99 inside the CommonJS wrapper). On a
conditional load the CLI preserves both this unfinished execution and the
completed alternative. The package import, application initialization and
subsequent requests remain separate milestones.

## Conditional JSON data

The [package spec](../test/json-package.spec.ts) checks hashes for both
installed files of json-parse-better-errors 1.0.2, compares two concrete
Node runs and supplies one symbolic Boolean to the CLI runtime. Both texts
are valid JSON. For each of them an own `__proto__` data key leaves the
ordinary prototype intact. The final duplicate key and the nested array
contents depend on the selected text.

The [independent review](agent-tasks/P186-json-package/independent-review.json)
also varied the expected final duplicate value on each branch.

| Expected when FIRST=yes | Expected when FIRST=no | Joint assertion |
| --- | --- | --- |
| 3 | 5 | True |
| 1 | 5 | Depends on the input |
| 3 | 3 | Depends on the input |
| 1 | 3 | False |

This check covers two declared strings. Invalid JSON can enter the
package's separate error-rewriting path. A guest SyntaxError in the
[parser spec](../test/json-parse.spec.ts) alone does not establish that
the package rewrites its message correctly.

## Express module format

At P192, the [import check](../test/express-import.spec.ts) reaches 105
dependency files. Empty collections and string iterators expose the
prototype identities inspected by get-intrinsic. Its intentional property
read on null raises a guest TypeError, so the package can catch it and
walk its prototype chain. The next require reaches the async-function
manifest on line 154 of get-intrinsic (wrapper line 155).

Node and Prophet select the `module-sync` target `./require.mjs`.
At P196 the acquisition order includes that wrapper and its sibling
`./index.js`, for 107 dependency files plus the entry. The wrapper binds
one default import and exposes it as both the default and the quoted
`module.exports` export. The [declaration reader](../test/module-syntax.spec.ts)
retains source offsets. [Loader checks](../test/commonjs-sync-module.spec.ts)
compare export identity, replacement and failure caching with Node.

Node completes the import. At P196 Prophet stopped when creating the async function
on line 4 of `async-function/index.js` (wrapper line 5). The package reads
the function's constructor without calling the function. This makes
identity and prototype lookup the next step. Neither a promise result
nor execution of an async body is needed for that lookup.

The alternative that skips Express still completes with the single
environment read. A [separate format control](../test/cli-imports.spec.ts)
uses a module with a top-level logging call outside the supported syntax.
Node prints the pre-import line and the selected module's line. Prophet
retains the pre-import output on the stopped path. The guest catch block
never runs for an analysis limit.

## Conditional constructor lookup

The [Express integration spec](../test/express-import.spec.ts) checks
two programs against the same pinned dependency tree. Both receive a
symbolic `KIND` with exactly three alternatives. Node runs each alternative
in a fresh process. Prophet analyzes the three choices together through
the runtime and the CLI graph.

| KIND | Helper package | Name passed to get-intrinsic |
| --- | --- | --- |
| async | async-function | `%AsyncFunction%` |
| generator | generator-function | `%GeneratorFunction%` |
| both | async-generator-function | `%AsyncGeneratorFunction%` |

The first program requires the selected helper and calls its export.
The second calls `get-intrinsic` with the selected name. In both programs
the result equals the constructor of the corresponding empty function
expression, differs from `Function` and stays identical across a second
lookup. The proof covers all three inputs. The helpers inspect function
objects without invoking the async or generator bodies.

The consumer uses a bound splice method and a property-path regular
expression. The [matcher checks](../test/regexp-assertion-captures.spec.ts)
also isolate quoted keys, numeric subscripts and empty components from
the pinned pattern. This evidence does not establish that arbitrary
intrinsic names or property paths are supported.

At P203 the Express load reaches 117 dependency files plus the entry.
`call-bound` requests `%String.prototype.indexOf%`. Reading its descriptor
stops in `get-intrinsic/index.js` on line 347 (wrapper line 348). The
alternative that skips Express still returns false after one environment
read. An incomplete import supplies no result for application creation.

## Conditional collection effects

At P209 the caller creates an object key in unchanged `side-channel-map`
and reads `REMOVE`. Pinned Node 24.21.0 checks each concrete case.
One symbolic input gives the following two histories in the VM and decoded
CLI graph in `test/express-import.spec.ts`.

| REMOVE | Caller reads in order | Returned value |
| --- | --- | --- |
| yes | REMOVE | removed |
| no | REMOVE, TICKET_LABEL | issued |

The package determines membership. Both reads belong to the caller.
A separate check stores 11 under an object and 22 under a string in each
of `side-channel-weakmap` and `side-channel`. Deleting either key succeeds,
leaves the other value intact and keeps a fresh object absent. These checks
assume live keys. They make no prediction about garbage collection.

Express now passes the String method descriptor lookup, reaches 121
dependency files plus the entry and stops at `i.toString(16)` in nested
`qs@6.14.2/lib/utils.js` (line 33, wrapper line 34). The skipped load
still returns false after reading only LOAD. The stop leaves the active
import unresolved.

## Express query serialization

The complete installed Express tree remains pinned at 74 package copies and
689 files. The checks in `test/express-import.spec.ts` import the nested
`qs` implementation directly as well as reaching it inside Express. Pinned
Node 24.21.0 checks each concrete input. The VM and decoded CLI graph retain
the symbolic choice.

| Caller input | Observed output |
| --- | --- |
| A date at the Unix epoch under q | `q=1970-01-01T00%3A00%3A00.000Z` |
| Text under q containing a space, slash and ampersand | `q=a%20%2F%26` |
| A rocket emoji under q | `q=%F0%9F%9A%80` |
| An accented e and euro sign under q | `q=%C3%A9%E2%82%AC` |

The first two and last two rows are separate pairs of guarded calls.
Passing the ASCII choice into one utility call also proves the expected
pair and refutes the swapped pair. The two Unicode strings each occupy
two UTF-16 code units. One emits a single array element and the other emits
two. Merging the input before that loop leaves an unresolved layout at P223.
The join stops explicitly because a missing element can hide a conversion
or an exception. No arbitrary Unicode or nested query proof follows.

At P223 the full Express load reaches 144 dependency files plus the entry.
Both nested copies of `safe-buffer` export the shared builtin. The graph
retains 70 calls before the first unsupported import in `etag/index.js`
at physical line 21 (wrapper line 22). The alternative that skips the
load still returns false after a single LOAD read. This checkpoint covers
module initialization and the separate encoder calls. Application creation
and request dispatch are still open.

## Conditional query reads

At P228 the unchanged Express query middleware runs directly with a request
object whose URL is selected by one symbolic Boolean. After the middleware
populates the query, the caller's continuation checks the ticket value. The
decoded graph relates each output to the original URL selector.

| URL | Caller reads | Output |
| --- | --- | --- |
| `/t?ticket=open` | URL, TICKET_LABEL | issued |
| `/t?ticket=closed` | URL | closed |

The caller supplies the request and reads the environment. These controls
exercise the actual middleware and its nested parser. They omit server
creation, HTTP parsing and routing. The merged Unicode serialization case
above now resolves both possibilities and refutes the swapped answers.
Array joining reconstructs only bounded layouts with known slot storage.

Separately, Express reaches 153 dependency files plus entry. Loading `etag`
now preserves the crypto module identity and filesystem Stats prototype.
The `mime` dependency reads DEBUG_MIME 1,069 times. The active branch
then stops on `util.inherits(SendStream, Stream)` in `send/index.js`
at line 173 (wrapper line 174). The skipped branch still completes.

The direct CLI graph for that load measured about 120 MiB locally. The
test's 192 MiB capture limit leaves room for the entire graph. Heap versions
and repeated property metadata contribute to this cost. Future changes must
retain intermediate values, identity, caller origins and branch order.

## Query-controlled HTTPS invocation

The CLI executes a caller using the unchanged Express query middleware. Two
URL inputs differ only in repeated parameter order. The caller tests the second
parsed value. An independent choice supplies the endpoint.

| Input | Caller reads | Result |
| --- | --- | --- |
| `/t?ticket=open&ticket=closed` | URL | Returns `done` |
| `/t?ticket=closed&ticket=open` | URL, ENDPOINT | Calls `https.get` and stops before validation |

On the active path the argument is the original ENDPOINT value, either
`https://first.invalid/info` or `https://second.invalid/info`. The caller
owns the read and the call. Express and its parser compute the condition.
The native controls intercept the public API for all four combinations.
No DNS, socket, delivery or callback behavior follows from these checks.
The flat and nested controls also cover `ticket.state` via bracket syntax,
including percent-encoded brackets. See `test/express-import.spec.ts`.

A separate fixture in `test/cli-imports.spec.ts` attributes a call to
`client/node_modules/transport/index.js` under the installed tree. One
test keeps both URLs. Another retains an open string. The skipped path
reads only MODE. This controlled example checks depth and origin without
claiming full coverage of dependency resolution or install scripts.

### Full import checkpoint

At P236 the unchanged Express import reaches 179 dependency files plus
the entry. It loads `send` and reaches `http.IncomingMessage.prototype`
in `express/lib/request.js` at physical line 31 (wrapper line 32). The
typed stop retains the other branch, which reads LOAD and returns false.
The fixture now allows 300000 evaluations and zero external events. The
earlier 100000 limit stopped in MIME initialization. No successful application
creation, server binding or Express dispatch is implied.

For the earlier import through `send`, an isolated comparison retained
2279 events and 1188 distinct heaps. Deriving ordinary membership and key
order from the stored own table reduced serialized node data from 125847412
to 70730937 bytes. These figures exclude the envelope and roots and apply
to that earlier checkpoint. Larger histories still incur repeated copies.

## Conditional form-data import and offline submission controls

At P238 the pinned form-data 2.3.3 tree stops at the delayed-stream readable getter. Native controls intercept HTTP and HTTPS before transport. The skipped alternative remains observable.

## Protocol getter definition in unchanged Express

At P240 Express reaches request.js physical line 520 from the protocol definition at physical line 306, with 1158 startup calls. The skipped path reads only LOAD. Neither path asserts a completed server.

## FormData construction and conditional URL parsing

At P242 unchanged form-data 2.3.3 loads and constructs an empty form. On the selected string submission branch the package calls url.parse with the supplied HTTP or HTTPS URL. The parse remains unfinished and the skipped branch returns normally.

## Inherited protocol and secure getters in Express

At P243 the unmodified Express request module computes secure via protocol. With proxy trust disabled, a caller reads LABEL only for the supplied encrypted connection. The complete import reaches express/lib/response.js line 43 after 186 dependency files and 1162 calls. It stops at the ServerResponse lookup and still returns false when loading is skipped.

## Legacy HTTP and HTTPS URL parsing

The legacy parser accepts a bounded printable ASCII HTTP and HTTPS domain with ordinary host labels, optional numeric port and supported suffixes. Protocol and hostname normalize while the original port digits remain observable. Unsupported authority forms stop explicitly.

## Complete Express import under a declared environment

Express 4.22.1 exports createApplication after loading 204 dependency files and the entry. The original source tree has 689 files across 74 installed packages. With environment keys absent and output pipes declared, the VM and CLI record 1170 calls. A symbolic LOAD adds one read. Choosing no skips every package effect and returns false. At P246, creating an app reaches an unsupported reflection operation.

## HTTP and HTTPS destinations before multipart generation

At P247, for each selected uploads.invalid destination, form-data receives a parsed URL with the correct protocol, host and path. The next stop is the _boundary read at physical line 309 of form_data.js. A skipped submission performs only the SEND read.

## Conditional own string names and reflection limits

At P249 the Express application factory stops explicitly because EventEmitter.prototype lacks a complete own-name inventory. The earlier non-callable result was a modeling gap. The import still completes.

## Conditional client calls in unchanged form-data

At P252 form-data 2.3.3 reaches http.request or https.request itself with a POST to uploads.invalid/test. The fixture selects submission using SEND. Skipping reads only SEND. The 50-character multipart boundary contains 26 dashes and 24 symbolic decimal digits. The pending invocation retains its package file, arguments and order. No connection or delivery has been established.

## Conditional form submission and destination selection

With independent SEND and DESTINATION choices, the form-data fixture keeps the selected protocol, host and path together. The skipped branch reads only SEND. Native interception and the decoded graph agree on which client is invoked.

## Fresh function data descriptors

The unmodified merge-descriptors package can define fresh ordinary data on an interpreted function. Enumeration of arbitrary function properties remains incomplete.

## Express application settings initialization

At P257 the factory copies the EventEmitter and application methods, enters default configuration and reads NODE_ENV. It stops when Express redefines the trust proxy default at application.js line 89. Native Node completes the factory and exposes the expected application links.

## Configurable ordinary data updates

Configurable ordinary data can be updated after descriptor conversion with omitted fields preserved. The Express trust proxy default can change from false to true without becoming writable.

## Conditional application listener registration

At P259 the factory reaches the mount listener after reading NODE_ENV and updating its settings. At this checkpoint the on call has no return event.

## Express application creation through the CLI

At P261 the unmodified Express 4.22.1 factory returns an application function. The CLI retains request and response links back to the application, shared settings, the default development mode, a mount path of / and the mount listener. The registration changes the listener count from zero to one. No mount event is emitted. The harness supplies an empty environment with pipe output, 300000 steps and zero delivered events. No server is started.

## Verified empty enumeration of interpreted functions

The Express query parser is an interpreted function. For-in can verify an empty enumeration for pristine functions and their protected prototype chain. A changed chain or extra metadata can invalidate that conclusion.

## Register a route on the returned Express application

At P264 the factory test registers GET /ticket on unchanged Express. The application retains the query, expressInit and bound dispatch layers in that order. The route holds the original ticket handler. The registration returns the same application and never calls the handler. No incoming event is delivered.

The P264 test extends the same factory run with registration. An independent
review used /receipt and two handlers with the same name to check reference
identity. In a separate direct-call probe with plain objects, Express reached
its initialization middleware and stopped when changing the request prototype
at express/lib/middleware/init.js line 35. No complete Express HTTP dispatch
or network behavior follows from these checks.

## Persistent ordinary prototype reassignment

Ordinary prototype reassignment now preserves prior and branch-local links. The VM checks cycles along the chosen path. Exotic targets and unsupported chains remain explicit boundaries.

## Conditional GET handler effects through the Express application

At P267, Express 4.22.1 registers GET /ticket and receives a direct application call on plain objects. For /ticket?ticket=open the handler reads LABEL and ends with issued. For /ticket?ticket=shut it ends with closed without reading LABEL. Both paths require exactly one handler invocation, no fallthrough, the expected header, linked request and response prototypes and mutual references. The graph preserves the two URL choices, parsing effects and conditional label read. The harness starts no server.

## Express startup and conditional bind outcomes

At P270 the original app.listen(0) reaches HTTP server creation, listen, bind and notification. One branch returns the waiting server and the other retains the unhandled error. Neither invokes the route or reads LABEL. Native controls intercept listen before binding. These checks use a zero incoming-event horizon.

A one-event probe reaches the prototype change at express/lib/middleware/init.js
line 35 on a modeled incoming request. That probe is incomplete. The direct
call with plain objects and the successful startup trace cannot be combined
into a claim of end-to-end HTTP delivery.
