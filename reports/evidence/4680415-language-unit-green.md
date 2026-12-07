# Unit test report

_Generated 2026-12-07T01:15:00.000Z by `npm run test:uat` against commit `4680415`._

Tests: 132 · passed: 132 · failed: 0.

The nine tests red at `cc17a96` now pass, kotlin's three still pass, and every
pre-existing test passes: the schema accepts react, cue and svelte on both
dimension objects, the renderer's `TRACKS`/`NOTES_LANGS` carry them, and the
harness orders, labels and maps them.

## The four languages

| language | schema | renderer | harness |
| --- | --- | --- | --- |
| kotlin | pass | pass | pass |
| react | pass | pass | pass |
| cue | pass | pass | pass |
| svelte | pass | pass | pass |

## Page gates at this commit

- `.venv/bin/python scripts/render.py --net`: 153 URLs OK, 2 verified-with-throttle; `docs/` byte-identical, tree clean.
- `npm run uat`: 11 pages × 2 viewports, 329/329, no baseline update
  (`reports/evidence/4680415-language-plumbing-three-green.md`).

Command: `npm run test:uat` (`node --test tests/uat/*.test.mjs`).
