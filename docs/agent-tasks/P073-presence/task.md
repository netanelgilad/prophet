# P073 conditional presence and version comparison

Codex p073_presence owns CLI parsing and initial process state. Root owns
the comparison of two releases on the same declared conditions. Codex
p073_review checks the resulting VM projection and package provenance.
A present empty string, an explicitly absent key and an undeclared key
must remain distinct. Keep the same guard across names and repeated reads.
