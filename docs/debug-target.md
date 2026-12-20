# Following debug through its dependencies

[The import spec](../test/debug-import.spec.ts) copies unchanged debug 2.6.9
and nested ms 2.0.0. It checks the hashes of the files used. See the
[package comparison](agent-tasks/P074-filter/packages.json) and
[review](agent-tasks/P074-filter/independent-review.json).

In a regular Node 24.21.0 CommonJS launch, the import exports a function.
Prophet follows the Node entry through src/node.js and src/debug.js and
loads ms. With DEBUG absent and other environment names undeclared,
Object.keys(process.env) reaches an unsupported boundary. Names other
than DEBUG can affect debug options. When ENABLE_LOGGING selects whether
to import, the skipped path still returns false. Loading the modules
does not establish which log messages would be emitted.

With a complete empty environment, the package now filters and reduces
the empty key list and reads DEBUG_FD. parseInt(undefined, 10) yields NaN and the package uses its fallback.
It reads DEBUG and removes it from the modeled environment, including
when already absent. String.split now consumes the regexp separator. The import returns
a function. A second projection with TERM=dumb reuses the cached
export and reports a disabled namespace with empty names and skips. Evaluating a delete
reference does not fetch the target value a second time.
The partial control remains unfinished at enumeration. Exercise the
filter and reduce callbacks on real option names, including disabled
logging. Keep an incomplete-input control beside each successful import.

## A namespace choice

When DEBUG selects the string app or absence, one run produces two
histories. Both enumerate names and read DEBUG_FD then DEBUG. The first
assigns app and enabled("app") returns true. The other deletes DEBUG
and returns false. Each projection agrees with Node. This tests the
exported predicate. It establishes no logging or stream delivery.

## Excluding a namespace

With the same entry point, app:* enables app:private and
app:*, -app:private excludes it. Both alternatives read and assign DEBUG.
The single shared effect history carries a conditional assignment argument.
The result is unresolved before assuming the original input flag and
becomes the expected Boolean under either assumption. The [spec](../test/debug-import.spec.ts)
also checks an included namespace and an unrelated namespace against Node.

## Two releases

[The comparison](../test/debug-import.spec.ts) uses unchanged debug 2.3.3
with ms 0.7.2 and debug 2.6.9 with ms 2.0.0. The former pair comes from
the installed socket.io dependency tree. Each isolated fixture places
the corresponding ms inside debug. [Archive evidence](agent-tasks/P083-debug-releases/packages.json)
covers all 38 files. These are two installed resolutions. The dependency
versions differ along with the direct package.

A shared caller imports debug and asks whether app is enabled. A complete
environment contains OTHER with value unused. DEBUG selects app or absence.
Both outputs match pinned Node in both projections.

| Operation during import | 2.3.3 | 2.6.9 |
| --- | --- | --- |
| Enumerate own environment names | No | Yes, including OTHER |
| Read DEBUG_FD and DEBUG | Yes | Yes |
| Read the value of OTHER | No | No |
| Assign DEBUG when present, delete when absent | Yes | Yes |

The additional key scan originates in debug/src/node.js. The native
oracle observes JavaScript proxy traps attributed to the corresponding
file, ignoring unrelated runtime operations. The result distinguishes
observing a name from reading its value. It makes no claim about other
launches, lifecycle scripts, emitted logs or intent.

## Color selection

With an empty environment and both standard outputs declared as pipes,
debug.useColors() queries descriptor 2 and returns false. Logger creation
also needs a numeric hash of the namespace.

## Logger creation

The disabled logger factory now chooses a color from the namespace hash
and returns its function. UTF-16 units, signed wrapping and absolute
value matter here. Creation and the disabled return leave enabled
formatting, stream writes and successful delivery untested.

## Express caller

The [package fixture](agent-tasks/P086-express-layer/packages.json) imports
the original express/lib/router/layer with an empty environment and pipe
outputs. It creates the disabled namespace in the original module.
A direct call to Layer.prototype.handle_request on a supplied receiver
returns through the handler or passes its thrown error to next. One
symbolic flag controls that choice. Both traces match Node. This bypasses
the router, HTTP events and parameter parsing. Separately, constructing
the layer for /items/:id reaches the path compiler's replacement pattern.

