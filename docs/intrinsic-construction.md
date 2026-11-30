# Guest construction and intrinsic dispatch (P056)

After evaluating callee and arguments, new on known nonconstructor values now
produces a catchable guest TypeError. Argument throws/effects precede that error;
finite constructor/nonconstructor choices retain their branches. Name/class are
known, but source-dependent diagnostic text is an unknown string. Unclassified
embedding records remain analysis boundaries; they are not assumed nonconstructors.
Ordinary constructors keep prototype lookup, receiver allocation, explicit object/
array/function returns and primitive fallback semantics.

Modeled intrinsics may supply an internal construct(args, context, newTarget)
capability, separate from ordinary call implementation. It runs before generic
prototype lookup/allocation/this binding and receives the originally selected
constructor even if arguments reassign its source variable. The hook owns allocation
and returns object, throw or stopped completions through shared operations.
Primitive/control-wrapper results and malformed hooks violate the embedding
contract; they are internal errors, never guest values or primitive fallback.
Completed leaves restore caller this; stopped nested callbacks retain reached
this/environment and do not run catch/finally/cleanup. Heap and effect history stay
in the same persistent context. Existing generic graph nodes encode opaque hook
capability without claiming its future behavior has already been evaluated.

The hook has embedding-test consumers only at this checkpoint. RegExp will be its
first planned production consumer. No Reflect.construct, subclass/Proxy, bound
construction, public new.target or full constructor conformance claim follows.
See [planned package consumer](agent-tasks/P056-intrinsic-construction/regexp-followup.md).

Math now has an ordinary object identity and known Object.prototype relationship
while retaining its partial API and unmodeled ownership. Existing method values
are preserved. Missing APIs, enumeration/descriptors and Symbol.toStringTag do not
become false absence or a false '[object Object]' result. Generic
knownAbsentOwnSymbols metadata records specific own-absence facts by key identity;
actual own slots win, then real prototype traversal continues. Math declares own
Symbol.hasInstance absence. This cannot shadow an inherited hook with fake own
undefined, bypass an unknown prototype, or establish any unrelated symbol's absence.
Public Symbol construction and generic getter/symbol mutation remain separate gaps.

[Primary](../test/intrinsic-construction.spec.ts) and
[independent](../test/intrinsic-construction-review.spec.ts) specs keep interpreted
source, explicit domains and assertions together. Twelve complete upstream new
files activate; the remaining43 files retain [recorded whole-file frontiers](agent-tasks/P056-intrinsic-construction/upstream-candidates.md).
At P056, Math.round raw-result/coercion defects and legacy random/round constructor
metadata remained deferred. [P057](math-round.md) repairs those specific defects;
broader Math/metadata/conversion support and RegExp remain separate gaps.

P058 adds the first production hook consumer: [bounded RegExp construction](regexp-constructor.md), with call/construct ordering and independent branch-local initialization. Historical embedding-only status above describes P056.
