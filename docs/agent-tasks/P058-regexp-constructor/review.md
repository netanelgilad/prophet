# P058 review record

Status: spec-first implementation and independent review in progress; no feature
acceptance or publication claim. Base45e9953 is the P057 final candidate.
Root coordinates direct Codex agents and owns docs, dependency setup and publication.
Implementation/reviewer own disjoint specs in one isolated worktree. No external
workers, model trust promotion or paid service activation.

## Design and dependency admission

Root reviewed the constructor sequence against ECMAScript2025 and existing shared
VM machinery. Brand differs from IsRegExp; prototype lookup precedes conversion;
invalid flags follow both conversions but precede pattern validity/budget checks.
The old startsWith/includes intrinsic shortcuts must share actual symbol facts.
Exposure of RegExp.prototype requires auditing existing trusted-intrinsic models
and maintaining mutation guards. The syntax validator cannot be the limited NFA
parser: valid unsupported matcher patterns must not become guest SyntaxErrors.

Root installed exact regexpp4.12.2 with Yarn3.1.1 skip-build in independent
node_modules. All package files and the Yarn cache bytes match verified registry
provenance; the lockfile changes only this new zero-dependency resolution. Unicode17
matches pinned Node24.21.0; latest versions were not silently substituted. The
package declaration uses syntax too new for TS3.3; a minimal typed CommonJS adapter
is planned, without upgrading TypeScript or importing unsupported declaration syntax.

Upstream BranchID.separatedFrom recursively traverses parent combinations for
repeated named captures. Root explicitly approved two conservative preguards:
raw opening-marker total32 and at most one raw potential named-capture prefix,
plus512 source units. These are implementation boundaries with harmless-pattern
false positives, not exact structural depth or JavaScript invalidity judgments.
This choice avoids a fragile second lexer bypass through legacy/v class syntax.
Whole-VM/coercion/branch growth remains outside these local validator caps.

## Baseline attribution

Primary first baseline had a missing fixture brace, corrected before meaningful
red evidence. The corrected construction/syntax baseline recorded65 failures/1
pass before production changes; the broken harness is not a VM defect. Additional
unchanged-package and independent baseline evidence is pending. Final exact counts,
commands, hashes, code findings and review decision will follow the frozen handoff.

## Pre-handoff root findings and resource audit

The independent validator auditor found42 disagreements in22294 concrete syntax
comparisons, exclusively huge quantifier bounds; pinned V8 saturates counts at
2147483647 before ordering comparison. Root required the additional conservative
raw decimal-run guard, with leading zeros preserved. Within amended admission,
22096 syntax comparisons and210 dedicated threshold cases had no differences.
Identifier ID_Start/ID_Continue tables matched all1114112 code points, including
surrogates.9000 stressed validator calls completed. These are scoped algorithm
and table checks, not full grammar or global resource proofs; exact commands,
source/probe/output hashes and caveats are retained in validator-audit files.

Root draft review found two branch-handling defects before frozen handoff:
allocation before conversion forks reused a mutable regexpData-bearing object;
and undefined-default handling preceded withValue on regexp-like source/flags
properties. Corrections and both-normal/property-choice controls are required.
Independent reviewer was informed; later regressions are disclosed controls, not
hidden holdouts. Final source acceptance remains pending.

The original sirv single:true/index.html package target advances beyond constructor
and stops at build.js107 ctype += ';charset=utf-8'. Desired full completion red
remains evidence; exact-frontier tests must keep original inputs. Root split shared
compound assignment into P059. P058 does not claim completed custom-ignore request
handling by changing the file extension or ignoring this new frontier.

Core constructor corrections have failing three-case regressions before their fix.
The package += boundary is a preexisting legacy untyped stop: the unchanged
conditional program cannot yet establish retained joined success/error outcomes.
The malformed pattern is tested as a separate false witness, explicitly weaker
evidence. P059 must restore and complete the archived original target specs.

## Frozen implementation handoff

Final primary20-suite run passed1823 tests with46 historical skips; typecheck and
diff checks passed. Fourteen owned-source/spec hashes and all red/green log hashes
were verified by root. Implementation self-review additionally caught unclassified
prototype fallback and unknown array prototype admission; two failing controls
preceded typed guards. These are implementer findings, separate from root defects.
All69 selected whole upstream files were attempted in138 variants;25 files/50
variants pass and activate. The44 residual files/88 variants remain blocked.
Generic runner unfinished results are retained as unresolved frontiers, not guessed
specific semantic diagnoses. Final independent review/full suite/CI remain gates.

## Final independent acceptance

Independent25-suite validation passed1895 tests with46 historical skips and
typecheck; all47 source/spec/dependency/provenance/cache hashes stayed unchanged.
Ninety-two review cases comprise65 baseline-red cases and27 later holdouts.
The four branch-allocation/default correction controls first ran after root fixes;
they are successful independent observations, not falsely claimed independent red.
A validator spy confirms admission guards precede backend invocation and unexpected
backend errors are not guest SyntaxErrors. First-class prototype/constructor
mutation, native grammar/order, typed unknown/cycle/depth and snapshot controls pass.
Original recursive/loop minimum proofs took2172ms/2164ms in a separate17-test run.
Root accepts the scoped runtime sourcebacf7ad; full regression, audits and exact
CI head remain publication gates. Full original package dispatch remains OPEN.

## Full-suite historical expectation correction

Initial full run failed3 tests across3 suites (244 suites/7017 tests passed;46 skips).
Two prior bitwise-review cases expected a legacy thrown host Error for a symbol
prototype cycle. The shared lookup now returns the intended typed unsupported leaf.
Root preserved the exact interpreted source and mark=1 checkpoint, asserting the
new boundary kind/message and retained state; partial-host legacy controls remain.
The P007 native corpus helper hard-coded15 selected RegExp files, while P058 adds24
constructor files to that selection. It now requires all original15 remain present
and executes all39 complete files/78 variants against pinned Node. This expands
native validation rather than dropping the original assertion domain. No production
code was changed for these corrections; renewed independent/full validation follows.

The corrected three-spec run passes261 tests; independent correction review also
passes3 suites/261 tests and typecheck with7 unchanged hashes. Original15 native
files remain included and all39 current selected files execute78 variants.
Corrected source/spec commit85a7a76 has unchanged production code frombacf7ad;
root repeats the full suite/typecheck before final evidence and CI.

## Final root validation

Corrected source85a7a76 passed247 suites/7020 tests/46 historical skips and
typecheck on pinned Node24.21.0, with all tracked source/spec/dependency/cache
hashes unchanged. The full initial failing run and focused/independent migrations
remain evidence. Exact four-scan counts, complete historical skip inventory and
command/log/source hashes are in evidence.json. The corpus now has581 active
files/1153 variants, including43 parse-negative files/85 variants. Final exact-head
CI/publication follows; original HTML target stays open for P059.
