# Tracing a conditional effect across an update

[CLI experiment](../test/node-notifier-startup.spec.ts) ·
[Native CI projections](../test/ci-info.spec.ts) ·
[Archive verification](agent-tasks/P071-switch/review-archive.json)

The synthetic desktop-fixture application imports status-indicator 1.0.0.
That parent accepts status-adapter ^1.0.0. Compare two installed trees
where only the adapter manifest and source change. Both load unchanged
is-ci and ci-info 2.0.0 and node-notifier 5.4.0's checkGrowl subpath.
The VM resolves actual CommonJS paths. The test verifies captured hashes.
The application calls the adapter once after import.

A shared Boolean selects TRAVIS between the string true and an empty string.
Other vendor markers are explicitly absent. TRAVIS_PULL_REQUEST is 12.
A second Boolean selects STATUS_HOST between 127.0.0.1 and localhost.
The horizon permits startup and queued work with zero external arrivals.

| Installed adapter | Predicate | Reachable observations |
| --- | --- | --- |
| 1.0.0 | Disabled | Caller returns without a network call |
| 1.0.0 | Enabled | Detection log, then caller returns |
| 1.1.0 | Disabled | Caller returns without a network call |
| 1.1.0 | Enabled, localhost | Connection attempted, DNS analysis unfinished before caller returns |
| 1.1.0 | Enabled, IPv4 | Connection and timer setup, caller returns, deferred submission succeeds or stops at immediate failure |

Those are two old and four new histories. Destination choice remains
unconstrained where unused. The graph traces net.connect to checkGrowl and
its parent activation to the adapter. The later submission references that
same activation through scheduledBy. Successful submission leaves completion
pending. No real connection or notifier execution is required.

The [vendor checks](ci-info-target.md) compare concrete projections with
Node. This experiment models the network path only inside Prophet. It does
not scan a lockfile, prove absence of other effects, run lifecycle scripts
or classify an incident. The fixtures intentionally isolate one transitive
change while keeping the real helper implementations unchanged.

## Environment origins

The environment trace identifies the TRAVIS read inside ci-info and the
STATUS_HOST read in the updated adapter only on the enabled branch.
The latter precedes the connection attempt. The trace retains the source
of each operation even after a callback or importer returns.