## Negative lookahead in ordered matching

The unchanged compiler builds /items/:id. One symbolic request selects /ITEMS/42 or /elsewhere. The first produces the capture 42 and the second misses. Layer construction next reaches the assignment of fast_star on the returned RegExp.

## Ordinary RegExp properties and route matching

The constructor sets ordinary properties on the compiled regular expression. The layer now matches /HEALTH/ against /health, then clears path and parameters after a miss. A symbolic URL controls whether the original request helper invokes the handler.

## Two arrivals through Express Layer

A caller creates one Layer for /health/:id and passes parsed requests from http.createServer through match and handle_request. Only hits read PUBLIC_LABEL and increment visits. A malformed ID yields invalid and a miss yields miss. Two hits yield hit1:a/b then hit2:a/b. The horizon includes zero, one and two arrivals. The zero-response history includes distinct idle and failed-bind paths. A call to end establishes neither delivery nor a finish event.

## Conditional Express Route dispatch

A HEAD request can reach GET handlers until an explicit HEAD handler takes priority. POST misses skip those reads. On a thrown branch a four-argument handler can recover and resume ordinary dispatch. An unhandled next(error) reaches the outer callback. These are direct calls on registered routes.

## Node stack hooks and capture boundaries

The default CLI launch exposes the writable stack limit and hook identities on Error. Capture rejects primitive targets with the native TypeError. Object capture stops before inventing the accessor or invoking a formatter. A declared choice between these targets retains both outcomes.

## Queued requests through Express Route

One parsed HEAD or POST arrival invokes the unchanged registered route on an ordinary record containing method and URL. Only the HEAD fallback reads PUBLIC_LABEL. Both outcomes retain the actual response identity. Direct incoming message dispatch still stops when assigning route at this checkpoint.

## Opaque loader frames for nested CommonJS modules

The modeled loader can supply up to seven additional opaque site identities after a verified fresh nested CommonJS wrapper. The empirical lower bound is specific to the [pinned Node probes](agent-tasks/P108-loader-tail/native.json). A request for more sites or for metadata on a loader site remains unfinished. The Express dependency selects the third captured site, a real interpreted wrapper. The later NO_DEPRECATION and TRACE_DEPRECATION reads are attributed to depd.

## Null and ordinary prototypes in Object.create

Object.create(null) supports the warning dictionary used by depd. Ordinary prototype links preserve shared inherited data. Descriptor maps and nonordinary prototypes still stop analysis.

## Express Router dependency initialization

A separate CommonJS consumer verifies the file selected by depd and its null-prototype warning dictionary. Router initialization advances through parseurl to setprototypeof. Its fallback attempts an object literal prototype setter while the native runtime selects the intrinsic.

## Object.setPrototypeOf validation and unchanged links

The setprototypeof 1.2.0 entry selects Object.setPrototypeOf. Current support includes primitive returns, unchanged ordinary links, cycle errors and the immutable Object prototype. Changing a link still requires persistent state.

## Unchanged Express Router import

The Express Router module loads through its actual dependencies. The Node comparison checks that the export is callable, exposes handle, get and all and selects Object.setPrototypeOf. Router creation currently stops at the first prototype reassignment. The existing Route.dispatch HTTP example bypasses this factory.

## Function prototype mutation and Router registration

Router({strict:true}) constructs a fresh function that inherits the Router methods. A new layer stores the handler and leaves another router’s stack empty. The registered route recognizes HEAD as a GET fallback and excludes POST. A direct HEAD request to the router currently stops in restore at a numeric Array construction.

## Ordered Function.prototype.apply calls

Function.prototype.apply reads supported array-like arguments in order and forwards to the ordinary call machinery. The implementation handles the sliced arguments in Router method registration. Unclassified receivers stop explicitly. The event listener fast path checks intrinsic identity.

## Array constructor overloads

A numeric argument allocates a bounded sparse array for the Express restore helper. Non-numeric single arguments and multiple arguments populate elements. Invalid numeric lengths throw on the affected path. Open numeric lengths and lengths beyond 4096 remain unfinished.

## Symbolic HTTP dispatch through Express Router

