# Unit test report

_Generated 2026-12-08T03:01:35.000Z by `npm run test:uat` against commit `1579365`._

Tests: 140 · passed: 140 · failed: 0.

The removal test that was red at `8fa7b7d` now passes: both closed dimension
objects reject a `cue` note, and both still accept a `vue` note. The three cue
plumbing cases are gone with the key, so the suite drops from 143 to 140.

## Schema contract pinned

| note | properties.dimensions.items | $defs.dimensionList.items |
| --- | --- | --- |
| cue | rejected | rejected |
| vue | accepted | accepted |

## Page gates at this commit

- `.venv/bin/python scripts/render.py --net`: 198 URLs OK, 4 verified-with-throttle; `docs/` byte-identical, tree clean.
- `npm run uat`: 13 pages × 2 viewports, 411/411, no baseline move
  (`reports/evidence/1579365-cue-removal-green.md`).

Command: `npm run test:uat` (`node --test tests/uat/*.test.mjs`).
