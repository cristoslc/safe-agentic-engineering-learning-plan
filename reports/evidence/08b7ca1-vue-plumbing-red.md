# Unit test report

_Generated 2026-12-08T02:33:54.000Z by `npm run test:uat` against commit `08b7ca1`._

Tests: 135 · passed: 132 · failed: 3.

The three failures are the red-first cases for the Vue track. The four earlier
languages (kotlin, react, cue, svelte) and every pre-existing test pass, so this
run isolates the missing key rather than a regression.

## Failures

| test | failure |
| --- | --- |
| `module schema declares vue as a per-dimension language key` | `properties.dimensions.items does not declare "vue": a vue dimension note is invalid data` |
| `renderer knows vue in TRACKS and NOTES_LANGS` | `TRACKS` has no `["vue", "vue", "Vue"]` entry |
| `harness orders, labels and maps a vue track` | `TRACK_ORDER does not include "vue"` |

## What this proves

A module author who writes a Vue track today would be stopped in three places:
the module schema rejects a per-dimension note for the language, the renderer
has no track id or display name for it, and the harness knows no label for it.
No page is affected yet because no such data exists.

Command: `npm run test:uat` (`node --test tests/uat/*.test.mjs`).
