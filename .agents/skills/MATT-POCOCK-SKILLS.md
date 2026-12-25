# Matt Pocock's skills (pinned copy)

These folders are copies from [mattpocock/skills](https://github.com/mattpocock/skills) at commit [`6634aff3416b6cd9cc6ac825ab68349096ff35eb`](https://github.com/mattpocock/skills/tree/6634aff3416b6cd9cc6ac825ab68349096ff35eb) (2026-12-19). They are word for word, except for the changes listed under [Our changes](#our-changes). They are not updated automatically.

| Skill | Upstream path |
| --- | --- |
| `grill-me` | `skills/productivity/grill-me` |
| `grill-with-docs` | `skills/engineering/grill-with-docs` |
| `grilling` | `skills/productivity/grilling` (used by `grill-me` and `grill-with-docs`) |
| `domain-modeling` | `skills/engineering/domain-modeling` (used by `grill-with-docs`) |
| `to-spec` | `skills/engineering/to-spec` |
| `to-tickets` | `skills/engineering/to-tickets` |
| `tdd` | `skills/engineering/tdd` |
| `codebase-design` | `skills/engineering/codebase-design` (used by `tdd`) |
| `pr` | `skills/engineering/pr` |
| `retro` | `skills/engineering/retro` |
| `writing-for-agents` | `skills/productivity/writing-for-agents` (used by `retro`) |
| `setup-matt-pocock-skills` | `skills/engineering/setup-matt-pocock-skills` |
| `implement` | `skills/engineering/implement` |
| `implement-spec` | `skills/engineering/implement-spec` |
| `spec-review` | `skills/engineering/code-review`, renamed (used by `implement` and `implement-spec`) |
| `improve-codebase-architecture` | `skills/engineering/improve-codebase-architecture` |
| `diagnosing-bugs` | `skills/engineering/diagnosing-bugs` |
| `wizard` | `skills/engineering/wizard` |
| `handoff` | `skills/productivity/handoff` |

Codex reads these folders from `.agents/skills/`. Claude Code reads them through the links in `.claude/skills/`, which point here.

## Our changes

Keep this list short: change Matt's text only when there's a clear reason.

| Change | Files | Why |
| --- | --- | --- |
| Renamed `code-review` to `spec-review`: the folder, its `.claude/skills` link, and `name:` in its `SKILL.md`. Changed the skill's name where `implement`, `implement-spec` and `tdd` mention it. | `spec-review/SKILL.md`, `implement/SKILL.md`, `implement-spec/SKILL.md`, `tdd/SKILL.md` | Keeps Claude Code's built-in `/code-review` (bug hunt) as the default when someone asks for a review. With Matt's skill under the same name, it replaced the built-in one. |

## Updating

1. Copy each upstream folder at the newer commit over ours, and change the commit at the top of this file.
2. Redo each change in [Our changes](#our-changes).
3. Open a draft PR, so the diff shows what Matt changed and that our changes are still there.

## Licence

```text
MIT License

Copyright (c) 2026 Matt Pocock

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```
