# Firmware release preparation

The [v0.12.0 notes](../releases/v0.12.0.md) cover curated regular/Fajr recordings
and the single Skip/Restore hold. Its
[source-bound qualification record](athan-release-qualification-2026-12-28.md)
separates observed AUDIO-Board results from versioned build measurements and
remaining physical limits.

[v0.11.0](../releases/v0.11.0.md) adds default-on signed automatic updates for
Atom, Waveshare Box V2 and Waveshare AUDIO-Board. The
[attended Box V2 record](automatic-update-hardware-2026-11-13.md) retains the
source-bound interruption, preservation, playback and continuous-hour results. The
[v0.10.0 preparation](v0.10.0-preparation-2026-11-10.md) records the speaker names,
finder and Quran UI candidate, merged-main builds and remaining qualification checks. The
[v0.9.0 preparation](v0.9.0-preparation-2026-10-27.md) retains its build evidence.
The [v0.8.0 preparation](v0.8.0-preparation-2026-10-20.md)
records the source, candidate validation and remaining qualification limits. The
[v0.7.0 preparation](v0.7.0-preparation-2026-10-17.md) retains source-bound phone
checks and limitations. The [v0.6.0 preparation](v0.6.0-preparation-2026-10-14.md)
retains its earlier review/build evidence. The previous
[release qualification report](release-validation-2026-10-10.md) records v0.5.0
production images, attended installation/update results and remaining limits.
The [v0.4.0 preparation record](v0.4.0-preparation-2026-10-07.md) records its
automated builds and physical-validation limits. The earlier
[release evidence](release-validation-2026-10-04.md) records reference-device
acceptance and public delivery for v0.3.0.
The earlier [preparation report](v0.3.0-preparation-2026-10-03.md) retains the
matched development measurements.

Upgrade-capable firmware also publishes signed application-only assets. Pass
`--signing-key PATH` (a private P-256 key outside Git) to the packaging command;
see the [upgrade contract and recovery requirements](firmware-upgrades.md).
Legacy five-asset releases remain supported, and the fresh-install manifest stays
schema 1.

