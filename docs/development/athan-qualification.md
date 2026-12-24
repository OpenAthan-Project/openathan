# Private Athan catalog qualification on AUDIO-Board

This maintainer variant prepares a private listening and runtime qualification
session for the Waveshare ESP32-S3-AUDIO-Board. Build preparation does not connect
to a device, install firmware, change settings or play audio. Candidate media
remains unapproved for publication; listening and runtime results do not grant
redistribution permission. Do not publish this application or its private feed.

## Boundaries

`firmware/esphome/waveshare-audio-board/athan-qualification.yaml` includes isolated
development settings, disables both firmware update transports, and compiles the
separate `openathan_athan_qualification` adapter. It accepts one fixed RFC1918 IPv4
HTTPS origin, its CA and a P-256 signing public key different from production.
Other boards and mixed qualification adapters are rejected. Production and ordinary
isolated builds exclude the component, test trust and
`OPENATHAN_ATHAN_QUALIFICATION_V1` marker; release packaging rejects the marker.

The existing `AthanMedia` installer remains the only owner of its Record/Phase
journal, catalog validation, admission window, PSRAM staging, cancellation,
protected dua boundary, writes, readback and reboot repair. Only this variant uses
`oa_athan_test`; it must never open production `oa_athan`. Settings, network,
setup and prayer-consumption records use the existing isolated development
namespaces. The test journal does **not** isolate the physical audio partition.

Dua keeps production signature verification and existing startup guards. The
private Athan feed cannot supply dua or firmware. It exposes only the staged
catalog and its listed MP3 routes, uses a private CA, and keeps redirects under
the exact configured origin. The helper never connects to speakers.

## Prepare private trust and media

Use the pinned prerequisites in the [CI guide](../../.github/workflows/README.md).
Keep private trust, recordings, generated images, secrets and reports outside Git.
Use a new mode-700 private directory and a workstation LAN IPv4 address reachable
by the test speaker. Do not use a public host or disable certificate checks.

```sh
python tools/athan_qualification.py init \
  --directory "$PRIVATE_FEED" --address "$LAN_IPV4" --port 8443
python tools/athan_catalog.py verify --candidate --bundle "$CANDIDATE_BUNDLE"
python tools/athan_qualification.py stage \
  --directory "$PRIVATE_FEED" --commit "$CANDIDATE_COMMIT" \
  --bundle "$CANDIDATE_BUNDLE"
```

`CANDIDATE_COMMIT` is the full exact source commit containing the reviewed
`release/athan-recordings.json`. The helper checks its registry, canonical unsigned
payload, every size/hash and the protected audio limit before signing with test
trust. It never changes registry approval flags or relaxes production catalog
commands. Each feed stages one immutable candidate. Generated private keys stay
outside firmware; only the public signing key and CA enter this application.

The profile's three `athan_qualification_*` secrets are the origin, `ca_file` and
`public_key_file` values printed by `init`. Store those in the private build's
secrets file. Compile with a non-`development` exact `OPENATHAN_BUILD_COMMIT`, the
same pinned toolchain used for the unchanged AUDIO-Board production baseline,
and the qualification profile. Run `esphome config` before compiling. Run
`tools/check_feasibility.py` against both images and their compile logs; record
actual OTA byte delta, remaining 1.5 MiB budget, 2 MiB slot headroom and static RAM.
Both OTA slots and the 3.5 MiB shared audio partition remain unchanged.

Only retained, verified real recordings belong in an attended hardware package.
CI fixtures produced by `prepare_ci.py` are synthetic, non-decodable and
compile-only. Never install or play them. The helper stages catalogs and MP3s;
it does not synthesize a replacement shared-audio image.

## Gate a later attended device session

Before any separately authorized hardware work, follow the current
[scheduler validation](../../firmware/esphome/scheduler/VALIDATION.md) and
[provisioning hardware](../../firmware/esphome/provisioning/HARDWARE_TEST.md)
runbooks and reidentify the exact board, MAC, installed source, live application
and boot slot, boot confirmation/security state and maintenance ownership.
Require an idle speaker and no interrupted production or test replacement.
Retain a fresh compatible application-only recovery artifact.

Capture a **fresh current complete 3.5 MiB shared-audio snapshot** at flash
`0x410000`, with a full SHA-256 and separate hashes for the first `0x300000` bytes
and the protected last `0x80000` bytes (dua banks, flash `0x710000..0x78ffff`).
Confirm the installed pair and valid header from that snapshot, retain the
production settings/history and `oa_athan` receipt evidence, and archive all
snapshots privately. Historical full-flash backups are not settings/history or
media recovery for a current session.

`upgrade_transition.py` now includes `oa_athan` in its production NVS preservation
evidence. Its existing production-restoration plan rejects this qualification
marker, and its bootloader-qualified plan accepts only the existing upgrade
qualification marker. Neither path installs this Athan image unchanged, and its
apply path deliberately cannot restore shared audio. Do not add a permissive
planner flag or treat an application-only restoration as media restoration.

Before installation, separately review an exact application-only USB plan using
the fresh snapshot's selected application slot, full image hash and readback
bounds. Also review the explicit bounded media restoration plan: restore only the
pre-test first `0x300000` bytes at `0x410000`, verify those bytes exactly, and prove
both protected dua-bank hashes and all other regions/production records unchanged.
Do not write the full historical NVS, bootloader, OTA metadata, inactive application
slot or dua banks. This runbook intentionally does not provide an unreviewed audio
write command. If the required exact preservation/restoration plan is unavailable,
stop before installation. There is no device write in build preparation.

An active `oa_athan_test` receipt must survive disconnects and resets until the
same exact qualification application repairs or completes the replacement. Normal
test cleanup does not erase this namespace; never manually clear an interrupted
write receipt to get a ready status. Rebind failed repair with its original
firmware and signed catalog. Restore the reviewed pre-test media and compatible
production application before returning the speaker to normal use, then verify
current production records without restoring older prayer history.

## Observe and record

For an authorized session, start the private feed explicitly:

```sh
python tools/athan_qualification.py serve --directory "$PRIVATE_FEED"
```

Use the existing authenticated device UI/API to load the catalog, select a regular
and Fajr pair and monitor the normal installer. Loading the catalog never queues a
replacement. Keep boot confirmation, activation, healthy dua startup, playback
idle, maintenance admission and the safe prayer window intact. Do not move clocks
or replay production consumption history to satisfy admission.

`GET /api/athan` includes a `qualification` object with identity, current free and
largest internal/PSRAM blocks, minimum internal heap and the minimum observed
worker stack free bytes. Capture at idle, catalog fetch, pair staging, write,
reboot, each full playback, network/UI activity and final idle. These observations
are test instrumentation; a successful compile or static RAM count is not runtime
headroom evidence. Record the sampling interval and peak phases that may be missed.

Record physical listening separately from HTTP telemetry: exact normal/Fajr IDs
and hashes, complete clear playback, sample rate, volume/output path, Stop and
subsequent playback behavior. Exercise the chosen pair matrix and bounded
concurrent activity, then negative signature/hash/truncation/disconnect scenarios
with the helper's `offer --fault` controls. `--delay` allows bounded chunk delay
or a stall; do not imply those helper settings are automated hardware tests.
Interruption recovery and fresh restoration require their own attended evidence.
Stop the feed when finished and retain the exact source, trust hashes, compiled
application hash, media hashes, memory observations, settings/history evidence and
restoration readback report. Do not claim public release readiness from this
private qualification build.
