# Unicode normalization

## Historical P015 checkpoint

Implemented by Instinct in-sandbox on the P014 head; full suite 144/4496/46skip
and typecheck green. See [specs](../../test/string-normalize.spec.ts) and
[task](../agent-tasks/P015-string-normalize/task.md).

Model only what is provable without the Unicode tables: the omitted/undefined
form is NFC, and ASCII text is closed under every normalization form, so NFC
on concrete ASCII receivers is the identity. Any explicit form, even "NFC",
stops as a typed boundary before conversion effects - a supported receiver
must never hide an unsupported explicit-form call. Non-ASCII text, including
already-composed input, stops too: composition-closure cannot be shown without
the tables. Symbolic receivers finish conversion and then stop honestly.

Receiver discipline mirrors trim: nullish is a guest TypeError (native
control), Symbol.toPrimitive absence is established before the shared ordinary
converter, array/function receivers stay guarded, and the 65,536-unit analysis
cap is an analysis limit, not a native restriction. Registration mirrors the
other modeled prototype methods; the pinned 52-name inventory becomes eleven
modeled/41 deferred, and predecessor inventories (trim's deferred list, the
p008 supported-name check) migrate with actual native/VM observations.

Measured unchanged sirv: name.normalize() on the ASCII filename is the
identity and the stop moves to String.prototype.replace in the same FILES key
expression. replace needs a RegExp subset; a bounded slice over concrete
literal patterns is the natural next capability.

## P055 current contract

The shared operation now implements all four Unicode17 forms. Receiver conversion
happens before form conversion; undefined selects NFC, invalid concrete forms
throw guest RangeError, and form effects/errors precede input-size or open-text
analysis stops. Preserve the already-converted receiver string even if form
conversion later mutates the receiver. Arrays/functions and custom symbol hooks
remain explicit unsupported conversions for both operands.

Pinned flattened decomposition tables avoid runtime recursion. Canonical-class
ordering is stable within nonstarter runs and never crosses starters. Equal-class
marks can block composition; successful composition does not update the last
uncomposed class. Hangul needs algorithmic L+V and LV+T handling, including class0
pairs. Full_Composition_Exclusion is larger than CompositionExclusions.txt; derive
and cross-check the full set rather than using the smaller file alone.

Retain the65536-unit input domain; expansion needs4x canonical and18x compatibility
intermediate/output space. Count before allocating typed buffers; stable mergesort
avoids quadratic reverse-mark behavior. Chunk string output without large argument
spreads. These local caps do not prove general VM resource safety or allocation
success. Lone surrogates remain unchanged, independently tested.

[Provenance](../unicode-normalization/README.md), [contract](../symbolic-strings.md#unicode-normalization-p055),
[primary specs](../../test/unicode-normalization.spec.ts),
[independent specs](../../test/unicode-normalization-review.spec.ts) and
[review](../agent-tasks/P055-unicode-normalization/review.md) bind these facts.
The complete20,034-row official fixture yields400,680 column/form identities.
NUL-separated batches prevent cross-row composition; all1,112,064 scalars are
also checked in all4 forms against pinned Node. This is normalization evidence,
not full JavaScript conformance or an unrestricted symbolic-string proof.

Original cached sirv Unicode dispatch now completes. Its decomposed filename
control checks the composed cache key AND original filesystem path; body-only
success would miss an accidental filename rewrite.
