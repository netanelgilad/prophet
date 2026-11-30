# Planned RegExp constructor follow-up (not implemented by P056)

The reached unchanged sirv path calls new RegExp(x,'i') for custom ignores. P056
fixes ordinary invalid-constructor exceptions and adds generic intrinsic dispatch;
its hook is initially an embedding/test capability, not RegExp support.

Next implement shared IsRegExp, call identity versus construction/cloning,
pattern/flags conversion order and generic prototype allocation using the hook.
Reuse existing VM regexp brand/source/flags/lastIndex and the bounded NFA matcher.
Valid unsupported matching syntax may construct, then stop when executed. Invalid
syntax must produce a guest SyntaxError only when validation establishes it;
parser domain/resource rejection cannot be translated to a guest error.

Read-only provenance research found @eslint-community/regexpp4.12.2 with
Unicode17 identifier tables. It has zero dependencies. Official release:
https://github.com/eslint-community/regexpp/releases/tag/v4.12.2
Git head11f93e01a21638fc2b95dfcd750ff1385ed9c5f1. Verified registry tarball SHA256:
b5cb22e604ad47f511e96b7aa57910995994f3e48744fbc507018da9efae0f12.
Local artifact and complete file hashes: /tmp/prophet-p056-scope/provenance.json.
No dependency was installed for P056. Newer4.12.3/4.12.4 tables useUnicode18, so
latest-by-default would change the chosen runtime's grammar. Before adoption,
retain license/source provenance and validate exact flags/pattern APIs against
pinned Node and complete upstream cases; do not use native target matching.

4.12.2 has recursive duplicate-name branch comparisons (BranchID.separatedFrom).
Length/depth caps alone do not establish acceptable worst-case work. Guard
potentially repeated named groups BEFORE invoking that validator, or audit a
compatible fix separately. That remains outstanding grammar coverage. Cherow's
current literal validator delegates to native RegExp and lacks d/v grammar;
its errors cannot serve as this independent constructor validator. The limited
matcher parser also conflates malformed and unsupported grammar.

Construction needs current constructor/prototype and Symbol.match observations,
not branding alone: absent/false/true custom hooks can change IsRegExp and which
source/flags/constructor properties are read. Preserve dynamic effects/throws and
finite choices. Model known intrinsic facts or stop at actual unknown metadata;
never infer that all unmodeled symbols are absent. Keep unknown error diagnostics
honest where V8 text is not modeled. Existing property/descriptor/symbol-constructor
limits remain explicit; avoid silently exposing mutable nonwritable metadata.

Package acceptance: unchanged single:true sirv with a custom case-insensitive
ignore. Ignored missing route must avoid SPA fallback; an unignored missing route
must serve the fallback. Include malformed-pattern setup error and symbolic normal/
error siblings, preserving request/source identity and original domains. Existing
Unicode/decode/default-ignore/Brotli/dev scenarios remain regressions. General
syntax validation/construction is not broader matcher or transport coverage.
