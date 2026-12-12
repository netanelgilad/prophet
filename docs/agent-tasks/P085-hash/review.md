# P085 review

[Codex p075_reduce](independent-review.json) verified a08e3a9 with
3,613 focused passes, five extra controls and both archive checks.
Root replayed onto ae4f502 as 42ff6e8 and verified source and test identity.
See [repository validation](evidence.json).

[Native observations](native.json) disagree on nine active variants.
In compound assignments Node 24.21.0 may coerce the key again and can
differ on direct eval shadowing. Follow the pinned tests and the 2025
GetValue reference update for these cases. Keep the discrepancy visible
for Node consumers. Neither sampled numeric checks nor successful
logger creation prove general arithmetic or stream delivery.
