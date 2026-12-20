# P214 review

Codex root independently checked 4013c6bc. Root verified all changed
file hashes after replay onto 3aaad93b5ec635296fbca279bc3c96d0d71e78c0 as 3cd36ac.

The survey adds 79 whole files including 54 newly passing ones. An additional 256 mixed assignments agree with Node. Four newly activated files differ from Node in six modes for direct eval scope and repeated property key conversion. The suite follows the pinned Test262 expectations there. The broader run also exposed a Number prototype regression tracked by P219.

[Independent evidence](independent-review.json) and [validation](evidence.json).