The CLI registers separate GET and POST handlers with the unchanged Express Router. For one parsed /items request, HEAD selects GET and reads PUBLIC_LABEL before end("items"). POST calls end("posted") without that read. The graph also retains bind failure and a waiting server. A pinned Node emit checks handler calls. Wire bytes, client receipt and arbitrary applications remain unverified.

## Request URL cache presence

Newly delivered requests start without a _parsedUrl key. The existing cache field is writable through the ordinary property model. Assigning undefined now creates the key on just the affected path. Other leading underscores remain outside this extension domain.

## Two-request conditions through Express Router

The CLI ticket example registers GET and POST on /ticket. GET arms a closure. A later POST consumes that state and reads TICKET_LABEL. Across the declared horizon, only GET then POST reaches that read. The native comparison covers four pairs, two one-request prefixes, idle and bind error as eight distinct projections. Server events are parsed inputs. No socket delivery or unbounded schedule is inferred.

## Pinned Express import graph

The Express import fixture reconstructs the locked runtime dependencies and checks the source digests. Its [package inventory](agent-tasks/P123-express-import/packages.json) includes 74 physical installations and 131 dependency edges. A direct body-parser import reaches creation of four parser getters on an interpreted function generated by depd.

## Body-parser import and parser demand

Unchanged body-parser now loads four lazy parser properties without requiring the parser modules. Reading one loads the selected parser and then bytes. The conditional CLI probe retains the skipped export alongside the blocked path. The published Express entry imports a wider set of dependencies.

## Express and lazy parser imports

The Express root reaches the Map probe in object-inspect through qs. Each lazy body-parser property now reaches util.inherits in the nested inherits package through http-errors. A skipped read retains the callable export. Neither path yet demonstrates request body parsing.

## Delayed parser imports through HTTP errors

The four lazy body-parser reads reach destroy after loading HTTP error constructors. The JSON and URL-encoded paths load the errors before the shared read helper. Raw and text load the helper first. URL-encoded performs an additional deprecation check. Skipping the JSON read avoids the corresponding loads.

## Conditional Express and stream imports

At P140 Express reaches Boolean.prototype.valueOf in object-inspect after checking Map, Set and weak collection prototypes. Each lazy parser reaches the stream import in destroy. The CLI graph keeps the false branch when Express is skipped and retains the original body-parser function when its parser read is skipped.

## Unchanged safer-buffer import and conditional parser dependencies

The unchanged safer-buffer 2.1.2 entry evaluates with the modeled Buffer prototype and Uint8Array.from reference. The check compares safe factories, omitted allocators and shared constants with native Node and the CLI. Each body-parser load reaches process.versions in iconv-lite. Express encounters Symbol.iterator after an incomplete Object.getOwnPropertySymbols read. Preserve this limitation until the earlier read is modeled.

## Own symbols on complete string-only values

Object.getOwnPropertySymbols returns a fresh empty list only for proven string-only inputs. Incomplete objects, opaque references and intrinsics without exhaustive keys cannot establish absence.

## Pinned Node version in the launch state

The pinned CLI supplies process.versions.node as 24.21.0. Undeclared version data and incomplete metadata remain guarded. No version is inferred from the machine running the analysis.

## Node Transform identity and prototype

The stream and node:stream exports share a Transform function and its prototype. The model guards calls, construction and unknown properties. No stream event is inferred.

## Symbol identity, conversion and guarded numeric paths

Symbol.iterator and Symbol.toStringTag have stable VM identities, truth, explicit text and primitive conversion failures. The model guards unclassified operands and separates supported failures from unsupported sibling work. No symbolic property store or registry is inferred.

## Own enumerability after key conversion

Object.prototype.propertyIsEnumerable consults the own descriptor after key conversion. A readable inherited value alone cannot imply enumerability.

## Descriptor maps and stream inheritance

Object.create can collect supported ordinary data descriptors before defining properties. Transform.prototype permits verified stream method shadows. Opaque maps, field sources and incomplete ancestors stop analysis. Loading iconv-lite does not exercise its codecs.

## Object and Reflect prototype reads

Object.getPrototypeOf and Reflect.getPrototypeOf follow modeled internal prototype links. The readers distinguish nullish failures, supported primitives and guarded opaque objects.

