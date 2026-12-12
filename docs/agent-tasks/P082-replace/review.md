# P082 review

With only replacement implemented, app:private was enabled despite an
exclusion. Comparing log.names and log.skips counts isolated the missing
leading minus read. The first corrected run exposed an exception in legacy
substr. After both fixes the concrete and symbolic package tests agree with
Node, including one shared operation sequence with a conditional argument.
[Independent review](independent-review.json) by p074_review verified
58b4dc0 including 336 replacement comparisons and three upstream surveys.
Root replayed this as 9f1c18f over c207706 with identical executable
content. See [validation](evidence.json).
