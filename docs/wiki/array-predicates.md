# Short-circuit callback searches

Array.some saves length before callback validation. Indexed presence and
values are live at each visit. A hole can inherit. Invoke the callback only
on present entries and keep its effects even if the next visit stops.
A hit ends only the path where the predicate was truthy. See
[controls](../../test/array-some.spec.ts) and [a real import](../supports-color-target.md#ci-markers).
