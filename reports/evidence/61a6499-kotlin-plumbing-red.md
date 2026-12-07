# Unit test report

_Generated 2026-12-07T01:08:09.000Z by `npm run test:uat` against commit `61a6499`._

Tests: 123 · passed: 120 · failed: 3.

The three failures are the red-first language-plumbing tests. Every existing test
still passes, so this run isolates the missing language, not a regression.

## Failures

| test | failure |
| --- | --- |
| `module schema declares kotlin as a per-dimension language key` | `properties.dimensions.items does not declare "kotlin": a kotlin dimension note is invalid data` |
| `renderer knows kotlin in TRACKS and NOTES_LANGS` | `TRACKS` has no `["kotlin", "kotlin", "Kotlin"]` entry; `NOTES_LANGS` has no `["kotlin", "Kotlin"]` entry |
| `harness orders, labels and maps a kotlin track` | `TRACK_ORDER does not include "kotlin"` |

## What this proves

A module author who writes a Kotlin track today would be stopped in three places:
the module schema rejects a per-dimension `kotlin` note, the renderer has no
track id or display name for it, and the harness knows no label for it. No page
is affected yet because no Kotlin data exists.

Command: `npm run test:uat` (`node --test tests/uat/*.test.mjs`).
