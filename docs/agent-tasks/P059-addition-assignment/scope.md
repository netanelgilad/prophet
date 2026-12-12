# P059 proposal: += references and shared addition

Read-only scope from the live P058 worktree. No implementation edits, baseline
substitution, installs or pushes. Goal: satisfy the ORIGINAL single:true/index.html
custom-ignore sirv scenario, including build.js107 ctype += ';charset=utf-8', normal
setup/listen/request/fallback stream/response and original MIME/header/body checks.
P058 retains the same HTML input domain and archives the originally desired
complete spec as a temporary .spec.ts.txt artifact; no alternate file closes it.

## Recommended boundary

Implement += only, with a reusable effectful addition operation also used by binary
+. Keep -=, *=, /=, %=, shifts, bitwise, exponentiation and logical assignment open.
Do not mechanically strip '=' from an arbitrary compound token: these operators
have different conversions and logical operators have short-circuit semantics.

Use the existing reference continuations, persistent reads/writes and symbolic
number/string primitives. Keep the pure plus helper for established numeric solver
and update-expression callers. A separate addValues(left,right,context) continuation
performs default-hint ToPrimitive(left), then ToPrimitive(right); only afterward
choose string concatenation or Number-domain ToNumeric/addition. Never use ToNumber
on an object before both ToPrimitive operations: a later string changes dispatch.
For ordinary objects with no custom @@toPrimitive, reuse ordinaryNumberHint
(valueOf then toString, existing invoke/readMember and guest conversion TypeError).
Custom Symbol hooks, Date/default-hint exotica, arrays/functions with legacy default
conversion, wrappers and BigInt remain explicit boundaries unless separately scoped.
Do not infer symbol absence from partial metadata.

## Proposed exact ownership

Production:
- src/ASTResolvers.ts: += admission and reference/read/RHS/operator/write sequencing;
  reuse withMemberReference, readMember/readSymbolicMember, assignMember/
  assignSymbolicMember, bindingReference/readBinding/assignBinding.
- src/operators/addition.ts (new): effectful default-hint addition and operation-local
  admission guards; shared ToPrimitive continuation can initially live here.
- src/operators.ts: register '+' in EffectfulBinaryOperatorResolvers. Keep existing
  pure plus API and other operator behavior unchanged.

No binding or heap schema change is presently needed. If shared readBinding lacks
an actual captured-reference read requirement, report the concrete blocker before
expanding ownership; immediate read before RHS currently uses the same environment.
No broad ToPropertyKey, nullish member, accessor descriptor or compound operator
rewrite is required to complete this target.

Specs:
- test/addition-assignment.spec.ts (new, primary)
- test/addition-assignment-review.spec.ts (new, reviewer)
- test/control-flow.spec.ts: replace SAME 'var x=1; x+=2' rejection with actual3;
  retain unsupported operators in independent rejection controls.
- test/sirv-custom-ignore.spec.ts: replace original index.html frontier with intended
  complete setup/request results, retaining inputs and malformed/symbolic siblings.
- test/test262.spec.ts whole-file activation; root owns docs/audits/wiki.

## Required semantic matrix

1. Identifier: read old value before RHS; `let x=1; x+=(x=10,2)` yields3.
   Missing binding/TDZ throw before RHS. Const writes throw only after RHS and both
   conversions: native `const c=1; c+=(trace+='r',{valueOf(){trace+='v';return 2}})`
   reaches trace'rv', retains1, then TypeError. Sloppy named-function self-assignment
   keeps its existing silent-write behavior. RHS eval nearer binding must not
   redirect the captured reference (whole A6.4_T1 below).
2. Members: evaluate base/key once; GetValue before RHS; keep saved base/key/value
   when RHS rebinds receiver, changes index, overwrites old property, or truncates
   an array. Then conversion sees current state of an OBJECT returned by the saved
   read. Numeric primitive read is a snapshot; do not reread it after RHS.
3. Returned assignment value is computed result, not getter/setter return or reread.
   Embedding propertyAccess read/write hooks can test ordering/throws while public
   getter/setter source syntax and descriptor operations remain a separate gap.
4. Both default primitive conversions run left-to-right after RHS evaluation.
   valueOf fallback, noncallable method skip, original receiver, mutations, throws,
   finite choices, conversion failure with both methods returning objects.
   A left string does not skip right ToPrimitive. A left numeric primitive must
   not force numeric dispatch when the right conversion returns a string.
