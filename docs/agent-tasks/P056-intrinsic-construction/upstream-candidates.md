# P056 whole new-expression audit

All55 files under language/expressions/new were inspected through the existing
pinned harness. Twelve complete files activate (24 strict/sloppy variants), with
unchanged upstream source. The [exact remaining records](upstream-candidates.json)
cover43 files:76 executed variant failures plus5 metadata/include rejection records.
A metadata rejection is not a guest result or a claim that both variants executed.

Residual frontiers include Number/Boolean/String wrappers, realms, generators,
public Symbol.iterator and iterator protocol, implicit arguments, accessors,
compound assignment and propertyHelper/compareArray runner includes. The primary
spec preserves whole-file observations; future passing cases must activate and
replace their old rejection expectations. No new blanket skips. Complete active
and historical skipped-file lists are in test262-inventory.json.
