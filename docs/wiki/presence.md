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
