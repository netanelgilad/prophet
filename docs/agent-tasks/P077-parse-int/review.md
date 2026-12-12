# P077 review

[Independent review](independent-review.json) by p075_review verified
fcc7447 including the survey, ordered effects and incomplete deletion.
The survey exposed a separate Cherow rounding problem in
S15.1.2.2_A7.2_T3. Native conversion and literal evaluation disagree in
the VM for 1152921504606846976. Retain the case outside the active set
until parser correction. Root replayed the work onto bcd61dd as 5477779
and verified executable identity. See [validation](evidence.json).
