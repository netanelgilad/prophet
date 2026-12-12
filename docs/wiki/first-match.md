# Reasoning about the first hit

[Implementation boundary](../array-indexof.md) ·
[Evidence](../agent-tasks/P065-array-indexof/review.md)

A miss at an earlier occurrence constrains every later comparison. Keep those
facts on the continuation and return immediately from a hit. Searching a
conditional array is sensitive to own presence as well as element values.
Read from the current heap after converting the position, using the saved
original length. An array shrink may expose an inherited index.

Launch state also matters. A package may search every argument, including
the executable. Supply the target executable when a definite match ordering
depends on ruling it out. Do not substitute the analyzer binary.
