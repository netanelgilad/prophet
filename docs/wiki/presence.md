# Presence and incomplete hosts

For `key in receiver`, evaluate both operands and reject a primitive receiver
before converting the key. Follow string-hint conversion effects. A present
undefined property still shadows its prototype. A hole can inherit. Checking
presence does not invoke a getter to obtain a value.

The [supports-color case](../supports-color-target.md) separates explicitly
absent FORCE_COLOR from an undeclared key. Only the former licenses a
negative answer. Likewise a declared pipe excludes isTTY, while additional
stream properties remain open. Keep native controls on captured pipes.
See [review](../agent-tasks/P066-property-presence/review.md) for a case
where an inaccurate function model made a correct lookup return the wrong answer.

[debug](../debug-target.md) illustrates why knowing one name is absent
does not authorize enumeration. The package scans for option names
before using DEBUG. A partial environment must leave that scan unfinished.
For filter, preserve the initial length but check presence at each visit.
A skipped index contributes no element to the compacted result.

In [reduce](../../src/array/reduce.ts), no initial accumulator differs
from a guest undefined seed. Holes do not seed the reduction. A present
callback result of false still replaces the accumulator. Keep these
states separate even when a conditional write changes a future index.

A complete environment gives known own variable names. Its prototype is
distinct from Object.prototype in pinned Node. Never infer constructor
identity from a complete key list. In a mixed budget result, inspect each
forked completion context for the history of that branch.

Delete evaluates its base and computed key without reading the target
property. A second DEBUG read in debug.save was a VM artifact. The
[computed reference control](../../test/cli-env-keys.spec.ts) distinguishes
a legitimate key lookup from accidental GetValue on the target.

When an ordinary configurable own property is removed, drop its
attributes and key position on that branch. Subsequent lookup can reveal
an inherited property. Creation after removal appends a new string key.
A nonconfigurable own property instead returns false or throws in strict code.

A conditional variable can have a placeholder in the declaration order
on its absent arm. Before setting an absent variable, drop that placeholder
so insertion appends the new name. Compare both orders with [Node](../../test/cli-env-keys.spec.ts).
Assignment of undefined creates the string "undefined". Deletion removes
the name.
