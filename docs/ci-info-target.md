# CI environment detection through nested imports

[CLI runtime controls](../test/ci-info.spec.ts) use unchanged is-ci and
ci-info 2.0.0. The [verified files](agent-tasks/P070-descriptors/packages.json)
include both manifests and the 27-entry vendor JSON. The package enumerates
its rules and defines a hidden _vendors list. The caller checks presence,
length and exclusion from Object.keys, then logs only when detection succeeds.

Declare the tested vendor markers absent, with CI selected between "true"
and the empty string. The first case produces the caller's console.log and
console.stdout.write, the second produces neither. Neither identifies Travis
or a pull request. Pinned Node checks the output and returned booleans.
Only the console operations are modeled here. Native success does not establish
real output availability. This scenario covers a specific import and caller.

## Vendor-specific detection

Select one variable between "true" and "" in each run. In addition to the
generic CI scenario, test TRAVIS with TRAVIS_PULL_REQUEST=12, CIRCLECI with
CIRCLE_PULL_REQUEST=yes, DRONE with DRONE_BUILD_EVENT=pull_request and
BUILD_ID with JENKINS_URL=yes and ghprbPullId=1. Each recognized vendor has
a distinct branch through the switch. Jenkins uses both every and some,
so an undeclared CHANGE_ID stays unreachable after the first PR marker.
All ten concrete projections agree with Node. The [transitive fixture](transitive-update.md)
uses the Travis condition and inspects the resulting deferred operations.
