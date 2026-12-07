# Unit test report

_Generated 2026-12-07T01:10:00.000Z by `npm run test:uat` against commit `cc7acac`._

Tests: 123 · passed: 123 · failed: 0.

The three tests red at `61a6499` now pass, and every pre-existing test still
passes: the schema accepts `kotlin` on both dimension objects, the renderer's
`TRACKS`/`NOTES_LANGS` carry the track, and the harness orders, labels and maps
it.

## The previously red tests

| test | result |
| --- | --- |
| `module schema declares kotlin as a per-dimension language key` | pass |
| `renderer knows kotlin in TRACKS and NOTES_LANGS` | pass |
| `harness orders, labels and maps a kotlin track` | pass |

## Page gates at this commit

- `.venv/bin/python scripts/render.py --net`: 151 URLs OK, 4 verified-with-throttle; `docs/` byte-identical, tree clean.
- `npm run uat`: 11 pages × 2 viewports, 329/329, no baseline update
  (`reports/evidence/cc7acac-kotlin-plumbing-green.md`).

Command: `npm run test:uat` (`node --test tests/uat/*.test.mjs`).
