# P057: sound Math.round values/conversion and native method construction

Baseb0cc5fa4ab2f74186effd53ef028d4d0c501cef9 (P056 final candidate),
fast-forwarded from initialc1695dc before final review. P056 publishes first. Worktree /Users/netanelgilad/.codex/worktrees/p057-math-round/prophet;
branch agent/p057-math-round. P056 integrates first. Direct Codex implementation
owns src/math/round.ts, src/math/Math.ts, test/math-round.spec.ts and Test262 admission.
Reviewer owns test/math-round-review.spec.ts. Root docs/audit/integration. No worker
commits/pushes; no changes to frozen P056. Scope expansion requires actual evidence.

P056 review exposed preexisting unsoundness: round returns raw {number:...}, rejects
numeric strings as NaN and passes unknown .value to host Math.round, concretizing
uncertain numbers as NaN. Legacy raw random/round callable wrappers lack native
nonConstructible metadata. Correct these before next RegExp package increment.

Spec first. Use shared interpreted ToNumber, branch and completion operations;
return ESNumber for concrete numeric results, preserving NaN, infinities and signed
zero. Concrete Math.round follows nearest integer with ties toward positive infinity;
do not approximate with floor(x+0.5), which fails near0.5 and signed zero. Ordinary
object valueOf/toString mutations, throws, receiver binding and finite choices must
remain in the VM. Ignore extra argument values only after JS argument evaluation.
Use the existing Math.floor pattern where sound. Open numeric/string results after
conversion must remain explicit unsupported analysis, never become NaN or a guessed
concrete value. Preserve prior conversion effects and normal/throw/stopped siblings.
Shared exotic/array/symbol conversion gaps stay honest; don't silently widen them.

Register random and round through ESBuiltinFunction with the same partial metadata
policy as floor (known nonconstruction, inherited call; unmodeled metadata guarded).
Preserve random's existing independent symbolic-number generation, all minimum
proofs and method identity/alias behavior. Random ignores argument values without
coercion; both new Math.random and new Math.round throw guest TypeError AFTER
argument effects and before method body/coercion. Do not claim broader Math APIs,
function descriptors, random distribution/entropy guarantees or round open-number
inference. P056 partial Math/own-symbol-absence behavior remains intact.

Tests: no arg/undefined/null/Booleans/numeric/nonnumeric strings; NaN, ±Infinity,
±0, positive/negative half ties and representable neighboring doubles; tiny/subnormal
numbers, large finite integers, the0.49999999999999994 floor-plus-half trap; exact
conditional choices and must-remain-unknown result equality; ordinary coercion
order/fallback/throw/prototype mutation; unknown numeric/text stops after effects;
extra argument evaluation vs ignored conversion; native method new errors with
argument throws taking precedence and no coercion; captured aliases/.call identity;
random symbolic independence plus original min/loop-min regressions.

Pinned Node24.21.0 oracle must encode NaN/±Infinity/-0 distinctly (JSON numbers alone
lose them). Assert normal completion before values. Keep interpreted source and
assumptions in normal test/*.spec.ts. No standalone example runner/native target
execution as symbolic backend. Elementary concrete numeric computation is the fully
known case, consistent with Math.floor; it is not a theorem for open numbers.

Inspect all10 complete Math.round Test262 files; activate passing whole unmodified
cases and record actual wrapper/descriptor/runner or conversion residuals. Check
complete relevant native-function nonconstructor files if feasible; do not rewrite
upstream or introduce blanket skips. Source references: ECMAScript2025 Math.round,
ToNumber and builtin function constructibility; use exact source plus independent
native controls. Full independent semantic review, affected tests, full suite/types,
four gap scans and complete historical skip inventory before exact-head CI/root FF.

This corrects a demonstrated semantic false result; it doesn't replace outstanding
symbolic sequence length/store-aware induction, RegExp constructor/custom-ignore,
larger Node package or downstream supply-chain goals.

Root-approved CLI dependency expansion: src/cli/runtime.ts and a normal CLI spec.
The automatic runtime duplicates a floor/random-only facade and reads random's
legacy .implementation field. Reuse shared partial ESMath directly so round and
native function construction semantics are available through the primary CLI.
Preserve caller/context isolation through persistent heap; test separate runs after
mutation, supported round/random/floor, and visible unknown boundaries. Keep direct
roots/nodes stdout and actual environment state, with no explanatory report envelope.
Do not introduce a second Math model or silently omit round from the CLI surface.
