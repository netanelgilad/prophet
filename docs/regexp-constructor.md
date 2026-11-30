# RegExp construction

P058 adds RegExp call/construct behavior through the generic intrinsic construct
hook. Validation/publication status is in the [task ledger](agent-tasks/README.md).
The automatic CLI inherits the same constructor. This extends construction and
syntax checking; the existing bounded Boolean matcher remains a separate domain.

## Observable order and state

Shared IsRegExp first reads the current identity-keyed Symbol.match value. An
undefined value falls back to the private instance brand; any other value uses
Boolean conversion. Actual own values beat own-absence declarations and inherited
values. Partial, cyclic, invalid or unknown chains stop explicitly. The intrinsic
prototype has a callable match capability whose execution remains unsupported;
it is not a fabricated Boolean shortcut. startsWith/includes share this operation.
The public Symbol constructor/property APIs are still incomplete.

A call may return its input when IsRegExp is true, flags are undefined and the
current constructor property equals the intrinsic. Construction always makes a
new instance. Branded inputs copy internal source/flags even with Symbol.match
false. Regexp-like unbranded inputs read source, then flags only when an override
was not supplied. The chosen newTarget prototype is read before either conversion.
Pattern conversion precedes flags conversion; both finish before invalid flags
are checked. Extra arguments evaluate but are not coerced by the constructor.

Undefined input defaults to empty text, including finite choices read from source
or flags properties. An object's conversion returning undefined still produces
ordinary text "undefined". Finite choices preserve errors, effects and correlations.
The allocated prototype is captured before conversion; completed leaves materialize
separate immutable internal source/flag records so one branch cannot overwrite
another. The uninitialized identity cannot escape to conversion callbacks.
Each new instance starts lastIndex at positive zero; aliases and later writes use
the persistent heap. Calls returning an existing instance retain its lastIndex.

Constructor/prototype identity and inherited constructor reads are modeled.
Descriptor inspection, source/flag getters, broad prototype mutation, exec/results,
public symbol dispatch, subclass/realm/Proxy and Reflect.construct remain gaps.
Existing protected test/exec mutations stay guarded. Unknown syntax diagnostics
remain unknown strings rather than copied validator text that differs from V8.

## Validation and explicit admission

The syntax backend is exact @eslint-community/regexpp4.12.2, ecmaVersion2025,
strict=false, Unicode17. Its registry/source/license/Yarn cache hashes and isolated
skip-build installation are [recorded](agent-tasks/P058-regexp-constructor/dependency-provenance.json).
The adapter uses only RegExpValidator and catches only its exported syntax-error
class. It neither invokes a native guest RegExp nor builds an AST/matching engine.
Cherow's older literal compilation remains separate and host-dependent.

Known flags use dgimsuvy without duplicates or simultaneous u/v. Invalid flags
throw guest SyntaxError even with unknown or oversized pattern text, after
conversion effects. Open valid flags or pattern strings stop analysis. A valid
pattern may construct successfully and stop only when unsupported matching is
reached; matching is still limited to the earlier flagless/ASCII-i Boolean domain.

Before entering the validator, source is limited to512 UTF-16 units, at most32
total raw '(' and '[' markers, at most one raw '(?<' prefix other than lookbehind,
and raw contiguous decimal-run values no larger than2147483647. Leading zeros are
admitted. Marker/name/decimal counts intentionally include escaped, class, literal
and name text. These conservative bounds can stop harmless patterns and are not
JavaScript grammar restrictions or exact nesting/name analyses. Length/marker
limits produce budget boundaries; name/decimal exclusions produce unsupported
boundaries. Neither is a guest SyntaxError, so catch/finally do not recover them.

The name guard prevents regexpp's recursive repeated-name branch comparison. The
decimal guard avoids a demonstrated disagreement: Node24.21.0 accepts
`a{2147483648,2147483647}` after V8 saturates bounds, whereas the validator rejects.
These controls bound local parser work; coercion, symbolic branch growth, parser
input acquisition, allocation failure and whole-program resources remain separate.
Symbol lookup also has a256-object cap and typed cycle/partial-layout stops.

## Package and evidence boundaries

The SAME unchanged sirv single:true/index.html custom-ignore scenario now passes
RegExp construction but stops at build.js107 `ctype += ';charset=utf-8'`.
Desired native /PRIVATE404 and /public fallback200 results remain original acceptance
targets. P058 keeps the inputs and exact reached frontier; it does not claim
completed request handling. Shared compound assignment is the P059 prerequisite.
A separate malformed-pattern witness produces guest SyntaxError. The original
conditional valid/invalid program reaches a legacy untyped compound-assignment
frontier; joined conditional completion remains OPEN, not proved by separate
witnesses or a frontier assertion.
No filesystem, scheduling, stream success or transport assumption was added.

Focused constructor/syntax/reviewer specs retain native controls and unknown/budget
cases. Whole upstream activation and residual candidate inventory are in task
evidence. Independent upstream audit compared22294 patterns and found42 large-count
differences; after admission,22096 comparisons and210 threshold cases agreed.
Both raw identifier tables matched all1114112 code points, including2048 surrogate
points.9000 validator stress calls completed. These scoped comparisons establish
neither full grammar/Test262 conformance nor a formal global resource guarantee.
