# Curated Athan release qualification — 2026-12-28

The merged runtime is `60290d086c2c48ddea4fa93f705073a4458ec5eb`.
The private AUDIO-Board qualification variant is
`ab6ae67dd6f92b4d6863c41307983e8585104d16`, retained in
[PR #80](https://github.com/OpenAthan-Project/openathan/pull/80). Its isolated
records and transport/instrumentation are excluded from production. Later main
commits add developer skills and UI test evidence; the v0.12.0 preparation changes
version metadata and release authoring records without changing the runtime.

## Observed AUDIO-Board results

- The listener confirmed clear regular Makkah playback throughout its ending and
  comfortable test volume. The listener also confirmed a real scheduled Ahmed
  Khalaf Fajr played clearly; full event telemetry was not captured for Fajr.
- An attended power cut during payload programming left a verified new prefix,
  erased trailing payload and an uncommitted header. The unchanged qualification
  app repaired the same retained request automatically. Readback verified exact
  selected recordings and preservation of settings, history, firmware slots,
  boot/partition metadata and protected dua media. Preferred recordings were
  restored through the ordinary installer. Complete intermediate repair and
  peak-memory telemetry was not captured.
- A production application-only install was independently verified. Normal
  authenticated status, Today and Settings pages, and actual GitHub catalog
  loading passed. The device accepted the production signature and all four
  entries in public catalog v1.0.0. Chrome rendered 390px and 1280px viewports;
  draft recording choices displayed credits and enabled the explicit Install
  action. No browser mutation, recording replacement or playback was requested.
- A separately authorized supported USB password replacement affected only the
  normal password record. Paired post-test reads preserved Wi-Fi, all other
  production/test preferences, the media journal, complete shared audio and
  protected dua banks. Current prayer history was retained. The original
  qualification application and its independent test settings/login were
  restored after the production smoke.

The tested production application SHA-256 is
`9ba1691503d80369619c734d5671f904365c330f877deca10d1e043d863187a9`.
Private raw scope images, credentials, endpoints and diagnostic logs remain
outside Git. These observations do not approve redistribution of the private
Makkah candidate or imply that it is in the public catalog.

## Build evidence and release boundary

The matched production baseline at source 60290d0 used Python 3.13, ESPHome
2026.9.0, ESP-IDF 5.5.5, esp-14.2.0_20260121 and tzdata 2026.4:

| Profile | Baseline OTA bytes | Remaining 1.5 MiB budget | Free in 2 MiB slot |
| --- | ---: | ---: | ---: |
| AtomS3R / Voice Pyramid | 1,464,992 | 107,872 | 632,160 |
| Waveshare Box V2 | 1,468,784 | 104,080 | 628,368 |
| Waveshare AUDIO-Board | 1,432,704 | 140,160 | 664,448 |

These are baseline measurements, not measurements of the new versioned binaries.
Release preparation rebuilds all three profiles and records current measurements,
deltas and source identity in their generated build reports. Both application
slots and the separate 3.5 MiB shared-audio partition remain unchanged.

Exact v0.12.0 images have not received a new physical installation or power-cut
matrix. This preparation reuses the runtime evidence above within its source
limits. Atom/Box V2 have automated build/capacity coverage; no new physical claim
is made for them. Public GitHub MP3 replacement was not repeated during the
production metadata/UI smoke. Full runtime heap/fragmentation peaks, overnight
reliability and physical-phone/Safari qualification remain outside this record.
The [Skip/Restore validation](skip-toggle-validation-2026-11-13.md) retains its
own source-bound results and remaining physical checks.

The [public catalog repository](https://github.com/OpenAthan-Project/athan-audio)
owns published version v1.0.0 and its approved four-entry registry. The expanded
15-entry registry here is a prospective v1.1.0 candidate; its 11 Assabile entries
remain unapproved. Published catalog versions and assets must never be replaced.
Firmware merge, tag/draft creation, publication and verified website adoption
remain separate release steps.
