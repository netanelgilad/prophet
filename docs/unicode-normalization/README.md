# Unicode17 normalization provenance

The chosen runtime is Node24.21.0 (Unicode17.0, ICU78.3). Official raw Unicode17
inputs were acquired on2026-11-30; sources.json pins URL, byte count and SHA256.
LICENSE.txt is the complete accompanying Unicode license. UnicodeData matches
P054's pinned input; normalization properties, composition exclusions and the
complete unmodified conformance corpus are independently versioned here.

The corpus is checked in at test/fixtures/unicode-17.0.0/NormalizationTest.txt.
Generator source inputs remain in /tmp/prophet-p055/unicode-17.0.0 during local
validation and may be reacquired from the exact manifest URLs. No generator or
production operation may use native normalize as its implementation.

Normative references:

- [ECMAScript2025 normalize](https://tc39.es/ecma262/2025/multipage/text-processing.html#sec-string.prototype.normalize)
- [Unicode17 core chapter3](https://www.unicode.org/versions/Unicode17.0.0/core-spec/chapter-3/)
- [UAX15 revision57 for Unicode17](https://www.unicode.org/reports/tr15/tr15-57.html)

The unversioned latest UAX15 is not this runtime's pin. Generated table metadata,
regeneration checks and final semantic/validation evidence will be recorded in
[P055](../agent-tasks/P055-unicode-normalization/task.md). This provenance record
is not a normalization or package-completion claim.

Regenerate with `node tools/generate-unicode-normalization.js <source-directory>
[output-file]`. All five inputs must match the manifest, including license and
conformance corpus. Output contains2081 canonical and5914 compatibility flattened
mappings,968 nonzero combining classes and961 composition pairs;1120 full
composition exclusions are independently derived and checked. Maximum recursive
UTF16 expansions are4 canonical and18 compatibility. Cycle, unresolved mapping,
range and pair-uniqueness checks fail rather than silently accepting new semantics.
Independent regeneration is byte-identical; same-size input corruption is rejected
before output. The production helper uses these tables, never native normalize.
