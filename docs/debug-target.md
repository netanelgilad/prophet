# Following debug through its dependencies

[The import spec](../test/debug-import.spec.ts) copies unchanged debug 2.6.9
and nested ms 2.0.0. It checks the hashes of the files used. See the
[package comparison](agent-tasks/P074-filter/packages.json) and
[review](agent-tasks/P074-filter/independent-review.json).

In a regular Node 24.21.0 CommonJS launch, the import exports a function.
Prophet follows the Node entry through src/node.js and src/debug.js and
loads ms. With DEBUG absent and other environment names undeclared,
Object.keys(process.env) reaches an unsupported boundary. Names other
than DEBUG can affect debug options. When ENABLE_LOGGING selects whether
to import, the skipped path still returns false. Loading the modules
does not establish which log messages would be emitted.

With a complete empty environment, the package now filters and reduces
the empty key list and reads DEBUG_FD. parseInt(undefined, 10) yields NaN and the package uses its fallback.
It reads DEBUG and removes it from the modeled environment, including
when already absent. String.split now consumes the regexp separator. The import returns
a function. A second projection with TERM=dumb reuses the cached
export and reports a disabled namespace with empty names and skips. Evaluating a delete
reference does not fetch the target value a second time.
The partial control remains unfinished at enumeration. Exercise the
filter and reduce callbacks on real option names, including disabled
logging. Keep an incomplete-input control beside each successful import.

## A namespace choice

When DEBUG selects the string app or absence, one run produces two
histories. Both enumerate names and read DEBUG_FD then DEBUG. The first
assigns app and enabled("app") returns true. The other deletes DEBUG
and returns false. Each projection agrees with Node. This tests the
exported predicate. It establishes no logging or stream delivery.

## Excluding a namespace

With the same entry point, app:* enables app:private and
app:*, -app:private excludes it. Both alternatives read and assign DEBUG.
The single shared effect history carries a conditional assignment argument.
The result is unresolved before assuming the original input flag and
becomes the expected Boolean under either assumption. The [spec](../test/debug-import.spec.ts)
also checks an included namespace and an unrelated namespace against Node.
