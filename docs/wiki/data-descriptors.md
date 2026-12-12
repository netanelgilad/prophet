# Data descriptors and enumeration

Keep attribute overrides in a heap entry so aliases and branches see their
own state. Assignment creates writable, configurable, enumerable properties.
Object.defineProperty defaults all three to false. A hidden key remains
present for lookup and can shadow an enumerable prototype property in
for-in. Preserve the full snapshot as well as the visible subset. A
read-only inherited key can prevent creation on a child. See [tests](../../test/define-property.spec.ts)
and [the real import](../ci-info-target.md).
