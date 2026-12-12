# Unchanged node-notifier dependency subpath

Target: complete node-notifier5.4.0/lib/checkGrowl.js, invoked through its exported
function with explicit `{host:'127.0.0.1',port:23053}` and an interpreted callback.
The entire installed package remains available without source rewrites. This is
an internal package subpath, not coverage of node-notifier's platform notification
entry point, its complete dependency graph, or arbitrary input configurations.

[Scout and exact provenance](agent-tasks/P039-package-timers/target-scout.md) retain
source/manifest hashes and the Yarn-cache checksum verified against yarn.lock.
No package/lifecycle code executes natively. Pinned native compatibility fixtures
exercise Node builtins with transport intercepted; they do not run this target.

The original536-byte helper derives port/host, calls net.connect(port,host), sets
a100ms idle timeout and registers connect/error callbacks. Both callbacks later
call socket.end and report a Boolean to their caller. P039 advances the startup
prefix through caller return and deferred symbolic submission, retaining the
unrefed timer and callbacks. Accepted submission remains pending; immediate
failure retains P038's explicit cleanup frontier. Neither callback/end path nor
a completed Growl availability result is claimed. The helper has no timeout
listener: configuring the timer does not itself make a timeout callback close it.

The first real CLI red reached the exact unchanged helper's positional connect
frontier before socket return. Generic positional/timeout semantics replace that
stop; no filename/function-name recognition enters the VM. Original HostCall
arguments, dynamic source origins, socket/timer aliases and roots.program byte
identities support downstream attribution. They do not supply npm grants/policy.

Default localhost remains a DNS frontier, while explicit IPv4 is a declared caller
input. Broader config errors, full connection/error/timeout/close delivery, end
and transport completion, retries and all-timeline proofs remain open. The next
actual callback frontier must be measured rather than inferred from registration.


P040 adds selected completion histories under the shared HTTP/TCP horizon.
On full-duplex success, the actual unchanged connect listener executes and stops
at its socket.end lookup, before the caller's availability callback. Failure and
partial flags remain earlier typed frontiers; waiting retains the pending timer
and callbacks. Source and package bytes are unchanged. This is measured progress
into one dependency callback, not a completed availability result or package-wide
capability claim. Timer expiration and close remain outside the provider set.


P041 supports the first empty end in that fresh full-duplex socket state. The
unchanged helper now executes its user's callback with null,true after end has
locally queued shutdown and returned. Source bytes remain unchanged. Caller
callback effects and its dynamic parent (the real dependency connect activation)
are inspectable. P042 lets normal caller return continue through ready and the
fresh read(0) prefix, returning from completion with input registration pending.
If the caller throws or stops, that earlier result is retained. Pending
shutdown does not prove syscall success, remote service response or clean close.
Waiting, submission/completion failure and partial-flag paths do not run the
availability callback. The default localhost/DNS and broader package boundaries
remain open; this is still one explicit-input package subpath.


P042 retains pending read and shutdown after the actual callback reports true;
the generic scheduler can then drain real queued jobs and select a second existing
HTTP/TCP event within the declared horizon. It neither observes incoming bytes nor
proves that the reported service is usable. P043 adds the selected shutdown
callback and queued writable finish at horizon2. Timers, data and close can
compete in omitted future schedules; this remains one explicit-input dependency
subpath, not package-wide behavior or supply-chain policy enforcement.


P043's second arrival may consume the helper's pending shutdown and complete
writable finalization, leaving input and timer work unresolved. Its earlier
cb(null,true) is unchanged and still only the package's own report. The ignored
native shutdown status cannot justify successful syscall or service claims.

## P062 conditional transitive submission

The [CLI tests](../test/node-notifier-startup.spec.ts) load an authored
desktop-fixture application, its status-indicator package, and an unchanged
node-notifier 5.4.0 inside that package's node_modules. All three manifests
and interpreted source files have checked byte identities. The wrapper loads
the real checkGrowl helper before testing CHECK_STATUS. The disabled branch
proves that loading this helper alone does not submit a connection here.

| Declared condition | Terminal history within this experiment |
| --- | --- |
| Disabled | Normal return, no net operations, host flag unresolved |
| Enabled, localhost | net.connect entered, DNS unsupported before submission |
| Enabled, IPv4, rejected | Immediate submission failure with incomplete cleanup |
| Enabled, IPv4, accepted, no completion | Pending socket |
| Selected completion failure | Unfinished failure handling |
| Selected partial readable or partial writable state | Two distinct unfinished histories |
| Selected full duplex success | Helper calls end and the wrapper reports availability |

Horizon zero supplies 127.0.0.1 only, so it retains disabled, rejected and
pending outcomes. Horizon one adds an independent host choice and a possible
completion, for eight histories. The modeled port is 23053. The CLI graph
retains the direct helper, calling wrapper and application activations at
connect. The returned socket links that call to deferred submission, after
the wrapper has returned. A separately delivered completion runs a fresh
listener. Successful callback delivery does not establish shutdown, peer
reads or timeout handling. This experiment does not execute the package
natively or send traffic.
