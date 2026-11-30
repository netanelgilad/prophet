# P055 semantic review

Direct Codex implementation and independent Codex review; root owns final semantic
review, documentation, full validation and publication. P054 final candidate is
base83ce7ec. Implementation and reviewer specs are disjoint; no external worker
output is attributed to this increment. No trust or concurrency gate change.

Spec-first implementation red:4 suites,35 expected failures/1068 passes/46 historical
skips, before production changes. Independent baseline red:32 expected failures and
one passing native corpus oracle, using the exact old normalize source under a
coordinated temporary replacement and restoring the candidate byte-identically.
Supplemental externally observable conversion-effect red also preceded restoration.
The large generated tables were never a native normalization backend.

Root and reviewer inspected complete generator/helper/conversion paths. Verified
flattened decomposition closure/cycles, full composition-exclusion derivation,
stable order within nonstarter runs, unchanged class on successful composition,
Hangul and adjacent class0 pairs, UTF16/lone surrogates, and count-before-allocation.
Composition uses in-place output behind the unread input; no future input is
clobbered. Merge ordering has bounded O(n log n) work and typed scratch buffers;
local caps do not imply general allocation or VM resource safety.

Receiver conversion precedes form lookup/conversion. Invalid forms and form throws
precede unknown/oversized input stops. Candidate retains correlations, mutations,
external effects, completed siblings and already captured receiver text. Root
requested additional form-side exotic/hook guards and two-way mutation holdouts;
reviewer authored native-controlled cases. These disclosed additions are distinct
from initial holdouts. A reviewer import typo was corrected before green; it was
not a production defect. A strengthened package assertion initially expected the
pre-increment mrmime idx; completed lookup advances it past the dot. The harness
expectation was corrected, with no production change.

Independent checks cover20,034 official rows /400,680 column/form identities,
all1,112,064 scalars in all4 forms and2,048 lone surrogate units. NUL-separated
batches preserve individual normalization boundaries. Official fixture and raw data
hashes/license are pinned; regeneration is exact, corrupted same-size sources fail.
Native results are separate process oracles. Seven complete upstream files activate;
six whole residuals remain conversion/runner gaps, never blanket new skips.

The original cached é.txt request now reaches normal setup/listen/request/stream/
response and native200 body/headers on the SAME input domain. The decomposed case
checks composed FILES key plus original abs, stream argument and path. Previous
MIME state and filesystem call order assertions remain. Native fixture uses real
files and a Writable adapter, not actual network transport. Existing declared
success assumptions remain; no all-path package/security claim follows.

Implementation frozen after4 suites/1104 tests and types passed. Reviewer40-case
suite passed; final independent affected/types evidence and root full-suite/audits
precede publication. Broader symbolic length changes/store-aware induction and
custom-ignore RegExp construction remain roadmap work.