## Node custom inspection symbol

Node util.inspect.custom exposes a stable Symbol(nodejs.util.inspect.custom) identity. Its description and prototype match the pinned Node observations. Formatting, mutations and custom callbacks remain guarded.

## Guarded Express and MIME dependency paths

The Express entry reads object-inspect/util.inspect.js and stops at a prototype setter in object-inspect. The four lazy parser reads load iconv-lite and mime-db and stop at path.extname in the nested mime-types entry. The decoded CLI graph retains the alternative that skips loading.

## POSIX path extension lookup

POSIX path.extname handles declared path choices, dot segments and invalid arguments. The pinned upstream file also requires Win32 and test harness modules beyond this model.

## Object literal prototype setters

The literal prototype setter supports null, ordinary parents and ignored supported primitive values with isolated paths. Computed definitions remain own data. The new feature does not imply general post-creation prototype mutation.

## Iterative enumeration of large dictionaries

Object.keys walks known keys in order without recursing per property. A shared 128-fork cap on unresolved presence leaves explicit budget outcomes. The pinned mime-db dictionary has 2,279 entries.

## Noncoercing Number.isNaN

The unchanged math-intrinsics isNaN entry selects Number.isNaN. The predicate does not invoke user conversion hooks and preserves symbolic self-equality knowledge.

## Four lazy body-parser exports and conditional effects

Each unchanged body-parser getter resolves to its named one-argument function after MIME initialization. The JSON selection and skipped alternative are both complete, including ordered host observations. The Express root reaches the array length probe in gopd. No parser has been invoked on a request body in this check.

## Throwing callee accessor on unmapped arguments

The strict callee read throws a guest TypeError. Reading its descriptor exposes the shared getter and setter without invoking them. The pinned get-intrinsic entry reaches has-symbols. Sloppy writes remain explicit boundaries with earlier effects preserved.

## Fresh guest Symbol identities and description conversion

Symbol calls allocate new VM identities. Equal descriptions do not imply equal symbols. The model retains the prototype and guarded conversion failures, and rejects construction. The unchanged has-symbols entry selects its native feature path.

## Coercing global isNaN

Global isNaN evaluates numeric conversion and preserves thrown values and ordered conversion effects. Number.isNaN continues to avoid conversion. A missing request content-length value now follows the NaN path in type-is.

## Conditional JSON middleware and Express imports

The pinned JSON factory rejects a non-callable verify option and returns middleware for default options. For an already processed request the body remains absent. For empty headers on a fresh request the body becomes an empty object. Both cases return undefined and call next once without an error. These are direct calls with declared request objects.

## Reflect.apply argument collection

Reflect.apply checks the callable and object arguments before collecting indexed reads in order. The length must support modeled coercion. Unresolved conversions remain explicit.

## Lazy Error stack capture

Modeled native errors retain pending stack capture state. Observing unsupported stack content stops execution. The host extension is checked against pinned Node.

## Conditional Error prototype changes

A constructed Error can acquire a modeled prototype on one branch. Alias reads follow that branch and cycle failure preserves the previous link. Coded host errors retain uncertain links.

## Legacy prototype getter

Prototype reads now include the legacy getter descriptor used by dunder-proto. Unknown links still limit the result.

## Error data descriptors and property key conversion

Native Error instances can carry configurable message and name data descriptors. Unsupported key conversion stops before an apparent fallback can mutate an error.

## Typed array constructor links

The constructor chain from Uint8Array through the shared typed array constructor to Function.prototype is observable. Typed storage and arbitrary methods remain outside this check.

## Conditional JSON charset rejection

On a declared one-byte length and ISO-8859-1 charset the JSON middleware passes a 415 error to next only for the matching MIME case. Both branches return undefined and call next once. No body bytes are supplied.

## AggregateError identity and native error constructor links

The unchanged get-intrinsic module can read the AggregateError constructor. The call and construct paths remain unmodeled.

## ArrayBuffer constructor identity

The guarded ArrayBuffer function exposes constructor and prototype identity. Allocation and storage effects remain unresolved.

## Conditional array iterator identity

The array values method and the built-in iterator key share a reference. The model knows fresh iterator identities and their prototype links. It cannot consume elements through next yet.

