# P055: Unicode17 normalization through unchanged cached sirv

Base83ce7ec11a156cf589e1ed3deae870bc31429bd6 (final P054 candidate), fast-forwarded
from initial04849a6 before P055 review. P054 publication precedes integration. Worktree:
/Users/netanelgilad/.codex/worktrees/p055-unicode-normalization/prophet;
branch agent/p055-unicode-normalization. Only root commits/pushes. Root owns docs,
provenance, audits, full validation and integration; implementation owns normalize.ts,
new unicode-normalization helper/tables, tools/generate-unicode-normalization.js,
test/unicode-normalization.spec.ts, test/string-normalize.spec.ts,
test/sirv-decode-uri.spec.ts, test/test262.spec.ts. Reviewer owns
 test/unicode-normalization-review.spec.ts. No edits to P054 worktree.

Purpose: remove the exact reached non-ASCII NFC stop at unchanged sirv build.js:163.
Preserve original é.txt /%c3%a9.txt cached scenario and its native200 control; complete
setup/listen/request/stream/response with normal completions and body/headers.
Also exercise decomposed filename cached under composed name, with the original
filesystem path retained. No source rewrite/package recognizer/native backend.
Any further blocker leaves application requirement open with precise evidence.

Implement the shared four-form Unicode17 algorithm: canonical/compatibility
recursive decomposition, stable canonical-class ordering within starter segments,
composition with exclusions/blocking, algorithmic Hangul, surrogate preservation.
Generate flattened decompositions with cycle/closure checks from verified official
UnicodeData, CCC and Full_Composition_Exclusion in DerivedNormalizationProps;
cross-check CompositionExclusions. Check pair uniqueness. Raw verified inputs:
/tmp/prophet-p055/unicode-17.0.0; manifest/license in docs/unicode-normalization.
Full original NormalizationTest.txt is vendored under test/fixtures/unicode-17.0.0.
No Unicode-version drift or runtime native normalize implementation.

Spec first. Receiver RequireObjectCoercible/ToString precede form resolution and
ToString; undefined chooses NFC. Valid forms NFC/NFD/NFKC/NFKD. Invalid concrete
form gives guest RangeError after conversion effects, before text limits/stops.
Preserve throws, finite correlated receiver/form choices, mutation, siblings,
finally and externally observable conversion order. Open text/form and existing
exotic hooks/wrappers remain honest boundaries. Do not silently discard form effects
because receiver text is unknown or large. Arrays/functions may remain shared
conversion boundaries, explicitly audited. Inspect shared conversion before reuse.

Preserve65536UTF16 input allowance. Verify recursive maximum expansion4 canonical,
18 compatibility against pinned data, including Hangul. Intermediate/output caps
262144 canonical /1179648 compatibility; count before allocating buffers. Bound
preparation, scans, copies and reordering, not just output. Avoid quadratic insertion
sorting and per-segment256 scans on empty/one-unit segments. Stable mergesort or
counting strategy with bounded O(n log n) or O(n+256) work is acceptable. Construct
output in bounded chunks without spread-argument stack hazards. State allocation
and global VM/coercion limits separately; do not imply general resource proof.

Tests: decomposition recursion, exclusions/singletons, leading nonstarters,
equal-class blocking and permitted lower-class intervening composition, Hangul
L+V/LV+T, adjacent class0 composition, compatibility expansions, descending marks,
all forms/idempotence/cross-form identities, lone surrogates, input/intermediate/
output inclusive limits and just-over-input stop with prior effects. Use actual VM
source in test/*.spec.ts; no standalone example runners. Independent pinned
Node24.21.0 controls and complete official normalization conformance column
identities through VM. Bounded NUL-separated batches may avoid cross-row interactions;
verify separator/domain and results rather than a sampled conformance claim.

Inspect all13 complete unmodified Test262 normalize files. Seven direct candidates:
form-is-not-valid-throws.js, return-abrupt-from-form.js, return-abrupt-from-this.js,
return-normalized-string.js, return-normalized-string-using-default-parameter.js,
this-is-null-throws.js, this-is-undefined-throws.js. Activate passing whole files;
record remaining symbol, array-conversion and propertyHelper includes explicitly.
Never rewrite upstream or add blanket skips.

Sources: ECMA2025 String.prototype.normalize;
https://tc39.es/ecma262/2025/multipage/text-processing.html#sec-string.prototype.normalize
Unicode17 core chapter3 section3.11 and exact UAX15 rev57:
https://www.unicode.org/reports/tr15/tr15-57.html
Latest unversioned UAX15 is not the chosen runtime's pin.

Return spec red evidence, final source hashes, commands/exit/counts/loghashes,
generator regeneration/corruption checks and honest residual gaps. Full independent
semantic review, full suite/typecheck, four gap scans and complete historicalskip
inventory before exact-candidate CI and root FF publication. No all-path or full
Node/security completion claim. Store-aware induction/length-changing arrays remain
separate roadmap work; this package blocker does not replace those requirements.
