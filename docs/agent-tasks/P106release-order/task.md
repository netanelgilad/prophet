# Direct dispatch integration

The [P092 failure](https://github.com/netanelgilad/prophet/actions/runs/50538623177), [P093 failure](https://github.com/netanelgilad/prophet/actions/runs/50539309013) and [P094 failure](https://github.com/netanelgilad/prophet/actions/runs/50539425262) were confined to the same native child argument limit. The [stdin correction](../P094fix-stdin/task.md) retains every comparison. These individual validation heads are superseded by one combined candidate.

The initial combined tree then failed to initialize the direct AST resolver import in bitwise-not.spec.ts. Root moved the two stack-accessor imports after the string intrinsic imports. Codex lookahead_review reproduced the failure on the previous source tree and checked all three import orders after the correction. The two failed preliminary runs were stopped. [Independent review](independent-review.json) records the differences from the reviewed P106 source, including the joined slice assertion and stdin transport corrections.

Each P095 through P106 evidence file identifies the source hashes at its step and the shared final suite, typecheck and gap audit. [Combined validation](evidence.json) covers the integrated source, including the two import moves. Publication requires successful remote checks on the exact combined head.
