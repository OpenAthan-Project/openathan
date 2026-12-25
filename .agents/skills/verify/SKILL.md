---
name: verify
description: "Drive OpenAthan’s device-local web UI in Playwright to verify first-run prayer setup, Today, speaker naming, Athan recordings or Quran controls and capture browser evidence for a change."
---

# Verify OpenAthan

Read the [feature map](features/README.md) first. Use this driver for the local speaker UI.
The [separate phone bootstrap](../../../tests/phone_setup_ui.test.cjs), USB console,
physical controls and public website are outside these journeys. Never point this
runner at a speaker. Hardware work has its own runbooks in [AGENTS.md](../../../AGENTS.md).

## Launch

From the repo root use the [browser prerequisites](../../../web/device-ui/README.md#browser-validation)
(CMake, C++ compiler, Node with npm, OpenSSL development headers on Linux).
Use the [CI Node version](../../../.github/workflows/firmware.yml) when available.
Rebuild the host adapter and reuse matching dependencies and browsers.

```sh
cmake -S . -B build
cmake --build build --target digest_test_bridge
# On first use or after pins change
(cd web/device-ui && npm ci --ignore-scripts && npx playwright install chromium webkit)
```

Each command below launches and tears down its own app. The [browser suite](../../../tests/device_ui.test.cjs)
serves this checkout's HTML, JS and CSS on a new `127.0.0.1` port. It creates a
fresh headless browser profile and supplies synthetic Digest credentials to the
host build of the firmware verifier. No saved profile, database, environment secrets
or migration is required. The simulated device starts in memory with the scenario's
settings and capabilities. Parallel runs can share a prepared build. Finish installs
and builds before driving. Allow local binds and browser launch in the execution environment.

## Doctor

```sh
.agents/skills/verify/run doctor
```

Start here and repeat on unexpected results. Require a single pass and
`Verified evidence`. This checks the installed Playwright pin, the fixture's own URL,
Digest challenge and authenticated access, rendered `openathan-test.local`,
`Ready to play`, an enabled visible `Skip Asr today` and zero writes. That hostname
is display text. Do not navigate to it. If setup fails, check the log, adapter,
browser install and loopback permissions before retrying.

## Drive

```sh
.agents/skills/verify/run skip
.agents/skills/verify/run skip webkit
```

The [executable helper](run) selects one named Node test per run. Start with Chromium,
then repeat browser-dependent checks with `webkit`. Use every command in the relevant
[feature guide](features/README.md). For example, Skip and Restore both use `#skip`.
Wait for `#readiness-text` and the current timetable row to change before claiming success.
For unmapped behavior, add a focused case to the same harness and update the map.

## Evidence

The helper prints a unique directory under `$TMPDIR` (fallback `/tmp`). Set
`OPENATHAN_PROOF_ROOT` to an existing absolute private directory outside Git for
longer retention. Keep the path with each result.

- `run.txt` records revision, relevant working changes, versions, case and Node exit.
  `test.tap` records the fixture URL, assertions on failure and pass count.
- The browser subdirectory contains `final.png` and `trace.zip`. Review the action,
  DOM snapshots and network payloads in the trace. The final frame can be several
  steps past the state under test. To inspect locally, set `proof` to the printed
  **Verified evidence** directory and run
  `web/device-ui/node_modules/.bin/playwright show-trace "$proof/trace.zip"`.
  Keep traces private because they can include authentication traffic.
- Exercise actual controls. Verify the result with rendered feedback and independent
  effects such as a posted occurrence, a subsequent status read or a reload.
  Check for unexpected requests and duplicate writes even on preview or cancel paths.
  Use fixtures only at external boundaries. Never set UI internals to obtain a pass.
- Report the case, browser, observations, evidence path and any missing precondition.
  The API, clock transitions, catalogs, playback and installation are simulated.
  Browser evidence establishes no live network, flash persistence, timing, audio,
  hardware or release result.

## Cleanup

Wait for the command to exit on success or failure. The harness closes its browser,
temporary profile, HTTP connections, listener and Digest process. In-memory state
expires with the worker. Keep the proof directory and shared build/browser caches.
After an interruption, check the logged port and process ancestry before stopping
only a surviving process from this invocation. Never kill by name. Confirm the trace,
screenshot and TAP log still exist after teardown.
