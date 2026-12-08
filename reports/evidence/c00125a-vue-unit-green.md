# Unit test report

_Generated 2026-12-08T02:37:07.000Z by `npm run test:uat` against commit `c00125a`._

Tests: 135 · passed: 135 · failed: 0.

The three tests red at `08b7ca1` now pass, and every pre-existing test passes:
the schema accepts `vue` on both dimension objects, the renderer's
`TRACKS`/`NOTES_LANGS` carry the track, and the harness orders, labels and maps
it.

## The five newer languages

| language | schema | renderer | harness |
| --- | --- | --- | --- |
| kotlin | pass | pass | pass |
| react | pass | pass | pass |
| cue | pass | pass | pass |
| svelte | pass | pass | pass |
| vue | pass | pass | pass |

## Page gates at this commit

- `.venv/bin/python scripts/render.py --net`: 175 URLs OK, 3 verified-with-throttle; `docs/` byte-identical, tree clean.
- `npm run uat`: 12 pages × 2 viewports, 359/359, no baseline update
  (`reports/evidence/c00125a-vue-plumbing-green.md`).

Command: `npm run test:uat` (`node --test tests/uat/*.test.mjs`).
