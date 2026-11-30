# Unicode default lowercase

## Historical P009 checkpoint

Independent Astra/high accepts corrected P009 source c52c3f4. [Publication review](../agent-tasks/P009-ascii-lowercase/publication-review.md) records the stale checkpoint and evidence-label corrections; exact-head publication gates are tracked in the draft PR/Atlas.
[Evidence](../agent-tasks/P009-ascii-lowercase/evidence.json) binds exact frozen
source, commands, logs and hashes; tests do not confer model trust.

Use RequireObjectCoercible then interpreted ordinary ToString with `bindNormal`
and `withValue`. Conversion may mutate prototypes, throw or fork; a casing stop
must retain its current context and completed siblings. A captured intrinsic is
still callable after its prototype property is replaced. P008's conservative
symbol/exotic guards and metadata patterns suffice without representation changes.

ASCII subset mapping is A–Z to a–z with other ASCII preserved. Reject all
non-ASCII, even text native lowercase leaves unchanged: Unicode context and
expansion prevent extending an ASCII rule by intuition. Open strings/numbers
and legacy chunks remain typed unknown-analysis boundaries after conversion.
Cap converted input before admission scan or output preparation; 65,536 units
bounds two linear scans, output entries and join length, not arbitrary coercion
or branch/prototype/parser/CLI resources. Keep successful allocation explicit.

Whole Test262 files may hit metadata guards even if their nominal assertion is
supported: A11 calls direct function hasOwnProperty, while local borrowed
Object.prototype.hasOwnProperty controls work. Remove an incompatible selection
whole with its failed log and blocker, never trim source or broaden inherited
function metadata casually. Check Jest discovery early; helpers never test.ts.

The unchanged mrmime assignment now finishes and retains tmp before lastIndexOf.
[Sirv specs](../../test/sirv-target.spec.ts) verify actual CLI graph, frames and
both enumeration/EMFILE histories; factory/header/server/request completion is
still not reached. Update predecessor checkpoints only when demonstrably obsolete,
retaining replacement/native controls. Freeze once, run full suite under 900s,
then record evidence separately and stop for independent review.

Sources: [ECMAScript](https://tc39.es/ecma262/multipage/text-processing.html#sec-string.prototype.tolowercase),
[algorithm](../../src/string/toLowerCase.ts), [specs](../../test/string-lowercase.spec.ts),
[boundaries](../symbolic-strings.md#bounded-ascii-stringprototypetolowercase-p009).


P009 self-correction: the first full frozen run exposed a stale native-discovered
P008 supported-name list. Searching literal lowercase checkpoints alone misses
parameterized inventories. Scan supported/deferred lists in prior correction
specs before freezing. The exact authorized correction retains native discovery
and every other guard while asserting actual supported lowercase behavior.
No production change was needed; a second checkpoint/full run was required and
both source-bound logs remain in evidence. Do not call the first run green or
attribute this self-correction to independent review.

## P054 current contract

Unicode17 tables now replace the historical ASCII-only rule. Never infer that
identity lowercase means a character is safe to skip: contextual sigma uses
original-input Cased and Case_Ignorable properties, and ignorable wins when both
apply. Two direction passes make long combining runs linear. Full mapping can
expand one UTF-16 unit to two; size output before allocating it. Preserve lone
surrogates and conversion effects. The algorithm remains bounded concrete/finite
choice execution, not general open-string inference.

[Data provenance and generator](../unicode-lowercase/README.md),
[contract](../symbolic-strings.md#unicode-default-stringprototypetolowercase-p054),
[review](../agent-tasks/P054-unicode-lowercase/review.md) and executable specs bind
these facts. Independent verification compares every scalar and lone surrogate to
pinned Node and regenerates tables byte-identically. A same-length source
corruption must fail SHA verification before output. Incorrect native expectations
are harness defects, not evidence of a VM defect. Compact failed-completion
assertions avoid Jest exhausting memory while rendering an enormous graph.

Unchanged sirv development Unicode requests complete. Cached setup only advances
to normalize at build.js:163; preserve its original desired-completion red and
native200 control. A passing frontier observation does not satisfy that target.
