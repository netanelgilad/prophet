# P269 review

Codex uppercase_review independently checked d9fc27ad. Root verified all changed
file hashes after replay onto 3c1d72e3d070bb58825221d79d28840e4274900c as 21ce0ce.

After two review rounds the independent reviewer ran 298 tests in 12 suites including nine extra controls and typecheck. The correction guards read-only inherited req, unbacked presence, fake attribute maps and raw accessor metadata. Reassigning req does not rewrite the method recorded for body suppression.

[Independent evidence](independent-review.json) and [validation](evidence.json).
