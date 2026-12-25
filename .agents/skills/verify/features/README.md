# OpenAthan device UI verification map

Start with [Launch and Doctor](../SKILL.md#launch) from the repo root. Each command
starts from fresh state. The ordinary seed is an active speaker in UTC on September
25, 2026 with Asr next at 15:45, 70% volume and 24-hour time. The guides specify
which scenarios override that seed. Let the harness supply all fixture data.

| Feature | Required runs |
| --- | --- |
| [First-run prayer setup](setup.md) | `manual`, `helper` |
| [Today and one-time skip](today.md) | `skip` |
| [Speaker name](name.md) | `name`, `setup-name` |
| [Athan recording pair](recordings.md) | `recordings` |
| [Quran selection and playback](quran.md) | `quran` |

Run all entry points listed for the feature. Each command drives the entire sequence
described beside it. Append `webkit` for the second engine. Record the run ID,
engine, entry point, trace, screenshot and observed effect. A missing seed,
unreachable control, wrong test count or failed assertion fails that journey.
Explain the cause under Gotchas when maintaining the map. Keep unrun paths explicit.

Maintain one guide per feature. List short behavior IDs, user entry points, the
Playwright command with preconditions and observable checks, then gotchas.
Keep the [runner](../run) aligned with the [test titles](../../../../tests/device_ui.test.cjs).
