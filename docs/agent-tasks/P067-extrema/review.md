# P067 review

The new package test failed on 303a7b6 and passed with the shared changes.
The [initial survey](red-candidates.json) and [implementation runs](implementation.json)
cover the language failures and subsequent checks. Root verified ordered
conversions, strict selection, signed zero ties and guarded knowledge.
A known NaN cannot justify skipping later effects. A possible NaN cannot
justify the usual bounds. Concrete choices use the same reduction.

[Independent verification](independent-review.json) covers all seven paths,
11 suites with 1,671 passing tests and 46 historical skips, pinned Node and
all 16 upstream files. Root replayed f6fc94c as c7d6173 over documentation
only. The [validation record](evidence.json) checks identical reviewed bytes
and records the failed validation attempts. The first run exited 129 after
140 suites. The second hit ETIMEDOUT in the Unicode oracle. P069 replaces
the large pipe payload with lossless runs. Validate this series together.