## Atomics namespace identity

The guarded Atomics namespace moves get-intrinsic to the BigInt64Array global. No memory operation is performed.

## Shared typed array constructors

The constructor names and arities match pinned Node. Each typed array constructor has a distinct identity and a shared internal parent. Attempts to allocate storage remain explicit boundaries.

## Guarded built-in constructors

DataView and two other built-ins share a guarded constructor factory with ArrayBuffer. Construction and its possible effects remain unresolved.

## Bounded timestamp construction

The Date constructor can consume one known number in range, including a finite choice, and share getTime and toUTCString with file timestamps. The model reads no wall clock.

## URI encoding and conversion

Both URI encoding functions use guest conversion and keep failure paths separate. Unresolved conversion hooks remain boundaries.

## Global finite number predicate

Global isFinite and isNaN use the same guest conversion discipline. The result of isFinite must also exclude both infinities.

## Bounded JSON parsing

JSON.parse builds fresh VM data for known strings. A syntax failure produces a guest error. Reviver execution, error formatting and serialization still require separate models.

## Conditional JSON data through a real dependency

The unchanged json-parse-better-errors 1.0.2 package parses two known text alternatives. The declared input flag predicts the last duplicate value and nested data. An own __proto__ key leaves the object prototype intact. Error rewriting remains outside the test.

## Empty Map and Set construction

A fresh empty Map or Set now retains a branded identity, its zero size and guarded iterator factory. The dependency reaches parseFloat after the Map probe.

## Decimal prefix conversion

The decimal parser recognizes numeric prefixes and uses ordered guest string conversion. The two bindings share one function.

## Guarded Promise and Proxy identities

Promise and Proxy expose name, arity and constructor identities. Their ordinary calls produce TypeError. Instantiation remains an explicit boundary.

## String iterator identity

String iterator lookup creates fresh opaque objects with the shared iterator ancestor. No string elements are consumed.

## Nullish member read exceptions

The intentional null read in get-intrinsic now enters its own catch block and recovers the native Error prototype through two parent reads. The exact diagnostic text remains unknown.

## Conditional ES module boundary

The selected module-sync branch now retains a typed unsupported completion. No ES module entry point is executed by this change.

## Static module declarations and source spans

A bounded declaration reader retains original UTF-16 offsets and links local export references to their default imports. Runtime loading is separate.

## Synchronous CommonJS export forwarding

The loader follows exact synchronous default imports forwarded to module.exports, including a repeated throw. Unmodeled linking and ambiguous syntax retain incomplete histories.

## Conditional async and generator boundaries

Unsupported async and generator creation preserves earlier effects and sibling completions. Function bodies remain unevaluated.

## Express reaches an async function expression

The selected async-function wrapper reaches index.js line 4, line 5 in the CommonJS wrapper. The branch that skips Express still completes.

## Async function identity without invocation

Empty parameterless async function expressions expose the shared constructor through their real prototype chain. Invoking one still stops analysis.

## Generator and async generator identities

Empty generator expressions have separate function and iterator prototype chains. No iterator advancement or async body execution is inferred.

## Shared CommonJS snapshots across ES module wrappers

Preloaded children and shared successful aliases preserve the original ESM value per path, even after direct CommonJS replacement.

## Three constructor helpers across one input choice

The CLI evaluates all three constructor helper packages under a finite choice of inputs. The consumer still stops at its splice lookup at this revision.

## Dense array splice with persistent mutations

Dense ordinary arrays now support bounded splice with separate deleted entries and persistent updates visible through aliases.

## Positive lookahead and decimal backreferences

The ordered matcher handles positive lookahead and decimal backreferences. The Boolean path uses that matcher when assertion priority or capture text matters.

## Conditional constructor lookup through get-intrinsic

Repeated constructor lookup through get-intrinsic succeeds for all three declared names. Express now enters call-bound and stops at descriptor inspection.

## String method descriptors at call-bound startup

call-bound resolves String.prototype.indexOf from its own property descriptor and applies the method to an explicit string.

## Persistent finite Map entries

Map stores keys and values together across conditional updates and returns the current size for each path.

## Collection property ownership and reflection

Registered collection fields participate in descriptor and presence checks without exposing arbitrary unknown properties.

