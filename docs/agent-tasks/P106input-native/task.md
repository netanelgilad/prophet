# Integrated reference checks

The P010 UTF-16 reference process and P011 oversized-number reference process each reached the existing 20-second timeout on a macOS run with a large input pipe. Root moved large JSON inputs in P007, P010 and P011 to private regular files connected to the same stdin descriptor. Small inputs continue to use a pipe. Each child retains its original source, runtime check, timeout and output assertions. Temporary inputs close and are removed after the synchronous child finishes. The transport change addresses the observed failures without claiming a proven operating-system cause.

The constructor candidate audit also found six newly passing spread files after unmapped arguments became available. All six complete files now run in the active corpus, including both strictness variants. The inactive candidate check still rejects unaccounted successes.

See the [pinned Node results](native.json), [independent review](independent-review.json), [exact inventory](test262-inventory.json) and [combined validation](evidence.json).
