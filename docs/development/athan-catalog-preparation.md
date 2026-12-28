# Selected Athan catalog preparation

The prospective v1.1.0 candidate registry contains 15 recordings, with 12 normal
and three Fajr choices. It retains both Mishary defaults and adds 11 normal recordings and
two Fajr recordings. The two unselected Ahmed Khalaf normal candidates are
omitted. This selection fits the existing 16-entry limit.

The separate [public catalog v1.0.0](https://github.com/OpenAthan-Project/athan-audio/releases/tag/v1.0.0)
contains the approved Mishary pair, Ahmed Khalaf Fajr and Besim Azemi Fajr.
Those four entries retain their publication approvals here. The 11 Assabile
candidates remain unapproved; publishing the expanded set needs a new version
and verified redistribution evidence. Never replace public v1.0.0.

The [registry](../../release/athan-recordings.json) records exact source and
prepared SHA-256 hashes, sizes, credits, and transformations. MP3 files remain
outside Git. The [rights record](../../AUDIO-LICENSES.md#prospective-catalog-recordings)
distinguishes source terms, listening acceptance, and publication approval.

## Selected recordings

| ID | Recording | Role | Preparation |
| --- | --- | --- | --- |
| `mishary-normal` | Mishary Rashid Alafasy | normal | Existing approved bytes, unchanged |
| `mishary-fajr` | Mishary Rashid Alafasy — Fajr | fajr | Existing approved bytes, unchanged |
| `assabile-121` | Ali Ibn Ahmad Mala (Makkah) | normal | Tail trimmed, then converted to 44.1 kHz mono VBR |
| `assabile-150` | NurDin Hamza Al Maghriby | normal | 44.1 kHz mono VBR |
| `assabile-151` | Najee Qazaz | normal | 44.1 kHz mono VBR |
| `assabile-22` | Hassan Salah Baalul | normal | 56 kbps mono, 44.1 kHz; tail trimmed |
| `assabile-111` | Kamal Muhammad Al Marush | normal | 64 kbps mono, 44.1 kHz |
| `assabile-34` | Ezzedine Amarna | normal | 40 kbps mono, 44.1 kHz; tail trimmed |
| `assabile-3` | Rabeh Ibn Darah Al Jazairi | normal | 56 kbps mono, 44.1 kHz |
| `assabile-153` | Ahmad Al Amade | normal | 56 kbps mono, 44.1 kHz; tail trimmed |
| `assabile-168` | Hassan Khalfan | normal | 56 kbps mono, 44.1 kHz; tail trimmed |
| `assabile-169` | Saleh Al Nabet | normal | 56 kbps mono, 44.1 kHz |
| `assabile-172` | Nasser Al Abd Al Jabar | normal | 56 kbps mono, 44.1 kHz |
| `ahmed-khalaf-fajr` | Ahmed Khalaf — Fajr | fajr | 64 kbps mono, 44.1 kHz; no additional trim |
| `besim-azemi-fajr` | Besim Azemi, Malmö Mosque (Fajr) | fajr | 56 kbps mono, 44.1 kHz; no edge trim |

All 11 Assabile choices were selected and classified as normal Athan on
2026-11-24. The prepared 40 kbps Ezzedine Amarna version was accepted before
the requested quiet-tail trim. Ahmed Khalaf Fajr was selected on 2026-12-12.
Besim Azemi Fajr was accepted at its prepared hash on the same date.

Hamad Al Daghriri, Nasser Al-Qatami, Anuar Duman, and Waled Mahsas are
excluded. Nasser Al Abd Al Jabar is a separate selected recording.

## Converting the 16 kHz sources

IDs 121, 150 and 151 use 44.1 kHz to match the
[Voice Pyramid clock](../../firmware/esphome/components/voice_pyramid/README.md).
For ID 121, use the trimmed MP3 from the next section as input. Its SHA-256
is recorded in the registry's transformation field. For IDs 150 and 151,
use the original source MP3s. FFmpeg 8.0 encoded all three at variable
bitrate (VBR) with LAME quality 2.

```sh
ffmpeg -i INPUT.mp3 -map 0:a:0 -map_metadata -1 -vn -ac 1 -ar 44100 -codec:a libmp3lame -q:a 2 OUTPUT.mp3
```

The maintainer accepted these three conversions in a listening comparison
on 2026-12-23. Acceptance applies to the prepared hashes in the registry.
Seven other Assabile encodes still await listening review. ID 34 was
reviewed before trimming.

## Quiet-edge trimming

Preparation used FFmpeg 8.0. Quiet lead-ins and tails longer than two seconds
were detected at -45 dB, with 150 ms retained beside the recording.
Internal phrase pauses were preserved. No volume normalization was applied.
Analysis used the prepared audio and supplemental source-edge evidence.
Only the five tails below needed trimming. Neither new Fajr recording needed
an edge trim. The existing Mishary bytes were retained without changes.

| ID | Before duration, seconds | Keep until, seconds | Duration after trim, seconds | Prepared SHA-256 before trim |
| --- | ---: | ---: | ---: | --- |
| `assabile-121` | 204.544000 | 202.228375 | 202.248000 | `d2aad7b357c0b83c968ceb450c02624febb6c1a7272ce681aa22d88de497d3f4` |
| `assabile-22` | 185.688005 | 183.629005 | 183.653878 | `8ec88433daee6246544f3ced2fb5b89877b8363cee1b19ace89d24ba01e4251c` |
| `assabile-34` | 242.573061 | 240.499002 | 240.522449 | `654c0163857121a980608b0d2bff07fa4889ed1d5aa4efa21d458621c24a593d` |
| `assabile-153` | 180.636735 | 178.462268 | 178.481633 | `0cbb2cf8745e125a513e3694ff32c9bd6f4a8651c83e5b06094588cfb8c73d39` |
| `assabile-168` | 178.755918 | 175.708307 | 175.738776 | `cc21703c7b8b9cb77322ab6d33af68f436fdd32861aa64891d50c88259380d3a` |

Each trim starts at zero. The following command copies the retained packets.

```sh
ffmpeg -i UNTRIMMED.mp3 -t KEEP_UNTIL -map 0:a:0 -map_metadata -1 -c:a copy TRIMMED.mp3
```

The trimmed duration follows MP3 packet boundaries. Each trimmed file
preserves the input packets from the first packet through the cut. For ID
121 this check applies to the intermediate file before re-encoding. For
the other four recordings the trimmed file is the final candidate.

## Candidate validation

Use the [catalog commands](athan-library.md#prepare-and-review-recordings) with
the 15 exact MP3 files named by the registry. Candidate build and verification
check every file hash and length, both roles, and all 36 normal/Fajr pairs.
The largest pair is Ali Ibn Ahmad Mala (Makkah) and Mishary Fajr. Including
the 4096-byte header and 16-byte alignment, it uses 3,128,988 of 3,145,728
bytes, leaving 16,740 bytes before the protected dua banks.

All 15 prepared MP3s decoded without errors at 44.1 kHz. On-device sound
quality and runtime memory headroom still need testing. The registry can
build an unsigned candidate. The 11 Assabile additions remain unapproved for
publication. The two additional Fajr hashes were approved and published in
catalog v1.0.0 on 2026-12-28. New signing and publishing require separate approval.
