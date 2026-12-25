# Athan recording pair

Choose regular and Fajr recordings together and distinguish a pending request
from what is already installed.

## Sub-features

- `pair-draft` edits both selections without installing anything.
- `pair-request` queues the selected pair once.
- `pair-ready` shows the replacement only after the speaker reports readiness.

## How to get to it (user POV)

Open Settings → Athan recordings. Return from Today to check installation status.

## Driving it with Playwright

Preconditions: active setup, recording support, sample catalog, both A recordings
installed at revision 4.

Run `.agents/skills/verify/run recordings`.

- **Choose.** Check Install recordings is disabled. Select Sample regular Athan B
  in `#athan-normal` and Sample Fajr Athan B in `#athan-fajr`. Expect no write.
- **Install recordings.** Click `#athan-install`. Check `/api/athan/selection`
  carries `regular-b`, `fajr-b` and expected revision 4. The safe-gap message
  and Cancel installation appear while the installed regular recording remains A.
- **Reopen Settings.** During simulated restart, expect disabled selection,
  hidden Cancel and no installed confirmation. After ready, return again and check
  the installed B pair and “installed · available offline” in `#athan-status`.

## Gotchas

Setup and older firmware can hide this entire section. The fixture supplies
restart and ready responses. No media is downloaded, written, played or licensed
by this check. Never install CI fixtures on hardware.
