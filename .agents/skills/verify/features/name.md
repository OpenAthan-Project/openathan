# Speaker name

Give a speaker a recognizable heading and browser title without changing its address.

## Sub-features

- `name` keeps drafts separate, saves, reloads and clears a name.
- `setup-name` saves a name independently during first setup.

## How to get to it (user POV)

Use Settings → Speaker name on a configured device or the optional Name field
on the Location step of first setup. Submit with Save name or Enter in the field.

## Driving it with Playwright

Preconditions: naming supported, initially unnamed. The second run starts with incomplete setup.

- **Draft.** Run `.agents/skills/verify/run name`. In `#speaker-name`, type
  `غرفة النوم 🕌` with two spaces on each side. Switch to 12-hour time, refresh
  and revisit Settings. Expect the draft intact, OpenAthan still in the heading
  and no `/api/speaker-name` write yet.
- **Save and clear.** Choose Save name. Verify the trimmed value on reload,
  the tab title “غرفة النوم 🕌 · OpenAthan” and unchanged `openathan-test.local`.
  Clear the field and press Enter. Expect OpenAthan and the default tab title.
- **Name during setup.** Run `.agents/skills/verify/run setup-name`. Save
  “Living room”, fill 43, -79 and UTC, continue to calculation and go Back.
  The name field hides and returns with the saved value. Check that no prayer
  settings write or activation occurred.

## Gotchas

Time format has its own automatic save. Its success cannot confirm a name.
The first case intentionally clears the name, so check the reload before Enter.
