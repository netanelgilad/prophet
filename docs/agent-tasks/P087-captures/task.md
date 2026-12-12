# P087 — ordered capture groups

Preserve capture spans through alternatives and repetition, including
clearing captures when the next iteration does not participate. Return
explicit undefined elements for unmatched separators and enforce the
split limit between captures. See [implementation](implementation.json).

Codex p075_review implemented the matcher and split changes. Root integrated them.
Codex p075_reduce independently reviewed the result.
