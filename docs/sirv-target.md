# Second real application target: sirv

After pico's initial CLI/event integration, grow the same VM against
[`sirv` 3.0.2](https://github.com/lukeed/sirv/tree/1135207e92c40354543cbd15c763c7a61d79d432).
It serves static files through Node HTTP and includes real runtime dependencies.
Its cached/default and development modes exercise different filesystem behavior;
its original code also needs binding patterns, loops, ordinary array/string
operations, dates, regular expressions and streams. These are reusable runtime
capabilities, not a reason to add a sirv-specific model.

The complete immutable [fixture and provenance](../test/fixtures/sirv-3.0.2/PROVENANCE.md)
pin sirv plus mrmime 2.0.1, totalist 3.0.1 and @polka/url 1.0.0-next.29.
[Specs](../test/sirv-target.spec.ts) verify all published bytes and obtain native
GET, HEAD and missing-file reference behavior from pinned Node. The current
Prophet run resolves conditional exports and imports all four unchanged packages
through the assembled CLI environment. The export is the actual interpreted
factory, with no filesystem or HTTP operations during import. The real CLI
subprocess now serializes this import and its nested function definitions into
the ordinary graph. [RegExp literal values](regexp-literals.md) allocate fresh
VM state without native objects leaking from retained ASTs. Calling the public
factory with a directory evaluates two regular-expression literals and appends
 them through the shared persistent Array.push intrinsic. The default ignores
 `[].concat(opts.ignores || [])` now evaluates through the shared bounded
 Array.concat operation, and the empty result's `forEach` completes through the
 shared bounded Array.forEach operation with zero visits. Totalist's ordinary
 `for` loop then walks the directory entries through the shared bounded
 ForStatement operation, and the factory reaches sirv's ignore-filter RegExp
 `.test` inside the walk callback. Both flagless filters now run through the
 [bounded generic matcher](regexp-literals.md#bounded-regexpprototypetest-p007)
 on the unchanged filename. Header preparation reaches mrmime.lookup's
 `('' + extn).trim()` through the shared bounded String.trim intrinsic, and bounded ASCII `.toLowerCase()`; it then
 computes `idx === 5` through bounded generic UTF-16 String.lastIndexOf,
 then computes Number-domain unary `~` and selects the alternate of `!~idx`.
 Shared bounded generic UTF-16 substring now executes the already-resolved
 callee's argument `++idx` exactly once and completes unchanged mrmime lookup:
 `tmp === "hello.txt"`, `idx === 6`, result `"text/plain"`. Those completed
 activation records remain in persistent state, outside the later current
 lexical chain. Header preparation then completes `stats.size` with the
 observed byte count (16 for `site/hello.txt`) through the
 [bounded Stats.size and Stats.mtime model](node-filesystem.md#bounded-statssize-and-statsmtime-and-the-p012-r1-boundary),
 so `Content-Length` and `Last-Modified` (a bounded-Date `toUTCString` of the
 observed mtime) are set and header preparation completes. The ASCII filename
 `name.normalize()` is then the identity (bounded ASCII normalize), and
 `name.replace(/\\+/g, ...)` with no backslash in the filename is the
 identity through the bounded no-match RegExp replace, so the `FILES` key
 expression completes with the completed `toHeaders` activation (ctype
 `text/plain`, headers object) retained outside the current totalist
 callback chain. `viaCache.bind` then captures the completed FILES table
 through bounded Function.prototype.bind, and **the factory returns its
 request handler closure**: the CLI exits 0 with empty stderr and the
 completion fork's healthy leaf is the returned function value, preserving
 every directory/stat/isDirectory call/outcome identity beside the EMFILE
 readdir call/throw sibling. No package source rewrite is introduced.
 Sloppy primitive receiver boxing now invokes the bound handler, and a
 delivered GET /hello.txt request runs unchanged @polka/url parse to
 completion: the delivered request declares its absent _parsedUrl cache
 slot, and bounded generic UTF-16 indexOf answers both of parse's probes
 (-1 for "/hello.txt"), so the handler observes parse's computed pathname
 and reads req.headers['accept-encoding'] as undefined through the
 declared ordinary empty headers object (pinned Node 24.21.0 raw-dispatch
 control), skipping the disabled gzip/brotli negotiation; bounded
 ordinary-array call spread then completes extns.push(...extensions), toAssume's
 trailing-slash probe uri.charCodeAt(len) answers 116 through bounded
 charCodeAt, the candidate list builds, viaCache's cache[arr[i]] finds
 the completed FILES record, and the handler reaches send(), where the
 object spread of the file headers completes and send's for-in
 enumeration over them visits nothing (the raw dispatch carries no own
 header names), and the getHeader probes answer undefined through the
 modeled setHeader store. res.writeHead(code, headers) serializes the
 FILES record's Content-Type and Content-Length fields and completes
 (content-length is an ordinary explicit serialized field: pinned Node
 24.21.0 stores and would send the application's value verbatim and
 enforces no body-length coupling without a socket transport, which the
 projection excludes). send's
 fs.createReadStream(file, opts).pipe(res) (build.js:95) completes
 through the modeled fs.ReadStream: pipe wires data and end to res.write
 and res.end, the embedding delivers the file bytes and completes the
 response, and the inspected wire projection matches the pinned Node
 24.21.0 reference for GET /hello.txt (status 200, body "hello from
 sirv\n", content-type text/plain, content-length "16", last-modified
 from the pinned mtime). HEAD /hello.txt completes with the same
 headers and an empty body, and GET /missing falls through isNotFound
 to is404's comma sequence and completes with status 404 and an empty
 body - both matching the pinned reference through the bounded sequence
 (comma) expression resolver (P026). Stream delivery is an explicit
 embedding operation matching the model's scheduling convention; the
 'open'/fd event, option fields beyond bounded numeric start/end ranges
 and multi-chunk flows are declared gaps. Header-carrying range requests
 now complete: GET /hello.txt with bytes=2-5 answers 206, "llo ",
 content-range bytes 2-5/16, content-length "4" and accept-ranges
 bytes, matching the host-pinned reference (P030). With { etag: true }
 the unchanged handler emits the weak validator from the declared file
 stats, and a matching if-none-match request answers 304 with an empty
 body while a stale validator answers the full 200 - both matching the
 host-pinned reference (P031). Other
 header-carrying requests (accept-encoding negotiation, conditional
 timestamps), the remaining
 transport-sensitive exclusions, constructor-prototype descriptors
 (for-in inherited keys),
 DeleteExpression (for-in deletion visits), remaining deferred String
 APIs, rest parameters, the implicit arguments object, full Unicode
 casing/normalization, other bitwise operations, other Stats/Date
 metadata, bound-function name metadata and array-literal spread remain
 work.
 The retained state contains the regex
 identities. Import success is not server startup or
request coverage. Runtime models preserve querystring identity
and provide shared bounded directory enumeration, without pretending the factory
has reached those later operations. A nonempty custom ignores list would next
reach the `RegExp` constructor inside the forEach callback, which remains
separate work alongside loops.

## Compression options (P044)

The unchanged factory's `extensions.map` now completes for gzip, Brotli or both,
preserving original extensions, distinct derived arrays and filesystem-failure
siblings. Tests compare gzip-enabled missing-file and ordinary GET paths against
pinned Node; source acquisition retains exact published package bytes. P045 now executes the actual `/(br|brotli)/i` with ASCII inputs, selecting
Brotli before gzip and preserving fallback/ordinary-file behavior. Non-ASCII /i
inputs remain explicit stops. [Brotli specs](../test/sirv-brotli.spec.ts) compare
selected text-safe bytes/headers with pinned Node. Development mode now executes
shared startsWith, filesystem lookup and streaming for the
[declared scenarios](../test/sirv-dev.spec.ts), including missing-file and
outside-site fallback. These cases do not prove containment for arbitrary paths.
Shared bounded unshift now completes gzip candidate ordering. The actual handler
selects an existing .gz file with Content-Encoding:gzip, falls back to the original
when absent, and keeps the original when gzip is not accepted. Pinned Node
Writable references agree on status, headers and selected text-safe bytes;
[delivery specs](../test/sirv-gzip.spec.ts) use modeled HTTP/filesystem streaming.
This proves routing and byte preservation for the declared text-safe fixture,
not a gzip codec, arbitrary binary fidelity, network transport or all-path coverage.
See [package cases](../test/sirv-map.spec.ts).

## Percent-encoded paths (P046)

Shared decodeURI executes sirv's actual try/catch around percent-containing
pathnames. [Package specs](../test/sirv-decode-uri.spec.ts) compare pinned Node
with modeled HTTP/filesystem execution: encoded ASCII filenames resolve,
reserved slash escapes retain their spelling, percent escapes decode once, and
malformed escapes are caught while preserving the original pathname. Successful
streams are declared, with text-safe bytes and no network transport claim.

P054 replaces the lowercase stop with Unicode17 default conversion on the same
inputs. Development-mode `/%c3%a9.txt` now completes with the native200 body and
headers, normal request/stream/response completions, and decoded `/é.txt` state.
At P054, cached initialization passed mrmime and stopped at unchanged build.js:163
`name.normalize()`. P055 completes that SAME original request with shared Unicode17
normalization and normal setup/listen/request/stream/response stages. MIME state,
filesystem call order and absence of a stream before dispatch remain asserted.
The completed mrmime activation has advanced idx past the dot to the extension.
A decomposed `e\u0301.txt` fixture additionally caches under `/é.txt` while keeping
`/app/site/e\u0301.txt` in cache abs, createReadStream argument and stream path.
Native controls use actual files and a Writable adapter; they do not establish
network transport or all-path package coverage. Existing declared successful
stream assumptions remain. Custom-ignore RegExp construction is another reached
shared-language blocker.

## Incremental acceptance

1. Import the complete unchanged dependency graph through normal CommonJS
   resolution. Preserve package source identity and initialization effects;
   keep reached unsupported builtins explicit.
2. Interpret the public factory and a Node HTTP setup from a spec-defined caller.
   Keep default cache initialization and development options distinct. Reach
   waiting startup with conditional binding outcomes and current listener state.
3. Reproduce the native readable-file, HEAD and missing-file cases with declared
   environment facts, then generalize request/file choices. Preserve failures,
   unknown URLs, asynchronous reads/streaming and unfinished responses.
4. Expand event histories and filesystem/resource alternatives, asking generic
   questions about escaping exceptions and state/effects. Keep conclusions
   relative to the exact input domain and bound. Larger dependency graphs and
   consumer security policies follow the same VM architecture.

Continue pico regression coverage in parallel. Do not switch a rejection to a
successful assertion until its actual generic semantics are supported; do not
trim package code, suppress a dependency, replace stream output with invented
bytes, or equate these concrete references with all-path proofs. Track residuals
in LANG-001, CJS-001, FS-001, HTTP-008, TARGET-001 and TARGET-002 in the
[implementation backlog](implementation-gaps.md); add precise IDs if those groups
cannot describe a newly reached gap.

## Custom-ignore constructor and retained HTML frontier (P058)

Bounded shared RegExp construction now handles the custom `^/private(?:/|$)`
pattern with i. The original single:true/index.html scenarios still require full
completion: setup reaches unchanged build.js107 string `ctype += ';charset=utf-8'`.
Native /PRIVATE404 and /public fallback200 controls retain their original domains;
P058 exact-frontier assertions are progress evidence, not request-completion proof.
A separate malformed-pattern setup witness throws SyntaxError. The original
conditional valid/error program reaches the legacy compound-assignment frontier;
joined completion remains OPEN rather than established by separate witnesses. P059 compound assignment
is the shared prerequisite. Broader matcher, parser and stream/transport boundaries
remain as described in [RegExp construction](regexp-constructor.md).

## P059 custom ignore and HTML fallback

The original single:true fixture now executes the charset addition in build.js.
The [compatibility spec](../test/sirv-custom-ignore.spec.ts) checks the unchanged
factory, registration, listen, request and completion against pinned Node.
GET /PRIVATE matches the case-insensitive ignore and returns 404 with no file
stream. GET /public returns 200, reads /app/site/index.html and sends nine bytes
with the HTML charset and content length. The test also inspects the cached file entry. The pattern choice also retains valid
setup and malformed SyntaxError under their respective conditions. The two URL
checks use separate deliveries with explicit successful I/O. Combining them
and retaining an unfinished open URL branch is the next experiment.

## P060 one symbolic GET

The [single-delivery specs](../test/sirv-custom-ignore.spec.ts) use one server,
one parsed GET, the same cached HTML fixture and pinned native controls. A
finite URL choice joins normally. Projecting under the input flag recovers
the two histories. Adding a separate open-string input mode produces these
outcomes, including two unfinished leaves.

| Input mode | Parsed URL cache | Response and file effects |
| --- | --- | --- |
| /PRIVATE | /PRIVATE | 404, no file stream |
| /public | /public | 200, reads /app/site/index.html and sends the fallback body |
| Open, length greater than one | Unset | Stops at the fragment search in @polka/url |
| Open, length zero or one | Original pathname | Stops at the percent search in sirv |

Open mode includes both known strings. Neither open path opens a stream or
finishes a response. The supported paths compare status, body, content type,
length and stream/write/end/finish ordering with a pinned Node Writable adapter.
These checks assume a parsed event, successful listening, explicit stream
delivery and successful flush. They do not establish arbitrary URL behavior
or model native HTTP framing.
