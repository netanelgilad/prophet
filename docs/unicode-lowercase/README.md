# Unicode17 default lowercase data

Official pinned UCD data was fetched on2026-11-30. sources.json records URLs,
byte counts and SHA256s of the exact generator inputs. LICENSE.txt accompanies
derived tables. Raw inputs remain in /tmp/prophet-p054/unicode-17.0.0 during
validation; the deterministic generator verifies hashes before use.

- [ECMAScript toLowerCase](https://tc39.es/ecma262/multipage/text-processing.html#sec-string.prototype.tolowercase)
- [Unicode17 default case algorithms](https://www.unicode.org/versions/Unicode17.0.0/core-spec/chapter-3/#G33992)
- [SpecialCasing17](https://www.unicode.org/Public/17.0.0/ucd/SpecialCasing.txt)

Implementation, validation and exact generated source hashes follow in P054
evidence. This file records provenance, not a completion claim.

Regenerate with `node tools/generate-unicode-lowercase.js <source-directory>
<output-file>` after downloading the four exact manifest inputs. The output file
argument is optional. All byte counts and SHA256s are verified before parsing.
The generator produces1,488 changed mappings,158 Cased ranges and464
Case_Ignorable ranges, maximum UTF-16 expansion2. Independent review regenerated
byte-identical output and rejected same-length corrupted UnicodeData before
output. Full scalar/property and actual VM UTF-16 comparisons are in
[test/unicode-lowercase-review.spec.ts](../../test/unicode-lowercase-review.spec.ts).
[Evidence](../agent-tasks/P054-unicode-lowercase/evidence.json) binds generated source,
generator, inputs, license and test hashes. Native Node is an oracle only.
