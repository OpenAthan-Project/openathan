# Quran selection and playback

Choose a reciter and an available surah, start it on the speaker and stop from
the Quran player.

## Sub-features

- `quran-selection` limits the list to the chosen edition.
- `quran-play` sends one request and displays reported playback.
- `quran-stop` confirms the player has returned to idle.

## How to get to it (user POV)

Open Quran → Choose a recording. Use Play on speaker and the Stop playback button
in the same view.

## Driving it with Playwright

Preconditions: Quran support, idle speaker, one sample reciter with one edition
that includes only Al-Kahf.

Run `.agents/skills/verify/run quran`.

- **Choose.** Select Example reciter in `#quran-reciter`. Wait for
  `#quran-surah` to enable. Al-Fatihah must be absent. Choose Al-Kahf.
- **Play.** Click `#quran-play`. Verify a single `/api/quran/play` with reciter 1,
  edition 9, surah 18 and the current playback token. Expect “Starting Quran”
  with Stop visible, then “Playing Al-Kahf” after the next playback observation.
- **Stop playback.** Click `#quran-stop`. Check one `/api/stop`, idle playback on
  readback, “Playback stopped”, hidden Stop and no prayer-settings mutation.

## Gotchas

The only edition is selected automatically. The catalog and playback responses
are simulated. No stream or audible output is tested. This case covers Stop
inside Quran only. Shared Stop in Today and Settings needs separate coverage.
