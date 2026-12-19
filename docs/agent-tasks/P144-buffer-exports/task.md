# P144 — Node buffer string exports

Compare for-in and Object.keys against Node for the module and its Buffer function while retaining aliases and unsupported operations.

Codex root implemented immutable host string-key snapshots. Codex exec_review identified the enumerable symbol that prevents general copying.
