# First-run prayer setup

Review a proposed prayer timetable before starting automatic announcements.

## Sub-features

- `manual` accepts a manually entered location while waiting for the clock.
- `helper` waits for a ready preview when a location suggestion returns.

## How to get to it (user POV)

Open an authenticated speaker with incomplete prayer setup. On Location, enter
coordinates manually or return from Find my location with a proposal.

## Driving it with Playwright

Preconditions: incomplete setup, no synchronized clock, America/Toronto available.

- **Manual entry.** Run `.agents/skills/verify/run manual`. Enter 43.65, -79.38
  and America/Toronto in `#latitude`, `#longitude` and `#timezone`. Choose Continue
  to calculation, North America (ISNA) in `#method`, then Review timetable.
  Expect an “announcements will wait” warning and an enabled Finish setup.
- **Returned suggestion.** Run `.agents/skills/verify/run helper`. Check the
  proposed latitude appears and the location fragment clears. Follow the same
  calculation and review steps. Finish setup must stay disabled until the
  simulated clock is ready, Refresh status is clicked and Preview timetable succeeds.
- **Finish both paths.** The reviews must leave settings untouched. Each click
  on Finish setup (`#confirm`) produces exactly one `/api/activate` and leaves
  the setup view. Confirm the request follows review in each trace.

## Gotchas

The helper case supplies the returning URL fragment at the website boundary.
Public geolocation, permission prompts and the outgoing tab remain untested.
The timetable comes from a fixture. This cannot validate calculated Toronto times
or Wi-Fi provisioning.
