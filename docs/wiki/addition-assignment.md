# Addition and captured references

[P059 evidence](../agent-tasks/P059-addition-assignment/review.md) ·
[Primary specs](../../test/addition-assignment.spec.ts) ·
[Adversarial specs](../../test/addition-assignment-review.spec.ts)

In `x += (x = 10, 2)` with initial 3 the result is 5. Capture the binding or
receiver and property once and read before evaluating the right side. Retain
an old object by identity so a right-side mutation of its conversion method
still affects the sum. Both operands undergo default primitive conversion,
left first, before selecting numeric or string addition. A failed constant
write can follow observable conversion effects. A successful write returns
the computed sum even when an embedding hook returns something else.

A successful symbol lookup does not validate the whole prototype chain.
After an own undefined primitive hook, look up valueOf and then, only if
needed, toString on the current heap. Split conditional prototypes before
checking for null. A partial or cyclic chain can support an own method while
an inherited read stops. Lift choices after string conversion too, so the
spelling of a symbolic Boolean stays tied to the original condition.

The direct eval test S11.13.2_A6.4_T1 adds a nearer binding during the RHS.
Prophet retains the ECMAScript reference and obtains inner 2, outer 4. The
pinned Node 24.21.0 control gives inner 4, outer 3. Keep both observations
visible when assessing Node replay fidelity.
