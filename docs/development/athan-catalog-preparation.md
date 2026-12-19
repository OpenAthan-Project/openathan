# Selected Athan catalog preparation

The candidate registry contains 15 recordings, with 12 normal and three Fajr
choices. It retains both Mishary defaults and adds 11 normal recordings and
two Fajr recordings. The two unselected Ahmed Khalaf normal candidates are
omitted. This selection fits the existing 16-entry limit.

The [registry](../../release/athan-recordings.json) records exact source and
prepared SHA-256 hashes, sizes, credits, and transformations. MP3 files remain
outside Git. The [rights record](../../AUDIO-LICENSES.md#prospective-catalog-recordings)
distinguishes source terms, listening acceptance, and publication approval.

## Selected recordings

| ID | Recording | Role | Preparation |
| --- | --- | --- | --- |
| `mishary-normal` | Mishary Rashid Alafasy | normal | Existing approved bytes, unchanged |
| `mishary-fajr` | Mishary Rashid Alafasy — Fajr | fajr | Existing approved bytes, unchanged |
| `assabile-121` | Ali Ibn Ahmad Mala (Makkah) | normal | Original 16 kbps mono, 16 kHz; tail trimmed |
| `assabile-150` | NurDin Hamza Al Maghriby | normal | Original 16 kbps mono, 16 kHz |
| `assabile-151` | Najee Qazaz | normal | Original 16 kbps mono, 16 kHz |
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
The other Assabile prepared encodes still need listening review.

Hamad Al Daghriri, Nasser Al-Qatami, Anuar Duman, and Waled Mahsas are
excluded. Nasser Al Abd Al Jabar is a separate selected recording.

## Quiet-edge trimming

Preparation used FFmpeg 8.0. Quiet lead-ins and tails longer than two seconds
were detected at -45 dB, with 150 ms retained beside the recording.
Internal phrase pauses were preserved. No volume normalization was applied.
Analysis used the prepared audio and supplemental source-edge evidence.
Only the five tails below needed trimming. Neither new Fajr recording needed
an edge trim. The existing Mishary bytes were retained without changes.

| ID | Before duration, seconds | Keep until, seconds | Final duration, seconds | Prepared SHA-256 before trim |
| --- | ---: | ---: | ---: | --- |
| `assabile-121` | 204.544000 | 202.228375 | 202.248000 | `d2aad7b357c0b83c968ceb450c02624febb6c1a7272ce681aa22d88de497d3f4` |
| `assabile-22` | 185.688005 | 183.629005 | 183.653878 | `8ec88433daee6246544f3ced2fb5b89877b8363cee1b19ace89d24ba01e4251c` |
| `assabile-34` | 242.573061 | 240.499002 | 240.522449 | `654c0163857121a980608b0d2bff07fa4889ed1d5aa4efa21d458621c24a593d` |
| `assabile-153` | 180.636735 | 178.462268 | 178.481633 | `0cbb2cf8745e125a513e3694ff32c9bd6f4a8651c83e5b06094588cfb8c73d39` |
| `assabile-168` | 178.755918 | 175.708307 | 175.738776 | `cc21703c7b8b9cb77322ab6d33af68f436fdd32861aa64891d50c88259380d3a` |

Each trim starts at zero. The stream-copy command is:

```sh
ffmpeg -i UNTRIMMED.mp3 -t KEEP_UNTIL -map 0:a:0 -map_metadata -1 -c:a copy PREPARED.mp3
```

The final duration follows MP3 packet boundaries. Retained packet hashes match
a contiguous prefix of the untrimmed input. The first packet is preserved.
The registry binds the final bytes and hash to each trim.

## Candidate validation

Use the [catalog commands](athan-library.md#prepare-and-review-recordings) with
the 15 exact MP3 files named by the registry. Candidate build and verification
check every file hash and length, both roles, and all 36 normal/Fajr pairs.
The largest pair is Saleh Al Nabet and Mishary Fajr. Including the 4096-byte
header and 16-byte alignment, it uses 3,111,900 of 3,145,728 bytes, leaving
33,828 bytes before the protected dua banks.

All prepared MP3s decoded without errors. These checks do not establish
on-device sound quality or runtime memory headroom. The added entries remain
unapproved for publication. The registry can build an unsigned candidate;
signing and publishing require separate approval.
