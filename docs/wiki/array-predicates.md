# Short-circuit callback searches

Array.some saves length before callback validation. Indexed presence and
values are live at each visit. A hole can inherit. Invoke the callback only
on present entries and keep its effects even if the next visit stops.
A hit ends only the path where the predicate was truthy. See
[controls](../../test/array-some.spec.ts) and [a real import](../supports-color-target.md#ci-markers).

## Universal predicates

Array.every shares the callback machinery. It inverts the truth of each
actual callback result and the meaning of exhaustion. Never negate a
missing index. Inverting before checking presence would reject sparse arrays.
Array.isArray follows conditional identity and never consults the constructor
or converts an object. See [predicate tests](../../test/array-every.spec.ts)
and [brand tests](../../test/array-is-array.spec.ts).