5. Numbers/strings/Boolean/null/undefined mixtures; NaN, infinities, -0+-0,
   -0+0, strings from -0, overflow and fractional cases. Reuse existing symbolic
   arithmetic/concatenation; assert useful correlated proofs AND unknown results.
6. Finite receiver/key/operand choices, dense symbolic numeric-index stores,
   reference aliasing and earlier heap snapshots. Each reached unsupported leaf
   retains prior effects beside normal/guestthrow siblings, without catch/finally
   falsely recovering an analysis stop.
7. Ordinary binary + gets the SAME coercion behavior; retain original minimum,
   numeric arithmetic, string symbolic and package regressions. Existing pure
   numeric helper precision must not be weakened by wrapper routing.

## Whole upstream candidates

Pinned compound-assignment directory has408 direct .js files;37 contain +=.
Audit all37 as the relevant candidate inventory; other compound families remain
explicitly out of scope. Promising complete files (not yet executed):
- S11.13.2_A2.1_T1.4.js / T2.4.js / T3.4.js (GetValue/result/unresolvable)
- S11.13.2_A3.1_T4.js and S11.13.2_A3.2_T4.js (store/result)
- S11.13.2_A6.4_T1.js (captured reference survives RHS eval binding)
- 11.13.2-4-s.js and 11.13.2-19-s.js (unresolvable/resolvable)
- add-whitespace.js
- add-arguments-strict.js / add-eval-strict.js / add-non-simple.js: parse-negative
  candidates, contingent on actual runner/parser error-class support.
Additional addition file S11.6.1_A2.2_T1.js exercises complete ordinary-object
conversion and throws. A2.4_T3.js/T4.js exercise operand reads/global assignment.
A2.4_T1.js/T2.js are already active regressions.

Residual whole files must not be trimmed:
- compound A4.4 primitive/wrapper matrices require Number/Boolean/String wrappers
  and often absent global isNaN.
- A5.4_T1..T4 require with/accessors/delete; T5 requires defineProperty/delete.
- A7.4_T1..T4 require nullish GetValue and/or effectful ToPropertyKey.
- 11.13.2-26-s/-37-s/-48-s need descriptors/accessors/nonextensibility.
- addition/order-of-evaluation.js includes actual Symbol creation in later cases;
  do not select a passing prefix or remove it. Addition A2.2_T2 is Date; T3 needs
  function source conversion. Modern Symbol/BigInt files remain unselected.

## Shared boundaries and traps

withMemberReference currently supports concrete number/string keys, finite choices
and admitted symbolic numeric indices, not general ToPropertyKey objects. Preserve
and document this; object key conversion is its own reusable next increment.
readMember(nullish) still uses a host assertion, not a guest TypeError. Avoid
accidentally claiming closure or changing plain '=' timing while fixing +=.
Pinned native observed: null[key]+=rhs() skips key.toString and RHS; null[key]=rhs()
runs RHS then TypeError; evaluating the computed key EXPRESSION precedes either
failure. Existing LANG-003/OBJ-001/LIB-002 key/descriptor/coercion gaps remain.

Use bindNormal/withValue rather than pure liftBinary for effectful object calls;
legacy host errors can discard sibling evidence. Declare bounds before new scans
or allocations; existing concatenation/branch growth is not globally bounded by
this increment. No source/name recognition, sirv-specific shortcuts or broadened
HTTP/filesystem success assumptions. Full suite/types/audits/CI still required.

## Sources and exact target restoration

- Assignment evaluation: https://tc39.es/ecma262/2025/multipage/ecmascript-language-expressions.html#sec-assignment-operators-runtime-semantics-evaluation
- Shared addition: https://tc39.es/ecma262/2025/multipage/ecmascript-language-expressions.html#sec-applystringornumericbinaryoperator
- ToPrimitive and ordinary conversion: https://tc39.es/ecma262/2025/multipage/abstract-operations.html#sec-toprimitive
- Reference records/GetValue/PutValue: https://tc39.es/ecma262/2025/multipage/ecmascript-data-types-and-values.html#sec-reference-record-specification-type

Exact37-file inventory, source hashes and candidate/residual classifications are
in `/tmp/prophet-p059-scope/upstream-candidates.json`. No upstream files were run
or activated during this read-only scope. Restore original desired complete specs
from `/tmp/prophet-p058/sirv-desired-complete.spec.ts.txt` with SAME input domains.
P058's legacy compound stop prevents joined conditional error/success completion;
P059 must restore that original assertion too, not only one concrete HTML request.
