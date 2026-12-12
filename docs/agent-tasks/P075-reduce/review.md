# P075 review

[Independent review](independent-review.json) by Codex p075_review
covers merged 5d818bf, six additional projections, a shared budget
control and locked corpus verification. Root replayed it as a365a3d on
763d5fd and checked executable file identity. The first full run saw
an unexpected uppercase body with a newline in the zero-port native
HTTP oracle and later exited 129. All 28 listen tests passed on rerun.
The cause remains unconfirmed. No timeout or expectation changed.
See [validation](evidence.json) for the fresh full run.
