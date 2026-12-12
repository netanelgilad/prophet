# P083 debug release comparison

Root Codex used two [locked dependency trees](packages.json) and one
[caller](../../../test/debug-import.spec.ts). Preserve symbolic activation
and attribute environment operations to the original module. The older
release required util.inspect.length. Expose only confirmed callable
metadata and retain an explicit unfinished attempt when invoked.
