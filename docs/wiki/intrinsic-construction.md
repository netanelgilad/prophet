# Intrinsic construction review lessons

[Contract](../intrinsic-construction.md) and [review](../agent-tasks/P056-intrinsic-construction/review.md)
bind the current implementation and evidence. Argument evaluation follows callee
selection but precedes IsConstructor; a reassigned source variable must not replace
the selected constructor. Ordinary prototype reads observe the post-argument heap.
Builtin construction needs an explicit capability before ordinary allocation, not
an inference from a fabricated self. Non-object hook returns violate the internal
contract; they do not use ordinary user-constructor primitive fallback.

mapCompletions skips ExecutionBoundary intentionally. Restore caller state only on
completed leaves; a stop inside a callback keeps its reached activation and this.
Do not make a typed analysis stop catchable or execute finally on it.

Native error wording can depend on the source expression. Known class/name plus
unknown message is sound; a convenient generic known message can prove a false
program condition. Test mandatory unknowns beside successful class assertions.

Wrapping a legacy host record in ESObject can expose previously guarded metadata:
Math must remain partial with unmodeled descriptors and tag, not enumerable-data.
An absent OWN symbol is distinct from an absent inherited symbol. Actual own slots
override absence declarations; identity keys must not be compared by names. Never
install a fake own undefined to bypass a partial-host guard.

The new hook initially has no production intrinsic consumer. RegExp construction
is planned, while newly discovered Math.round/raw intrinsic metadata debt remains
an explicit separate correction. Tests passing do not close these broader gaps.
