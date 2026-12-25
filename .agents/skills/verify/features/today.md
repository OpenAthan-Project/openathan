# Today and one-time skip

Skip the next Athan once, change your mind and see which prayer comes next.

## Sub-features

- `today-next` shows the speaker's next occurrence.
- `today-skip` skips and restores that same occurrence.
- `today-advance` moves the highlight when the speaker reports a new prayer.

## How to get to it (user POV)

Open the configured speaker's home page or return from Settings via Today.
Use the named button under the next prayer for both Skip and Restore.

## Driving it with Playwright

Preconditions: active setup, ready clock and no existing skip.

Run `.agents/skills/verify/run skip`.

- **Open Today.** Expect Asr in `#next-name` and one `[aria-current="time"]` row for Asr.
- **Skip Asr today.** Click `#skip`. Check the occurrence in `/api/skip`,
  “Athan skipped today”, the still-highlighted Asr row marked Skipped and
  the new button label “Restore Asr today”.
- **Restore.** Click the same button. Expect one `/api/cancel-skip`,
  “Ready to play”, the Asr highlight and no remaining skip in the fixture.
- **Refresh.** After each simulated advance, use Settings → Refresh status →
  Today. The highlight moves to Maghrib. Tomorrow's Fajr shows a date in
  `#next-date` and no highlighted row today.

## Gotchas

The speaker supplies the next occurrence. A skip leaves it in place.
The last screenshot shows tomorrow's Fajr. Inspect the two clicks in the trace
for the intermediate states. No real prayer is consumed.
