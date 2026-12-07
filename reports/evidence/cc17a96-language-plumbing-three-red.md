# Unit test report

_Generated 2026-12-07T01:12:45.000Z by `npm run test:uat` against commit `cc17a96`._

Tests: 132 · passed: 123 · failed: 9.

The nine failures are the red-first tests for the three new languages. Kotlin
still passes all three layers, and every pre-existing test passes, so this run
isolates the missing keys rather than a regression.

## Failures

| test | failure |
| --- | --- |
| `module schema declares react as a per-dimension language key` | `properties.dimensions.items does not declare "react": a react dimension note is invalid data` |
| `renderer knows react in TRACKS and NOTES_LANGS` | `TRACKS` has no `["react", "react", "React"]` entry |
| `harness orders, labels and maps a react track` | `TRACK_ORDER does not include "react"` |
| `module schema declares cue as a per-dimension language key` | `properties.dimensions.items does not declare "cue": a cue dimension note is invalid data` |
| `renderer knows cue in TRACKS and NOTES_LANGS` | `TRACKS` has no `["cue", "cue", "CUE"]` entry |
| `harness orders, labels and maps a cue track` | `TRACK_ORDER does not include "cue"` |
| `module schema declares svelte as a per-dimension language key` | `properties.dimensions.items does not declare "svelte": a svelte dimension note is invalid data` |
| `renderer knows svelte in TRACKS and NOTES_LANGS` | `TRACKS` has no `["svelte", "svelte", "Svelte"]` entry |
| `harness orders, labels and maps a svelte track` | `TRACK_ORDER does not include "svelte"` |

## What this proves

A module author who writes a React, CUE or Svelte track today would be stopped in
three places: the module schema rejects a per-dimension note for the language,
the renderer has no track id or display name for it, and the harness knows no
label for it. No page is affected yet because no such data exists.

Command: `npm run test:uat` (`node --test tests/uat/*.test.mjs`).
