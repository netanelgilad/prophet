# Node HTTP compatibility and proof boundary

The HTTP reference runtime is **Node v24.21.0**, upstream commit
`955266bfdd854cd280dffd47548673914484e4c0`, matching the
[CommonJS oracle](../test/commonjs/README.md). The
[server spec](../test/node-http-server.spec.ts) contains the complete application:
its CommonJS module imports `node:http`, registers a request callback, starts
listening, and exports the server. The concrete reference loads that same module
and sends a real HTTP request through Node. It does not extract the application's
callback and call it directly.

Locally written compatibility and differential specs compare the modeled
surface with that independent runtime. They are not upstream Node conformance
cases, and passing them does not establish compatibility with the entire HTTP
module. No complete upstream HTTP case is currently claimed as passing in
Prophet. Real sockets belong only to isolated concrete reference execution;
symbolic exploration must not open a listening socket or send network traffic.

## Automatic bounded requests

The CLI's optional `--max-events 1` or `2` uses the generic [external-event registry](external-events.md)
to explore parsed requests on current eligible servers, or no arrival yet.
Bound two includes shorter histories and drains supported Node jobs between
normal arrivals and after the final arrival. Listener changes and newly created
servers become visible at later steps; a throw or classified stop ends its path.
Default zero retains startup behavior. The provider uses the same request
transition as embedding delivery, with fresh independent unknown string method
and URL fields by default; it does not claim HTTP parser or wire-dispatch coverage.
`createHTTPModel(events, { requestInput })` optionally accepts a zero-argument
factory returning `{ method, url, headers? }`: method/URL are VM strings and
headers are concrete lowercase-token names/string values. The factory runs
inside selected incoming delivery and applies equally to all eligible servers.
It receives no arrival ordinal; native closure counters would incorrectly mix
sibling histories. Omitting it preserves the fresh-unknown domain. The CLI
compiles its [environment declaration](cli.md#declaring-a-starting-environment)
to this factory, preserving named aliases and fresh inline symbolic leaves.
Declaration does not force arrival or bind/transport success. Direct embedding
`deliverRequest` retains its existing input and validation semantics.
[Provider specs](../test/node-http-request-input.spec.ts) cover lazy invocation,
multiple servers, fresh input identities and retained shorter histories.
Response state now has a `node.http.response` host slot in the ordinary graph.
The [pinned API](https://github.com/nodejs/node/blob/955266bfdd854cd280dffd47548673914484e4c0/doc/api/http.md#event-request)
defines request-event arguments; the [native witnesses](../test/node-incoming-events-reference.spec.ts)
exercise real GET requests, late captured state, listener removal, server receiver,
successful response, an unhandled handler throw, and both orders of two requests
that arm/fire captured state. Existing complete upstream
candidates below remain inactive: generic arrival exploration does not implement
HTTP clients, streams, address/close, finish scheduling or the common/assert harness.

## Callback delivery and persistent state

`createServer` optionally registers an actual interpreted function for `request`.
The application can also create a server without a listener and subsequently
use `server.on("request", callback)`. The server identity,
registered listeners, startup state, and request/response state must belong to
the execution context's persistent heap. Creating or changing a server on one
symbolic path must not change another path's server.

Calling `listen` and receiving a request are distinct operations. Numeric
`listen(port[, callback])` and `listen(port, "127.0.0.1"[, callback])` are modeled
for a primary process. `createHTTPModel(events, { bind })` accepts a host
transition returning null for success or the Error to emit for failure, including
a symbolic choice. Omitting this option preserves the explicitly successful-bind
domain of earlier embeddings; the CLI supplies a symbolic transition instead.
No real socket or availability probe runs inside either model.
An explicitly supplied non-undefined bind option must be callable, and its
normal result must be null or an Error value. Invalid configuration/results
stop analysis rather than silently selecting success.

With no host, the bind attempt occurs during `listen` and its outcome is retained.
The call returns normally for either environmental outcome; `server.listening`
is true only on success. A failure does not synchronously throw from `listen`.
An explicit host first defers lookup/binding, so listening stays false until
that work runs. Both forms defer notification.

An optional `nextTick` [job queue](jobs.md) schedules these transitions. A
hostless attempt appends its notification directly. Explicit `"127.0.0.1"`
appends a lookup job; when it binds, it appends a separate notification behind
already queued jobs. This follows the pinned IP-literal lookup path, not general
DNS scheduling. HTTP instances sharing the queue preserve that FIFO order.
Delivery selects the retained outcome and emits `listening` or `error`; it never
reselects an already returned hostless outcome. Invalid queue configuration,
notification before an outcome exists, and manual delivery while a queue owns
the attempt stop analysis.

Without a queue, `completeListen` remains the explicit embedding transition.
For an explicit host it combines lookup/bind and notification; that manual
mode still does not model intervening turns. [Startup specs](../test/node-http-startup.spec.ts)
and [pinned ordering observations](../test/node-startup-reference.spec.ts) cover
the automatic queue mode separately from the manual binding specs.

Error delivery uses the current error-listener registry and lexical state. With
no listener, the same Error escapes that later delivery as a throw; an ordinary
try/catch around the original `listen` call cannot catch a future event. Failure
clears the pending handle before invoking listeners, so a listener can retry.
The consumed attempt remains delivered, and a retry's new pending attempt is
preserved. A success callback from the failed attempt stays registered for a
later successful listen. Retrying before the failure notification is consumed
still stops as an unsupported overlapping schedule.

The optional listening callback is registered as a once-listener in the
same ordered registry as `server.on/once("listening", callback)`. Listening and
request callbacks execute through the shared VM invocation operation with the
server as their receiver. They receive
the **current execution context**, preserving changes to captured variables made
after registration. An event's historical snapshot is useful for inspection; it
must not rewind the context used to execute a callback.

Node implements request delivery with `server.emit("request", req, res)` in
[`_http_server.js`](https://github.com/nodejs/node/blob/955266bfdd854cd280dffd47548673914484e4c0/lib/_http_server.js#L1293).
[`EventEmitter.emit`](https://github.com/nodejs/node/blob/955266bfdd854cd280dffd47548673914484e4c0/lib/events.js#L489)
invokes ordinary listeners with the emitter as `this`. Synchronous listener
throws escape the delivery; Node does not automatically turn such a throw into
an HTTP 500 response. Promise rejection handling is a separate mechanism and
does not establish synchronous exception handling support.

[`net.Server.listen`](https://github.com/nodejs/node/blob/955266bfdd854cd280dffd47548673914484e4c0/lib/net.js#L2478)
returns the server and registers its optional callback for a later `listening`
event. The [listen specs](../test/node-http-listen.spec.ts) compare both forms
against pinned Node, including callback timing, order, receiver, and return
identity. Concrete native checks use ephemeral ports or a freshly selected
available port; symbolic exploration opens no sockets. The [bind reference
specs](../test/node-http-bind-reference.spec.ts) also occupy a port in an isolated
Node process and check handled/unhandled asynchronous failure, listening flags,
callback non-delivery and later retry. [Symbolic binding specs](../test/node-http-binding.spec.ts)
check conditional success/error, current listener state, independent attempts
and retry state without performing the real operation.

The CLI's [symbolic TCP transition](../src/node/bind.ts) creates one fresh outcome
per attempt, with an Error on the failure branch. Code, message, errno and
hostless address remain unknown; explicit host and nonzero port are retained,
and port zero omits the Error's own port field. [Transition specs](../test/node-tcp-bind.spec.ts)
protect that representation and freshness. This is an overapproximation, not
an OS error model: field relationships, address-family selection, descriptor
availability and contention between servers/attempts are not inferred.

Numeric ports must be integers from 0 to 65535, including negative zero. A bad
numeric port produces the interpreted `RangeError` / `ERR_SOCKET_BAD_PORT`.
Node registers the listening callback before validating the port: a caught
failure leaves that callback available for a later successful retry. Once a
server is bound, another `listen` instead throws `ERR_SERVER_ALREADY_LISTEN`
before registering a callback or validating its port. Those state changes and
throws retain their conditions when ports are finite symbolic choices.

Server and response objects now share the [EventEmitter model](node-events.md):
`on`/`addListener`, `once`, `removeListener`/`off`, and custom-event `emit` use
persistent listener lists. The model takes a listener snapshot when delivery
starts, removes a once registration before calling it, and stops delivery when
a callback throws. Conditional registration remains conditional when the event
is delivered; it does not turn into an unconditional callback.

Expose the corresponding `events` builtin from the same host environment:
`const http = createHTTPModel()` provides both `http.module` and
`http.eventsModule`, for loader builtins `{ http: http.module,
events: http.eventsModule }`. An existing shared emitter model can instead be
passed to `createHTTPModel(events)`. This preserves public method identities and
borrowed `EventEmitter.prototype.on.call(server, ...)` behavior. Separately
created emitter models represent separate environments, not two modules within
one modeled Node process.

Servers expose an immutable VM metadata link `hostSlots["node.http.server"]` to
their lifecycle state; the shared emitter adds `hostSlots["node.events"]` for
listener state. A pending attempt retains port, host, outcome and delivery state
in the persistent heap. These associations survive the generic JSON graph along
with callback definitions and lexical environments. They are not guest properties
or evidence that the object was initialized on every path: model-owned private
registries and the selected context still determine validity. Other private
host state, including the response-state association, remains nonportable.

The CLI registers `http` and this same `events` model, evaluates the entry, then
drains supported startup jobs on normal branches. Listening/error callbacks run
through the VM; a throwing branch retains later jobs without executing them.
The queue is exposed through the global object's `node.nextTick` host-state link.
It does not establish a general event loop or explore request callbacks. A
retained request handler is not already-analyzed future behavior, and a drained
startup queue is not process exit.

## Explicit response headers and status catalog

The [header specs](../test/node-http-headers.spec.ts) compare complete application
modules against pinned Node. The model supports direct
`writeHead(status[, reason][, headers])` for concrete numeric statuses or finite
choices, with complete ordinary data objects or primitive header sources.
String sources enumerate their own UTF-16 character positions. Header values
must resolve to supported concrete primitives or finite choices; effectful
object conversions, getters, array header forms and open symbolic text remain
gaps. This uses shared own-property enumeration and value conversion, not a
rule for the static server's source.

`writeHead` returns the response. A successful call serializes and commits its
status, reason and explicit fields, making `headersSent` true before `end`.
It does not establish that bytes have flushed. `write` and `end` reuse that committed
state; later changes to public status fields or the original header object do
not rewrite it. If no header has been committed, either operation invokes the same
modeled `writeHead` operation to create the implicit header.

Validation order follows the pinned
[`writeHead`](https://github.com/nodejs/node/blob/955266bfdd854cd280dffd47548673914484e4c0/lib/_http_server.js)
and [`_storeHeader`](https://github.com/nodejs/node/blob/955266bfdd854cd280dffd47548673914484e4c0/lib/_http_outgoing.js)
implementations. A repeated `writeHead` throws `ERR_HTTP_HEADERS_SENT` before new
argument validation. Status range failure precedes public assignments; invalid
reason/name/value failures retain the assignments already made while leaving
`headersSent` false. Body suppression from 204/304 is also retained if a later
header validation fails; an invalid reason fails before that suppression.
Recovery therefore does not mean the failed call rolled back every change.
Local comparisons cover these transitions, token/value errors, allowed Latin-1
and whitespace, coercion boundaries, overload selection, and symbolic choices.

`inspectResponse` exposes the committed `statusCode`, `statusMessage`, `headers`
and ended `body`. Its **headers are only the application's explicit serialized
fields**, using lower-case names and exact text values. They exclude automatic
Date, connection and framing fields; they are neither a complete wire-header
capture nor the public `getHeaders` API. The native oracle preserves raw field
values because a client's parser trims whitespace: a serialized single-space
value must not silently become an empty string in the model. Full ordering of
raw duplicate fields is not represented by this object projection.

This distinction exposes the real package's reversed arguments:
`writeHead(code, headers, http.STATUS_CODES[code])` selects its third string as
the header source. Intended fields such as Allow are ignored, and characters
become numeric field names. The [unchanged application specs](../test/pico-static-server-analysis.spec.ts)
now preserve that behavior for OPTIONS, POST and DELETE. Symbolic execution
also proves the absent Allow field for an explicitly delivered request event
whose method is known to be neither GET nor HEAD. That input overapproximates
request-event delivery; it does not prove every wire method reaches that event
(Node dispatches CONNECT separately). This reproduces an existing native reference observation; it is not a
claim of a novel vulnerability or complete request-path analysis.

The [status catalog](../src/node/http-status-codes.ts) contains all 63 entries
from the pinned release. [Catalog specs](../test/node-http-status-codes.spec.ts)
compare every key, value and enumeration position with native Node. Each modeled
HTTP environment owns an ordinary mutable table; aliases share it and mutations
remain in persistent state. Default reason lookup uses the original table even
if application code replaces the exported `http.STATUS_CODES` property.
Inherited values and conditional mutations follow shared lookup rules. Full
descriptor reflection, deletion and opaque symbolic computed property keys remain
shared VM gaps. Bounded conditional string/number keys now use shared lookup
dispatch and preserve their correlation with the selecting guard (P049).

## Writing a response body

The [write specs](../test/node-http-write.spec.ts) load complete application
modules and compare actual responses with pinned Node. `write(chunk)` and
`end(chunk)` accept strings and [modeled Buffers](node-buffer.md), including
finite symbolic choices and conditional byte mutations. The implementation
uses shared values, the persistent heap and host effects; it does not recognize
a particular server or its source.

The declared transport schedule is a **healthy live connection with no body
consumption between synchronous `write` calls and `end`, followed by consumption
of all queued bytes during `end`**. Buffer references remain in the persistent
queue until that boundary. For example, writing the same Buffer twice and
changing its byte before `end` changes both queued occurrences. Mutating it
after `end` leaves the consumed output unchanged. Native fixtures independently
check those observations for small live responses. Earlier, later, partial or
failed consumption is a residual scheduling gap, not a fact established by
the JavaScript program. See HTTP-003 and HOST-002 in the
[implementation-gap backlog](implementation-gaps.md).

A valid `write` creates implicit headers when needed, including an empty string
or empty Buffer write. `headersSent` is then true while `writableEnded` remains
false; header commitment does not establish successful transport. A normal
write returns an **unknown Boolean**, even for an empty payload, because socket
capacity is not declared. In Node, false requests backpressure handling rather
than rejecting the chunk. The model preserves both possible application
branches without implementing capacity accounting or a later `drain` event.
A HEAD request or status 204/304 suppresses the body after header creation and
returns concretely true, without consuming the suppressed Buffer. The optional
`rejectNonStandardBodyWrites` server mode remains unsupported.

Each string chunk is UTF-8 encoded separately, then all bytes are assembled in
order. This prevents a high surrogate in one string write from combining with
a low surrogate in another. Conversely, one multibyte character split across
Buffer writes is decoded correctly in the combined output. At `end`,
`inspectResponse(...).body` exposes decoded UTF-8 text and
`inspectResponseBytes` exposes the consumed bytes as a VM array. Both projections
are undefined before consumption. Symbolic choices retain their conditions.
An unrestricted string produces unknown text and an unknown array; known
prefixes, byte bounds, numeric element constraints and encoding relationships
are not yet retained in that overapproximation; indexing that unknown array
reports an analysis gap instead of inventing a missing byte. These projections are embedding
inspection APIs, not new methods on Node's response object.

Chunk validation follows pinned
[`write_`](https://github.com/nodejs/node/blob/955266bfdd854cd280dffd47548673914484e4c0/lib/_http_outgoing.js#L941):
`write(null)` throws interpreted TypeError / `ERR_STREAM_NULL_VALUES`;
undefined, number and Boolean chunks throw TypeError / `ERR_INVALID_ARG_TYPE`.
This precedes implicit headers, body suppression and the post-end lifecycle
check. Thus invalid primitive writes remain catchable even after `end`.
Object/function diagnostics, non-Buffer Uint8Arrays, exact general error
messages, coded-error reflection and write encoding/callback overloads remain
unsupported. A valid write after end instead requires deferred error delivery;
the model stops analysis rather than turning that asynchronous error into a
synchronous catchable throw. Encoding/callback/extra-argument guards currently
reject the broader overload before simulating its native validation order.

## Ending a response and completing delivery

Keep application-visible response state separate from captured response output:

- A new response defaults to status 200 and an undefined `statusMessage`, with `headersSent`, `writableEnded`,
  and `writableFinished` false.
- `end` returns the response. On the supported successful path it finalizes the
  implicit headers, consumes the queued body under the declared schedule, and
  marks `writableEnded` true. It preserves the committed status and output.
  Following Node's truthiness check, omitted, undefined, null, false, zero, NaN
  and empty-string payloads append nothing. Repeating one of those forms without
  a callback returns the response unchanged, including after completion. An
  empty Buffer is a valid truthy chunk. A truthy invalid primitive on an open
  response throws before headers; a truthy repeated `end` instead needs deferred
  write-after-end error delivery and remains unsupported.
- `writableFinished` becomes true only when the output has finished flushing,
  immediately before the `finish` event. An `end` call and successful completion
  of transport are distinct modeled transitions. `completeResponse` marks that
  state and then invokes the current `finish` listeners with the response as
  their receiver. A listener registered after `end` but before completion still
  runs; registering after completion does not replay the event.
- Later assignment to `statusCode` or `statusMessage` must not rewrite the
  committed status/reason. A HEAD request has no wire body even when application
  code supplies a string or Buffer to `write` or `end`. Status 204 and 304 also
  suppress a body.

These rules follow Node's
[`ServerResponse`](https://github.com/nodejs/node/blob/955266bfdd854cd280dffd47548673914484e4c0/lib/_http_server.js#L204),
[`writeHead`](https://github.com/nodejs/node/blob/955266bfdd854cd280dffd47548673914484e4c0/lib/_http_server.js#L407),
[`OutgoingMessage` getters](https://github.com/nodejs/node/blob/955266bfdd854cd280dffd47548673914484e4c0/lib/_http_outgoing.js#L877),
and [`end`/`onFinish`](https://github.com/nodejs/node/blob/955266bfdd854cd280dffd47548673914484e4c0/lib/_http_outgoing.js#L1128).
The [pinned HTTP documentation](https://github.com/nodejs/node/blob/955266bfdd854cd280dffd47548673914484e4c0/doc/api/http.md)
distinguishes `writableEnded` from `writableFinished` and documents `end`'s return
value. Local concrete checks must establish the timing for the supported live
connection rather than infer socket behavior from a detached response object.
The [lifecycle reference spec](../test/node-http-lifecycle-reference.spec.ts)
verifies that `writableFinished` is still false immediately after `end` and true
in the later finish listener for string, empty-string, and omitted payloads.
It also checks HEAD/204/304 suppression and public status mutation after output
has been committed, numeric status normalization, and UTF-8 replacement of an
unpaired surrogate. The model's inspected body is decoded UTF-8 output, not a
promise that every input JavaScript string survives encoding unchanged.

The [HTTP event specs](../test/node-http-events.spec.ts) compare complete modules
against real Node sockets for deferred finish delivery, current captured values,
listener order and removal, once registration across multiple requests, and a
finish listener throwing. The latter keeps the completed flags and committed
output while preserving writes before the throw and skipping later listeners.
Only the reference child installs an uncaught-exception observer; the analyzed
application has no invented exception handler.

## Declared environment and remaining gaps

The initial loopback proof uses an explicitly delivered successful listen completion,
then a valid request on a live connection, followed by an explicitly delivered
successful response completion. This is a bounded host schedule, not an
implementation of Node's event loop or proof over all schedules. Models preserve
the selected path, arguments, returns, throws, and persistent state through those
transitions. Rejected or unmodeled operations must not silently succeed.

The supported surface is deliberately limited to server creation with an
optional request callback, the documented numeric listen forms, the shared listener
operations above, request method/URL inspection, scoped direct `writeHead`, the
status catalog, string/Buffer writes and the documented end forms. Broader
overloads, the remaining EventEmitter APIs, request bodies/streams,
progressive header APIs, capacity/drain behavior, socket aborts and errors,
precise operating-system binding/resource outcomes, timers,
promises, and arbitrary concurrent schedules remain explicit gaps until their
semantics and independent tests are added. Distinguish a language-visible Node
error from an unsupported-analysis error. Unsupported public property access or
mutation must not fabricate state or bypass the host operation's internal state.

Node also installs its own listeners on HTTP objects. Those listeners are not
pretended to be ordinary application registrations. Public `emit` and
`listenerCount` on protected HTTP lifecycle event names report an analysis gap;
applications cannot bypass transport transitions with `res.emit("finish")`, and
listener counts must not omit Node's internal listeners. Explicit embedding
transitions deliver the modeled lifecycle events. Custom events use the shared
emitter normally. Registering other reserved host events also reports a gap:
for example, `connection` on the server and `prefinish` on the response would
otherwise be accepted without the events that Node emits on the successful
schedule. Server `error` listeners now handle modeled bind failures; response
errors, close and timeout registrations still await their host semantics.
Listener warning thresholds include known internal registrations:
the tenth application listener for `listening` or `finish` reaches the currently
unmodeled warning boundary. `req.on` remains unsupported because registering a `data`
listener also changes the readable stream's flowing state; adding a generic
event table alone would not implement that behavior.

Status handling currently accepts concrete numbers (or finite choices of them),
normalizes them with Node's integer conversion, and supports final codes
200–999. Invalid codes produce the modeled RangeError; informational completion
and nonnumeric/open symbolic status conversion remain unsupported. A repeated
listen on an already bound server is a modeled error; overlapping listen calls
while explicit-host lookup or a failed bind notification is still pending remain
unsupported. Truthy repeated
end calls, end callbacks, valid post-end writes and delivery into unresolved
lifecycle states also remain explicit gaps. Unknown output strings lose their
identity, length relationships and byte precision through UTF-8 encoding until
a more precise encoding model exists. Explicit `cork`, `uncork`, `flushHeaders`,
strict Content-Length enforcement and interleaved transport consumption remain
outside the declared body schedule. No normal-write true/false result establishes
successful eventual delivery or describes all socket states.

Header support excludes progressive `setHeader`/`appendHeader`/`getHeader`/
`getHeaders`/`removeHeader` caching, raw header arrays, duplicate case-insensitive
names, getters/descriptors, object/array value conversions and unrestricted
symbolic text. Transport-sensitive fields (`Content-Length`,
`Transfer-Encoding`, `Connection`, `Keep-Alive`, `Trailer`, `Expect`, and
`Content-Disposition`) stop analysis until their framing, encoding and state
effects are modeled. Automatic Date and connection/framing output, lenient
validation, unique-header options and complete raw wire serialization remain
outside the inspected projection. The model does not establish the absence of
automatic fields from the actual wire. General public status-message coercion,
informational responses and richer status inputs remain incomplete.

The model exposes selected field values without claiming complete prototypes or
descriptors. `hasOwnProperty` inspection of its server, response, and function
objects reports an analysis gap rather than confusing inherited accessors with
own data properties. Async and generator function kinds likewise report generic
VM analysis gaps, even without `await`/`yield`, instead of becoming ordinary
synchronous callbacks. These guards must be replaced as the relevant semantics
are implemented; they do not establish language or host conformance.

Listen currently accepts concrete numeric ports and finite choices of them;
unbounded symbolic numbers, string ports, absent ports, options objects, other
hosts, backlog overloads, closing/relistening, and cluster workers remain gaps.
Node's backlog normalization can coerce a callback to a number. The supported
ordinary function conversion produces NaN without effects; overridden
`valueOf`/`toString` methods report an explicit gap instead of dropping arbitrary
conversion effects. Inherited normalized listen options on `Object.prototype`
also report a gap rather than silently using the model's default bind behavior.

The embedding API supplies `completeListen`, `deliverRequest`, and
`completeResponse` transitions. Bind attempts are traced as `http.server.bind`;
notifications use `http.server.listening` or `http.server.error`. Queue mode
additionally traces `http.server.lookup` and `http.server.notify`. Request/response
delivery uses `http.server.request` and `http.response.finish`; the request name deliberately
does not denote Node's outgoing-client `http.request` call. These transitions
dispatch through the shared listener machinery rather than keeping a separate
single-callback path.

## Complete upstream cases reviewed

Keep each upstream case complete and unmodified when activating it. The following
cases at the pinned revision contain relevant assertions but currently require
additional capabilities:

- [`test-http-listening.js`](https://github.com/nodejs/node/blob/955266bfdd854cd280dffd47548673914484e4c0/test/parallel/test-http-listening.js)
  now has supported listener-free creation, omitted-host listening, and arrows,
  but still needs `server.close` and the upstream common/assert
  harness. Its small size does not make its full dependencies currently modeled.
- [`test-net-listen-invalid-port.js`](https://github.com/nodejs/node/blob/955266bfdd854cd280dffd47548673914484e4c0/test/parallel/test-net-listen-invalid-port.js)
  includes numeric port errors, but its complete source also needs a `net` model,
  options objects, address inspection, closing, further language support, and
  the upstream common/assert harness.
- [`test-net-server-call-listen-multiple-times.js`](https://github.com/nodejs/node/blob/955266bfdd854cd280dffd47548673914484e4c0/test/parallel/test-net-server-call-listen-multiple-times.js)
  still needs a `net` model, general asynchronous scheduling and close/relisten
  behavior. HTTP's explicitly delivered bind-error transition and retry specs
  do not implement this complete network/scheduler surface.
  The separate `test-net-listen-twice.js` uses cluster workers, a different
  environment from this primary-process model.
- [`test-net-eaddrinuse.js`](https://github.com/nodejs/node/blob/955266bfdd854cd280dffd47548673914484e4c0/test/parallel/test-net-eaddrinuse.js)
  requires two servers sharing actual port occupancy, `net`, address inspection,
  close, error-message `includes`, asynchronous delivery and common/assert.
  Independent symbolic bind choices do not establish its EADDRINUSE correlation.
- [`test-net-listen-error.js`](https://github.com/nodejs/node/blob/955266bfdd854cd280dffd47548673914484e4c0/test/parallel/test-net-listen-error.js)
  exercises port 1 on `1.1.1.1`, with an error listener added after `listen`.
  It still needs `net`, the common harness, broader hosts and a declared
  platform/permission/address domain yielding EACCES or EADDRNOTAVAIL.
- [`test-net-better-error-messages-listen.js`](https://github.com/nodejs/node/blob/955266bfdd854cd280dffd47548673914484e4c0/test/parallel/test-net-better-error-messages-listen.js)
  checks that failure's address, port and syscall. Its `net`, common/assert,
  non-loopback host and platform-dependent binding prerequisites remain open;
  the local HTTP differential fixtures do not activate this complete file.
- [`test-http-head-response-has-no-body-end-implicit-headers.js`](https://github.com/nodejs/node/blob/955266bfdd854cd280dffd47548673914484e4c0/test/parallel/test-http-head-response-has-no-body-end-implicit-headers.js)
  still needs server address inspection, the HTTP client,
  response stream events/resume, server closing, and the common harness.
- [`test-http-outgoing-finish-writable.js`](https://github.com/nodejs/node/blob/955266bfdd854cd280dffd47548673914484e4c0/test/parallel/test-http-outgoing-finish-writable.js)
  covers both server and client writable state and additionally requires HTTP
  client requests, closing, and the common/assert harness.
- [`test-http-outgoing-writableFinished.js`](https://github.com/nodejs/node/blob/955266bfdd854cd280dffd47548673914484e4c0/test/parallel/test-http-outgoing-writableFinished.js)
  includes successful transport and three failing-flush scenarios. Complete
  execution needs custom Duplex streams, socket injection, write callbacks, finish/error/
  close events, end callbacks, `setImmediate`, and the common/assert harness.
  Keeping only its first scenario would not count as activating this case.
- [`test-http-outgoing-finish.js`](https://github.com/nodejs/node/blob/955266bfdd854cd280dffd47548673914484e4c0/test/parallel/test-http-outgoing-finish.js)
  tests backpressure and callback/event ordering with Buffer writes, loops,
  request streams, an HTTP client, and `process.nextTick`. Scoped Buffer writes
  do not supply the capacity/drain behavior, callbacks or harness it requires.
- [`test-http-response-writehead-returns-this.js`](https://github.com/nodejs/node/blob/955266bfdd854cd280dffd47548673914484e4c0/test/parallel/test-http-response-writehead-returns-this.js)
  is a small complete case for chaining `writeHead(...).end(...)` and receiving
  the supplied header/body. It still needs the common/assert harness,
  `http.get`, `server.address`/`close`, readable data/end events, array `push`,
  and `Buffer.concat`. Local chaining assertions do not activate that file.
- [`test-http-write-head.js`](https://github.com/nodejs/node/blob/955266bfdd854cd280dffd47548673914484e4c0/test/parallel/test-http-write-head.js)
  combines direct writes with progressive `setHeader`, invalid values and raw
  header arrays, duplicate-write failures, an unknown status reason, client
  requests, header inspection and stream completion. Its companion
  [`test-http-write-head-2.js`](https://github.com/nodejs/node/blob/955266bfdd854cd280dffd47548673914484e4c0/test/parallel/test-http-write-head-2.js)
  requires raw-array writes with and without cached headers, malformed array
  lengths and a three-argument overload. All scenarios and client/harness
  dependencies must run before either complete file counts as passing.
- [`test-http-write-head-after-set-header.js`](https://github.com/nodejs/node/blob/955266bfdd854cd280dffd47548673914484e4c0/test/parallel/test-http-write-head-after-set-header.js)
  compares repeated raw headers with/without a progressive cache across two
  requests. Its common/countdown/assert harness, destructured imports, request
  client, string `includes`, raw-header inspection and closing remain required.
- [`test-http-status-reason-invalid-chars.js`](https://github.com/nodejs/node/blob/955266bfdd854cd280dffd47548673914484e4c0/test/parallel/test-http-status-reason-invalid-chars.js)
  checks explicit and assigned invalid status messages, recovery before end,
  and absence of injected headers. It still needs regex-based assertion
  matching, common/countdown, HTTP client/address/close and complete delivery.
- [`test-http-status-code.js`](https://github.com/nodejs/node/blob/955266bfdd854cd280dffd47548673914484e4c0/test/parallel/test-http-status-code.js)
  and [`test-http-status-message.js`](https://github.com/nodejs/node/blob/955266bfdd854cd280dffd47548673914484e4c0/test/parallel/test-http-status-message.js)
  were also reviewed whole. They need their common/countdown/assert harnesses,
  HTTP client or raw net/stream behavior, address inspection, closing and Buffer
  APIs. Comparing the complete exported status catalog independently does not
  establish those end-to-end protocol cases.

The following whole body-write cases were additionally reviewed at the same
pinned revision. All remain inactive; local differential specs are separate
evidence, not trimmed replacements for these files.

| Complete upstream case | Relevant behavior and remaining dependencies |
| --- | --- |
| [`test-http-outgoing-write-types.js`](https://github.com/nodejs/node/blob/955266bfdd854cd280dffd47548673914484e4c0/test/parallel/test-http-outgoing-write-types.js) | Invalid array plus valid string, Uint8Array and Buffer writes. Needs object diagnostics, public Uint8Array/Buffer construction, string repeat, HTTP client, address/close and common/assert. |
| [`test-http-res-write-end-dont-take-array.js`](https://github.com/nodejs/node/blob/955266bfdd854cd280dffd47548673914484e4c0/test/parallel/test-http-res-write-end-dont-take-array.js) | String/Buffer writes and ends, array rejections, and two requests. Needs object diagnostics, Buffer.from, client/readable-stream delivery, address/close and common/assert. |
| [`test-http-outgoing-end-types.js`](https://github.com/nodejs/node/blob/955266bfdd854cd280dffd47548673914484e4c0/test/parallel/test-http-outgoing-end-types.js) | Array rejection by end. Needs object diagnostics, HTTP client, address/close and common/assert. |
| [`test-http-write-empty-string.js`](https://github.com/nodejs/node/blob/955266bfdd854cd280dffd47548673914484e4c0/test/parallel/test-http-write-empty-string.js) | Empty writes between nonempty chunks preserve output order. Needs HTTP client, stream encoding/data/end events, address/close and common/assert. |
| [`test-http-zero-length-write.js`](https://github.com/nodejs/node/blob/955266bfdd854cd280dffd47548673914484e4c0/test/parallel/test-http-zero-length-write.js) | Empty chunks through old-style piped request/response streams. Needs streams/pipe, timers, array shift, HTTP client, process exit events and common/assert. |
| [`test-http-zerolengthbuffer.js`](https://github.com/nodejs/node/blob/955266bfdd854cd280dffd47548673914484e4c0/test/parallel/test-http-zerolengthbuffer.js) | Empty Buffer with explicit Content-Length. Needs Buffer.alloc, framing headers, client/data/end delivery, address/close and common. |
| [`test-http-head-response-has-no-body.js`](https://github.com/nodejs/node/blob/955266bfdd854cd280dffd47548673914484e4c0/test/parallel/test-http-head-response-has-no-body.js) | HEAD must omit even the chunked terminator. Needs complete wire framing, HTTP client/readable-stream delivery, address/close and common. |
| [`test-http-head-throw-on-response-body-write.js`](https://github.com/nodejs/node/blob/955266bfdd854cd280dffd47548673914484e4c0/test/parallel/test-http-head-throw-on-response-body-write.js) | Default and explicit rejectNonStandardBodyWrites modes, including rejection at 204. Needs createServer options, body-not-allowed errors, HTTP client/readable-stream delivery, address/close and common/assert. |
| [`test-http-outgoing-buffer.js`](https://github.com/nodejs/node/blob/955266bfdd854cd280dffd47548673914484e4c0/test/parallel/test-http-outgoing-buffer.js) | Detached OutgoingMessage buffering reaches its high-water mark. Needs that constructor and internals, loops, stream capacity APIs and common/assert. |
| [`test-http-outgoing-end-multiple.js`](https://github.com/nodejs/node/blob/955266bfdd854cd280dffd47548673914484e4c0/test/parallel/test-http-outgoing-end-multiple.js) | Repeated end callbacks before/after finish, cork state and deferred errors. Needs callback/error scheduling, writableCorked, HTTP client, address/close and common/assert. |
| [`test-http-server-write-after-end.js`](https://github.com/nodejs/node/blob/955266bfdd854cd280dffd47548673914484e4c0/test/parallel/test-http-server-write-after-end.js) | A later write reports its error to a callback after completion. Needs setImmediate, deferred errors/callbacks, HTTP client, address/close and common. |

Local specs cover the supported behavior while these dependencies are missing;
they do not replace the complete upstream cases. Express is a later consumer of
the shared VM and modeled Node interfaces, evaluated as ordinary library source,
without an Express-specific replacement.


## Instinct integration: stored headers and parsed header inputs

P023/P024 add a raw `setHeader` store and bounded `getHeader`, `hasHeader`,
`getHeaderNames`, `getHeaders` and `removeHeader`. Validation preserves ordinary
conversion effects; incremental `writeHead` store updates survive later failure.
The explicit wire projection includes Content-Length but does not model socket
framing or body-length enforcement. Other documented transport-sensitive
exclusions remain. See the [reviewed header notes](wiki/response-headers.md).

Embedding-delivered incoming headers are already parsed facts: lowercase HTTP
token names with concrete string values. Mixed-case names and nonstring values
are rejected instead of disappearing from lookup. Raw parsing, duplicate-header
combination, default transport headers and open symbolic header text remain
HTTP-008 work. Symbolic method/URL facts do not establish any unstated headers.
The shared runtime's event horizon and explicit stream delivery remain visible;
these additions do not turn preserved listeners into analyzed future execution.

## HTTP methods and Express Route import

The http and node:http aliases share the same writable METHODS array within a launch. The pinned list includes QUERY. Catalog compatibility is checked against Node and the public test-http-methods.js source. Parser and server acceptance tests remain separate candidates, including test-http-request-methods.js and test-http-server-method.query.js.

## Application properties on parsed requests

The [native request comparison](../test/node-http-server.spec.ts) checks the public property surface of a fresh default HTTP server request against the extension rule. The request can hold ordinary application data with ASCII alphanumeric names starting with a letter, excluding the pinned reserved names. Declared fields retain their existing models. Missing stream APIs produce a path-local unsupported result. In the [Express comparison](../test/debug-import.spec.ts), Route.dispatch writes its route onto the actual request and the handler reads the same identity. The comparison checks calls to end on one parsed arrival, without establishing wire output.

## Client invocation boundary

The Node CLI recognizes `http.get`, `http.request`, `https.get` and
`https.request` through bare and prefixed imports. Aliases preserve identity.
The same call trace used for other host operations retains the caller,
evaluated arguments, receiver, heap and conditions. An argument that throws
prevents the call. Merely importing or reading the function does not invoke it.

Each invocation currently stops before processing the overload or validating
the URL. The call has no modeled return or guest throw. Neither an attempted
connection nor delivery, callback execution or a subsequent effect is proven.
Unknown arguments remain unknown. The [query example](real-world-target.md#query-controlled-https-invocation)
and `test/cli-imports.spec.ts` exercise this distinction with no network traffic.

## IncomingMessage identity and inherited property checks

The HTTP module exposes IncomingMessage identity. Proven extension misses resume at the current Object.prototype. Hidden stream members and changed native chains remain uncertain.

## Response prototype identity and protected message chains

Delivered requests and responses have distinct public constructor identities. Installing event methods preserves them. Only proven extension misses can continue through a hidden native prefix.

## Stream inherited lookup through verified data keys

Stream extension reads and membership checks continue past proven missing native keys. Observed native properties and unresolved changes keep their previous guards.

## EventEmitter prototype name order

The protected EventEmitter prototype now exposes the ordered 19 own string names from pinned Node when the underlying storage remains intact.

## Protected EventEmitter descriptors and method identity

Public data descriptors include the nonenumerable constructor, initial state fields and aliased methods. Opaque native operations retain their uncertainty when copied.

## First borrowed listener registration on functions

A first borrowed on or addListener call can initialize verified ordinary function fields. The model stores the listener on a fresh null-prototype table, updates the count and returns the same function. Delivery is a separate operation.

## Preserve the emitter initialization diagnostic

A receiver attached in a later execution state or in another model cannot be used to emit in an earlier state. The unsupported error retains the original diagnostic.

## Cycle checks on protected HTTP message prototypes

The prototype cycle check recognizes verified HTTP request and response prototype prefixes. Property lookup, mutation and invocation retain their own separate restrictions.

## Inherited apply for HTTP server setup

The modeled createServer and server.listen operations resolve inherited apply. Unsupported receiver and startup states preserve completed alternatives. This adds no new socket or response method behavior.

## Response link to the arriving request

A newly delivered ServerResponse holds its own request link. Later reassignment leaves earlier snapshots and the original method used for HEAD suppression intact. Inherited write restrictions and unknown storage are checked before delivery.
