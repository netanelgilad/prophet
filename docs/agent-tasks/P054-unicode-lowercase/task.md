# P054: Unicode default lowercase through unchanged sirv

Base4ec3987ed3ba2fd5d47e4bc9c3f83b58746d72f5; branch agent/p054-unicode-lowercase.
Worktree:/Users/netanelgilad/.codex/worktrees/p054-unicode-lowercase/prophet. P053 publication precedes
this integration. Root owns docs/evidence/publication, implementation agent owns
shared string source/generated tables/generator and primary/migrated specs,
reviewer owns a separate independent Unicode review spec. No worker commits/pushes.

Purpose: remove the reached non-ASCII toLowerCase boundary in unchanged pinned
sirv3.0.2/mrmime2.0.1 cached factory and development request dispatch. Retain all
symbolic/mutable-state proofs as regression evidence. No package-specific model,
source rewrite, native target execution inside the VM or security policy.

Inspect src/string/toLowerCase.ts, test/string-lowercase.spec.ts,
test/sirv-decode-uri.spec.ts, existing P009 evidence and current roadmap. Spec first:
replace supported Unicode rejection specs with actual behavior, preserving their
coercion effects, conditional inputs, completion ordering and original domains.
Open symbolic text/exotic receiver conversion remain explicit existing boundaries.

Pinned Node24.21.0 reports Unicode17.0 and ICU78.3. Root downloaded the official
Unicode17.0.0 UnicodeData.txt, SpecialCasing.txt, DerivedCoreProperties.txt and
Unicode license to /tmp/prophet-p054/unicode-17.0.0 with manifest.json SHA256s.
Use those exact bytes, verify them. Do not use installed Unicode12 data or runtime
native toLowerCase/locale casing/property regexp as the implementation. Generate
deterministic lower mappings plus Cased/Case_Ignorable ranges from the pinned data;
check UnicodeData15-field parsing, unconditional special-case overrides and
nonlocale conditional Final_Sigma. Treat unexpected nonlocale conditions as a
generator failure rather than silently ignoring them. Include generator/provenance
and full accompanying license. Suggested generator tools/generate-unicode-lowercase.js
reads a provided source directory and verifies pinned hashes; generated source
belongs under src/string/. Do not modify primary untracked scripts/website files.

Preserve RequireObjectCoercible/ToString and current effect order. Iterate UTF-16
as code points, preserving lone surrogates. Apply simple and full unconditional
mappings, expansions (notably U+0130), and Final_Sigma based on ORIGINAL input.
Use bounded linear forward/backward context passes and efficient property lookup;
do not scan the remaining string once per sigma. Case_Ignorable takes precedence
over Cased in context scans (U+0345 belongs to both). Language-specific Turkish/
Azeri/Lithuanian tailoring is not part of locale-insensitive toLowerCase.

Keep the65536 UTF-16 input cap checked before allocation/scanning. Bound output
before output allocation/join; prefer131072 units to admit the pinned maximum
expansion over the full original input allowance, and verify that mapping bound.
Retain effects before budget stops and sibling completions. Account for arrays,
lookup/preparation work and coercion/branch limits honestly; no global budget claim.

Activate whole unmodified Test262 files under built-ins/String/prototype/toLowerCase:
Final_Sigma_U180E.js, special_casing.js, special_casing_conditional.js,
supplementary_plane.js. Existing runner suffices; do not rewrite upstream files.
Audit other inactive lowercase files and preserve residual reasons.

Tests: BMP/astral/unassigned/identity/lone-surrogate cases; expansions; sigma with
cased/uncased, combining marks, punctuation, U+0345, U+180E, astral context and
long case-ignorable runs; conversion throw/mutation/order and finite symbolic
choices; input/output limits and preserved reached state. Independent pinned Node
controls should check generated mapping/property data broadly, plus contextual
cases. Exercise interpreted source/VM path, not merely generator output. Preserve
old ASCII behavior and no native backend. Use normal test/*.spec.ts and Jest only.

Replace BOTH sirv Unicode stop scenarios with actual observed native-compatible
outcomes through unchanged cached setup and dev request. Retain malformed decode
and all existing failure/sibling cases. If another true shared blocker appears,
report it with precise evidence; don't narrow scenario or claim completed dispatch.

Sources: ECMAScript String.prototype.toLowerCase and Unicode17 Chapter3 section3.13
require locale-insensitive full default case conversion. URLs and source hashes
are in task provenance. Full semantic review, affected specs, full suite/typecheck,
four gap scans and complete skipped-file reconciliation before exact-head CI and
root fast-forward master publication.
