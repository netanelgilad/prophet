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
