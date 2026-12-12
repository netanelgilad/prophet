# P082 string operations behind namespace exclusion

Codex p075_review implemented ordered substitutions
([evidence](implementation.json), [before](red-candidates.json),
[after](candidates.json)) and Annex B substr
([evidence](substr/implementation.json), [survey](substr/candidates.json)).
Root caught an incorrect enabled result in the unchanged package and
implemented [primitive indexed reads](../../../test/string-indexed-read.spec.ts).
Codex p074_filter searched for [locked index controls](index/evidence.json).
A negative namespace must take priority over a wildcard inclusion.
