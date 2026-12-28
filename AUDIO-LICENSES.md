# Release recording rights and attribution

The project maintainer approved Fajr on **2026-09-28** and the current replacement
normal recording on **2026-10-01**, following review of AlAdhan / Islamic Network's
written permission for offline
bundling and redistribution in a free application without ads or in-app purchases.
On **2026-10-18**, the maintainer approved the supplied dua recording and confirmed
the same source and permission basis. The
[recording registry](release/recordings.json) binds these decisions to the exact
MP3 bytes. Public release also requires physical qualification.

## Permission basis

In [Islamic Network discussion 255](https://community.islamic.network/d/255-permission-to-bundle-an-adhan-audio-file-in-our-android-app-nurafiq),
the developer asks whether an Adhan file may be bundled for offline playback,
whether attribution is required, and whether redistribution has restrictions for
a free app without ads or in-app purchases. The reply permits bundling, requires
no attribution and states no restrictions.

[Discussion 266](https://community.islamic.network/d/266-permission-to-bundle-the-download-adhans-set-in-an-ad-supported-free-app)
also addresses Mishary recordings and confirms no restriction from Islamic
Network's side. The recordings retain their respective copyrights. This project
approval relies on the provider's published permission; it does not assert
ownership of the recordings or place them under the software or documentation
license. Keep the audio freely accessible when distributing OpenAthan under this
approval. Review materially different distribution terms separately.

## Approved recordings

All three files were supplied by the maintainer as compressed MP3s, with
[AlAdhan's download page](https://aladhan.com/download-adhans) identified as their
source. Exact upstream variants and the original compression settings were not
recorded. Packaging preserves the supplied bytes without further transcoding,
normalization or trimming. Files remain outside Git.

| Role | Supplied file | Bytes | SHA-256 |
| --- | --- | ---: | --- |
| Normal | `Adhan-Mishary_compressed.mp3` | 1,115,496 | `7db84d037f1643c17834bd5052da504f10c0781da334426123f71cf7ba4ea2cb` |
| Fajr | `Adhan-Fajr-Mishary_compressed.mp3` | 1,768,332 | `2005993def65a985d6c68fa8a327e2d504f328261cba9f893b2912038fe980e6` |
| Dua | `Adhan-Dua_compressed.mp3` | 97,700 | `e012c265ed388b72c28216528c583035643401737de6fbfc69aad486268b5c49` |

The replacement normal recording was selected by the maintainer, who confirmed
the same AlAdhan source and existing permission basis. It is approximately
233.55 seconds long; the supplied bytes replace the 257.15-second normal selection
approved on 2026-09-29. Fajr is unchanged. Previously published release assets
retain their original recording selection.

The dua recording was approved as supplied, without further compression. It is
approximately 21.45 seconds long, 44.1 kHz stereo MP3 and fits the existing 252 KiB
optional-media limit. The maintainer confirmed the same AlAdhan / Islamic Network
source and permission basis as the Athan recordings. Its reciter and exact
upstream variant were not independently identified; do not infer them from the
Athan credits. A subsequent [automated text check](docs/development/dua-qualification-validation-2026-10-19.md)
matched the reference wording. On-device listening and qualification remain
separate from that check and this approval of the supplied recording and permission
basis.

Although the provider does not require attribution, retain this credit with the
recordings:

> Adhan and Fajr Adhan recited by Mishary Rashid Alafasy. Audio source:
> AlAdhan.com / Islamic Network. Supplied as compressed MP3s; copyright remains
> with the respective rights holders.

> Dua after Athan. Audio source: AlAdhan.com / Islamic Network. Supplied as a
> compressed MP3; copyright remains with the respective rights holders.

## Changes and release validation

Review replacement recordings before changing their approval or hashes. Record
the source, permission, attribution and transformations here and commit the review
before building a release candidate. Packaging reads approval from that committed
revision. Hash and format checks bind the review to supplied bytes; audible
quality, correct Fajr content and final hardware qualification require separate
evidence. Approval alone does not establish a qualified public release.

## Prospective catalog recordings

The separate [Athan catalog registry](release/athan-recordings.json) retains the
current normal and Fajr recordings above with their existing approvals. Their
catalog entries refer to those exact hashes. An older normal selection is omitted
because its exact source and approval cannot be recovered from this registry.

The selected candidate set adds 11 normal recordings and two Fajr recordings.
The [preparation record](docs/development/athan-catalog-preparation.md) lists the
selection and quiet-tail trims. The registry binds each original source and final
MP3 to its SHA-256. The two additional Fajr recordings were approved for
publication on 2026-12-28 and are in
[public catalog v1.0.0](https://github.com/OpenAthan-Project/athan-audio/releases/tag/v1.0.0).
Their exact prepared hashes, source terms and modification notices are retained.
The 11 Assabile additions have `approved: false`; selection and listening
acceptance do not establish publication approval or device qualification.
Original source assets and converted files remain outside Git.
The expanded registry is a prospective v1.1.0 catalog. It must not replace the
published four-entry v1.0.0 payload or assets.

### Assabile catalog candidates

The 11 normal candidates are credited by
[Assabile's Athan library](https://www.assabile.com/adhan-call-prayer) to Ali Ibn
Ahmad Mala, NurDin Hamza Al Maghriby, Najee Qazaz, Hassan Salah Baalul, Kamal
Muhammad Al Marush, Ezzedine Amarna, Rabeh Ibn Darah Al Jazairi, Ahmad Al Amade,
Hassan Khalfan, Saleh Al Nabet, and Nasser Al Abd Al Jabar. The Makkah selection is
Ali Ibn Ahmad Mala, Assabile ID 121. Each registry entry links its source page.

Redistribution terms and ownership remain unverified. The registry's `license`
and `permission` URLs point to this pending-status record, which is not a license
grant. Permission review is deferred. Before publication approval, replace these
status links with the applicable license and permission evidence. The source
download pages and embedded credits alone do not establish redistribution rights.

All 11 candidates were converted to 44.1 kHz mono MP3. IDs 121, 150 and 151
use variable bitrate. The other eight use the fixed bitrates in the registry.
Five recordings had quiet tails removed by MP3 packet copy. For ID 121 the
trim preceded conversion. The other four were trimmed after conversion.
Retain the reciter, Assabile credit, source link, and modification details
with any later approved distribution.

### Ahmed Khalaf Fajr candidate

The selected [`Developer_Athan-3_Fajr.mp3`](https://github.com/nandxorandor/Athan/blob/ad2bf1799add51cca4aaf1f123b1c212378c7786/app/src/main/assets/athan/fajr/Developer_Athan-3_Fajr.mp3)
comes from Ahmed Khalaf's Athan project at commit
`ad2bf1799add51cca4aaf1f123b1c212378c7786`. The author's
[README](https://github.com/nandxorandor/Athan/blob/ad2bf1799add51cca4aaf1f123b1c212378c7786/README.md#licence)
identifies the `Developer_Athan-*` recordings as his own and states
[CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).
Other recordings in that project have different terms and are not included.

The candidate was re-encoded with FFmpeg 8.0 using `-map_metadata -1 -ac 1
-ar 44100 -codec:a libmp3lame -b:a 64k`. Its final size is 796,255 bytes.
Quiet-edge analysis required no additional trim. Retain the Ahmed Khalaf credit,
source, license link, and re-encoding notice. The prepared hash was approved and
published in catalog v1.0.0 on 2026-12-28. The two previously reviewed Ahmed
Khalaf normal candidates are omitted from this selected set.

### Besim Azemi Fajr candidate

The source is [Eid al-Fitr Fajr azan at Malmö Mosque, 19 August 2012](https://commons.wikimedia.org/w/index.php?title=File:Eid_al-Fitr_Fajr_azan_at_Malm%C3%B6_Mosque_-_19_August_2012.webm&oldid=1134133536).
That pinned Wikimedia Commons revision credits Islamic Center Malmö, names
Besim Azemi as the muezzin, and lists
[CC BY 3.0](https://creativecommons.org/licenses/by/3.0/).

The registry's source hash identifies the original video container. Its
transformation record also identifies the extracted WebM audio hash. FFmpeg 8.0
copied the audio stream, then converted it to 56 kbps mono MP3 at 44.1 kHz.
The final size is 1,733,346 bytes. No quiet-edge trim or normalization was applied.
Retain the title, Islamic Center Malmö and Besim Azemi credits, source, license
link, and extraction and conversion notice. Prepared-file listening acceptance
on 2026-12-12 applies to the exact registry hash. That hash was approved and
published in catalog v1.0.0 on 2026-12-28. Physical qualification retains the
[dated source limits](docs/development/athan-release-qualification-2026-12-28.md).
