# P076 review

The first native run exposed an extra macOS __CF_USER_TEXT_ENCODING
entry. The isolated Node child deletes that platform addition before
loading the fixture. [First review](first-review.json) by p074_review
identified a false constructor equality on a25fea9. Root reproduced the
failure, added a distinct prototype and stopped on constructor lookup.
The preliminary full run saw the red constructor test and was terminated.
[Re-review](independent-review.json) checked d59fd5a including 18 probes.
Root replayed the changes onto b73d03e as b4f7acd and verified executable
file identity. See [validation](evidence.json) for the corrected run.
