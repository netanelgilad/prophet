# Environment checks in supports-color

[CLI controls](../test/cli-environment.spec.ts) load supports-color 6.1.0
and has-flag 3.0.0 from their [verified archives](agent-tasks/P066-property-presence/packages.json).
Both published CommonJS files run unchanged. Their actual code checks flags,
tests for FORCE_COLOR in process.env and initializes both output support levels.

Use the following process declaration with the target argument `--color=256`.

```json
{
  "version": 1,
  "values": { "on": { "symbolic": "boolean" } },
  "process": {
    "execPath": "/opt/runtime/node",
    "stdout": "pipe",
    "stderr": "pipe",
    "env": {
      "FORCE_COLOR": {
        "select": { "condition": { "ref": "on" }, "then": "true", "else": "false" }
      }
    }
  }
}
```

| Condition | Observable result for both streams |
| --- | --- |
| Flag before the terminator, override true | Level 2 |
| Same flag, override false | Disabled |
| Flag after the terminator and override explicitly absent | Disabled on the declared pipes |
| Variable undeclared, conditional import | The importing branch stops at presence lookup. Skipping the import still completes. |

The first two outcomes coexist in one graph. Tests check that the unprojected
answer is uncertain and that each projection agrees with native Node. The
entry maps disabled support to zero. The native controls run with captured
streams. The VM has no OS inspection, stream write, process spawning or
terminal detection fallback. Declared pipe identities and isTTY absence
do not establish successful writes. Unknown OS APIs stop. Other numeric inputs,
platform detection, terminal capability databases and broader inputs are
separate targets.

## Numeric override

With --no-color, TERM set to dumb and FORCE_COLOR selected by a symbolic
Boolean, both streams report level 3 for "42" and level 2 for "2". Native
Node checks both projections. Before projection neither tested level is
certain. This exercises the package's parseInt and Math.min call. The two
strings do not establish general symbolic parsing.

## CI markers

Declare a POSIX platform, both pipes, TERM=xterm, CI=true and FORCE_COLOR=3.
An absent TRAVIS and present empty CIRCLECI yield level 1 without reading
APPVEYOR, GITLAB_CI or CI_NAME. When all four markers are explicitly absent,
CI_NAME selected between codeship and other yields 1 or 3. Node checks both
projections. A separate run leaves CIRCLECI undeclared. Only the enabled
branch stops there. FORCE_COLOR=false still completes.

## Release comparison

[The same caller](../test/cli-environment.spec.ts) loads published 5.5.0
and 6.1.0 separately with has-flag 3.0.0. All installed files match the
[locked archives](agent-tasks/P073-presence/packages.json). Declare pipes,
the native POSIX platform, no flags, FORCE_COLOR=2, TERM=dumb, TRAVIS="",
COLORTERM=truecolor and TEAMCITY_VERSION absent. A shared Boolean selects
CI between the empty string and absence.

| Release | CI | Operations after FORCE_COLOR for each stream | Level |
| --- | --- | --- | --- |
| 5.5.0 | Present | Test CI and TRAVIS presence | 1 |
| 5.5.0 | Absent | Test CI and TEAMCITY_VERSION presence, read COLORTERM | 3 |
| 6.1.0 | Either | Read TERM | 2 |

Thus a TERM read becomes reachable on this input domain in the newer
release. CI presence is irrelevant to the new result. Change TERM to xterm
in 6.1.0 and the presence-dependent outcome returns. Pinned Node agrees
with all six projections. No claim about access outside these paths follows.