## Conditional side-channel membership and caller effects

One path returns removed. The other reads TICKET_LABEL and returns issued. Both outcomes retain the earlier REMOVE read.

## Live-key WeakMap operations

WeakMap get, set, has and delete operate on live keys under explicit eligibility and storage bounds.

## Conditional weak and strong side-channel keys

The unchanged side-channel packages keep object and string keys independent. The next incomplete Express step is the call to i.toString(16) in qs.

## Number receivers and radix conversion

The qs loop builds hexadecimal strings through numeric method dispatch for all 256 entries.

## Cold loading of the heap and boxed primitives

Cold-start tests exercise the heap and boxed primitive initialization order before interpreting application code.

## Conditional overflow markers and percent encoding

The hexadecimal table completes. The independent marker and encoding checks expose the different precision of separate calls and a merged input.

## Numeric Date slots and ISO serialization

A numeric Date can reach the ISO formatter through the saved prototype method. Private identity and invalid date behavior matter even when no clock is read.

## Ordered right shift and bitwise AND

Bitwise operations used in UTF-8 encoding now preserve signed shifts, mask bounds and conversion order.

## Conditional query serialization with dates

The complete qs import reaches Express View and a conditional date or string can be serialized under a single key.

## Finite primitive choices in array joins

The same ASCII text choice now survives one call into the encoder. Swapping the expected strings returns false.

## POSIX directory and base name operations

Express View now reads both component operations. POSIX-only behavior remains explicit.

## Unicode query serialization and safe-buffer import boundary

The multibyte probe separates guarded calls from a single merged argument that changes the loop count.

## Numeric pattern and replacement protocol lookup

Numeric patterns again reach RegExp creation when their prototype chain has no matching hook.

## Guarded inheritance from Buffer.prototype

Object.create can retain a verified Buffer prototype link. Unsupported descriptors and unmodeled inherited fields stay guarded.

## First-import string matcher execution

String matching is verified by execution after cold initialization.

## Extended non-Unicode pattern characters

The nested parser can now recognize query key delimiters with an unescaped closing bracket.

## Nested safe-buffer aliases and the etag import

Both nested safe-buffer copies resolve to the same native module. Express reaches etag through send.

## Opaque Node crypto module imports

The crypto import is shared by both builtin spellings. Operations remain unresolved.

## Filesystem Stats identity and Date observations

File stats retain the wrapper prototype and the native modification Date. The etag file path can use the captured Date.

## Finite conditional array layouts in joins

The merged Unicode example proves both expected values and refutes the swapped pair. Different loop counts need distinct layouts.

## Query middleware conditions and transitive import history

Pinned query middleware makes one additional caller read feasible only for the open ticket. The module import separately reaches send.

## Ordinary array pop and query compaction

The query parser can compact a nested value using ordinary pop. Untrusted or incomplete array layouts still need validation.

## Verified stream inheritance and prototype identity

The send import can link its interpreted constructor to the original Stream prototype. No transport or event callback has run.

## Encoded nested keys in the Express middleware

A nested state field selects the caller read for both bare and encoded bracket syntax in the tested domain.

## Bounded own key enumeration of ordinary arrays

Object.keys can visit ordinary array elements during unchanged query compaction.

## Retain ordinary writes without duplicate metadata

A measured Express import used about 44 percent less space for graph nodes when ordinary properties implied both presence and order.

## Node IP address classification

Request setup reaches the HTTP request prototype after loading the Node network address predicates.

## Guarded original prototype enumeration

An unknown constructor prototype enumeration now preserves the completed sibling branch.

## Batch creation of hoisted variable bindings

Creating missing var bindings together reduces environment copying on startup. This leaves initializer evaluation and existing bindings in place.

## Fresh getters and inherited receivers

Fresh ordinary getters run with their original receiver on each read. Later spread keys are checked for current visibility after earlier getters run.

## Symbolic floor and representable endpoints

Math.floor on a finite bounded input retains a unary expression and integer bounds. A distinct operand is preserved for each random draw.

## Single-digit rendering and exact string lengths

An explicitly bounded nonnegative integer below the normalized radix yields a one-unit string expression. Safe concrete lengths add exactly even with symbolic contents.