The firmware repository builds and packages releases. The website consumes a
reviewed release; it never compiles firmware. The [installer contract](https://github.com/OpenAthan-Project/website/blob/main/installer/README.md)
retains schema v1. Profiles identify AtomS3R C126 + Voice Pyramid A167
(8 MiB flash), Waveshare Box V2 or screenless Waveshare AUDIO-Board
(both 16 MiB flash), all ESP32-S3
and the dual-2 MiB application / 3.5 MiB shared-audio layout.

The selected normal and Fajr recordings have a documented
[media approval](../../AUDIO-LICENSES.md). Packaging and uploading require a source
revision containing that approval and the exact approved MP3 files. Other private
test recordings, CI audio fixtures and historical recovery images are not release
inputs. This tooling never flashes or publishes. Once a qualified release is
explicitly published as stable latest, the website's automatic policy can adopt
it after validation. See the [current release evidence](release-validation-2026-10-10.md).

## Prerequisites

Use Git, Python 3.13, CMake, a C++20 compiler, and the pinned
[ESPHome environment](../../.github/workflows/README.md). Linux also needs OpenSSL
development headers. On macOS use the documented constraints file. Install the
requirements from the source revision being released; the checks reject dependency
drift. Uploading additionally needs authenticated `gh` access to
`OpenAthan-Project/openathan` (`gh auth status --hostname github.com`).

Paths below are examples; use new directories outside the repository. Commands
read only committed source. Local changes and ignored settings are not incorporated.
The operator must trust the selected source revision: builds execute its build
configuration and production audio-validator source.
Git source archives omit the developer-only `.claude/skills` aliases through
committed export attributes. Release extraction still rejects any symlinks or
special files present in the archive.

## Build an exact commit

```sh
python tools/release.py build --commit <full-40-character-commit-sha> \
  --output-dir /tmp/openathan-build
```

The command exports source to a fresh staging directory and compiles the registered production configuration. The default remains
`firmware/esphome/openathan.yaml`; pass
`--hardware waveshare-esp32-s3-touch-lcd-1_85c-box-v2` for
`firmware/esphome/waveshare/production.yaml`, or
`--hardware waveshare-esp32-s3-audio-board` for
`firmware/esphome/waveshare-audio-board/production.yaml`. Every supplied build
must use the same source commit. It checks dependency pins, ESP32-S3 image
checksums/digests, the actual factory partition table, empty initial NVS, matching
factory/OTA application payloads, and the 1,572,864-byte application budget.
No audio is required. Output includes both images, the source archive, build record,
compile log and compiled evidence. Preserve this directory locally through packaging;
raw evidence may contain local paths and is never uploaded.

A failed operation leaves no finished output directory. Choose a fresh directory
for retry. A build record reports byte counts and remaining budget; static RAM
measurements do not establish runtime heap/PSRAM headroom. Builds are traceable to
source and toolchain pins; byte-for-byte reproduction across hosts is not claimed.

## Package reviewed recordings

First review both tracks' redistribution rights, attribution, content and quality.
Commit their exact hashes and approval in [the registry](../../release/recordings.json)
and document those hashes and rights in [AUDIO-LICENSES.md](../../AUDIO-LICENSES.md).
Then build that source revision. Packaging reads this committed metadata, not
later working-tree edits. The registry always lists `normal` then `fajr`; each
approved entry requires `sha256`, HTTPS `source` and `license` URLs, `attribution`,
and `approved: true`. Approval records human review; tooling cannot establish rights.

```sh
python tools/release.py package --build-dir /tmp/openathan-build \
  --tag "$RELEASE_TAG" --normal /path/to/normal.mp3 --fajr /path/to/fajr.mp3 \
  --signing-key /private/path/release-signing-key.pem \
  --output-dir /tmp/openathan-bundle
```

Before running this example, set `RELEASE_TAG` to a new, unused `vX.Y.Z` version
matching `release/firmware.json` and the official YAML project version in the
selected source. Do not reuse or move an existing release tag. Packaging
preserves MP3 bytes, checks their approved hashes, builds the
shared partition, and executes the production C++ audio-format validator from the
source commit. Format/hash validation does not decode MP3 or replace listening tests.

Single-board upgrade-capable releases contain seven assets. Combined Atom/Box
releases contain thirteen: retain the seven Atom names below and add six Box files
prefixed `waveshare-box-v2.`. Both manifests reference the same `athan-audio.bin`.
Pass `--waveshare-build-dir /tmp/openathan-waveshare-build` when packaging the Atom
build to produce the combined bundle. The two builds must share an exact commit.
Add `--audio-board-build-dir /tmp/openathan-audio-board-build` for a three-board
bundle with nineteen assets. Its six AUDIO-Board files use `waveshare-audio-board.`;
the same audio image is shared by all boards. Each board has its own manifest,
factory, OTA, signed descriptor, checksums and build report; Atom filenames and
signed schema 1 remain compatible. Image validation checks each application's
embedded hardware identity so the two 16 MiB boards cannot be cross-labelled.

For an approved dua release, also pass `--dua /path/to/approved-dua.mp3`.
The Atom/Box bundle then has fifteen assets, or twenty-one with the AUDIO-Board:
`dua.json` and `dua.mp3` join the existing names. The shared audio image contains
one committed dua bank,
while the signed descriptor binds Wi-Fi installation to this exact release.
The original two-track header and Athan bytes are unchanged. Legacy bundles
without the optional bank remain supported. See the [dua contract](dua.md).

The Atom assets are:

| Asset | Purpose |
| --- | --- |
| `manifest.json` | Installer schema v1, source commit, layout, sizes, hashes and license link |
| `firmware.factory.bin` | Fresh-install firmware, starting at offset zero |
| `athan-audio.bin` | Exactly 3.5 MiB at `0x410000`, outside the application |
| `firmware.ota.bin` | Application-only update, matching the factory application's bytes |
| `upgrade.json` | Signed version/source/compatibility and application-size/hash descriptor |
| `SHA256SUMS` | SHA-256 of the other six files |
| `build-report.json` | Public source/toolchain identity and capacity measurements |

Only factory and audio appear in the fresh-install manifest's two parts. The
device updater consumes the separate signed descriptor and OTA application;
the website importer validates both installation and signed upgrade assets. Legacy
releases without upgrade identity retain the five-asset contract and four-file
checksum list. The report excludes raw logs, credentials and personal paths.
Existing outputs and symlink files are rejected; regenerate a changed bundle
into a fresh directory.

### Phone setup capability

The optional installer-manifest field `phoneSetup: 1` declares that this source
supports first-run setup over the speaker's setup Wi-Fi, including setting a
speaker password, joining home Wi-Fi and continuing on the local speaker page.
On the reference displays, it also includes the setup Wi-Fi QR and the later
webpage QR, hostname and current IP address for finding the page again.
Packaging copies this capability only from an explicit `phoneSetup: 1` in the
selected commit's [release configuration](../../release/firmware.json), for all
production profiles. Draft upload checks it against that same committed value.
Omitting the field preserves the legacy manifest; other values are rejected.
The tool never infers support from a version number or a newer working tree.

The website must offer phone setup only after validating a release manifest with
this capability. Older published bundles remain unchanged and use their existing
computer setup flow. This capability flag alone does not publish firmware or
enable phone setup on an older release.

## Upload a draft

Rebase and review the implementation before its PR; merge is a separate decision.
For release preparation, the selected source must be on `main` and its latest
main-push Firmware CI run must have passed. Deliberately create and push the
version tag at that exact commit before uploading, after checking it is unused:

```sh
git tag -a "$RELEASE_TAG" <full-40-character-commit-sha> -m "OpenAthan $RELEASE_TAG"
git push origin "refs/tags/$RELEASE_TAG"
python tools/release.py upload-draft --bundle /tmp/openathan-bundle
```

The upload command never creates or moves a tag. It revalidates local files and
committed media approval, checks the remote tag and main ancestry, and uses
`gh release create --draft --verify-tag --latest=false`. It uploads the validated
bundle assets and downloads them to verify exact bytes. There is no automatic publication
or background upload from CI.

After a network failure, rerun the same command. It reconciles the existing draft
and uploads only missing files. Identical assets are retained; changed, unexpected,
partially accepted or duplicate assets stop the command for operator review. It
never uses `--clobber` or modifies a published release. Do not publish or edit the
draft concurrently with upload; the command rechecks state but remote changes are
not an atomic transaction.

Success reports the draft URL and manifest SHA-256. Review applicable physical
installation, interruption/recovery and scheduled-playback evidence against the
candidate. Reuse accepted evidence within its source limits and identify untested
changes; do not infer physical acceptance from CI. Record public evidence and
limitations, then explicitly approve publication and stable latest selection.
Draft upload does neither automatically.

Both device discovery and the website's automatic mode follow stable latest.
Publishing it authorizes website adoption after artifact/source/hash and website
checks pass; no per-release catalog PR is needed. The generated review flags
record that human publication policy rather than proving physical qualification.
A reviewed catalog PR is still used for a persistent manual pin/rollback or
disabling fresh installation. See the [website deployment policy](https://github.com/OpenAthan-Project/website/blob/main/deployment/README.md).
Speakers with automatic updates enabled can install a newer stable release in
a safe gap. Speakers on firmware without automatic installation need one
preserving manual or USB update first. Website adoption makes the release
available through the installer; the speaker's own saved update policy controls
installation. Owners can still choose **Install update** on the authenticated
device page.

## Validation

Run the host and Python suites using the [CI guide](../../.github/workflows/README.md).
Release tests use synthetic non-executable firmware and non-decodable audio in
temporary directories, plus mocked GitHub responses. Nothing is uploaded or flashed.

CI also checks producer-generated files with the actual website validator from the
commit and file hash in [installer-contract.json](../../release/installer-contract.json).
To reproduce, use Node 24.19.0 and a checkout of that website commit:

```sh
python tests/check_installer_contract.py --website /path/to/pinned-website
```

The firmware workflow remains read-only and does not publish build artifacts.
