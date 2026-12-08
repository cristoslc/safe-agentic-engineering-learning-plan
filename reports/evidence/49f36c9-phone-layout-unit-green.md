# Unit test report

_Generated 2026-12-08T02:46:52.000Z by `npm run test:uat` against commit `49f36c9`._

Tests: 142 · passed: 142 · failed: 0.

The seven new unit cases cover the two phone assertions with good and bad
fixtures: a hidden header band with five labelled values passes, a visible band
or unlabelled values fail; a transposed table that fits 390px passes, one wider
than the viewport or its wrapper fails, and a page with no such table passes.

## Phone gate at this commit

- `.venv/bin/python scripts/render.py --net`: 173 URLs OK, 3 verified-with-throttle; `docs/` byte-identical, tree clean.
- `npm run uat`: 12 pages × 2 viewports, 379/379, nine phone baselines
  recaptured by command (`reports/evidence/49f36c9-phone-layout-green.md`).

## Layout contract pinned

- `rail-scoreboard-phone` (phone viewport only): `.rail-scores-head` hidden;
  every `.rail-score-value` carries a non-empty `data-label`; five distinct
  dimension labels across the scoreboard.
- `dimension-tables-phone` (phone viewport only): every
  `table.dim-table.dim-transposed` fits its column, its wrapper and the
  viewport with no horizontal scroll.

Command: `npm run test:uat` (`node --test tests/uat/*.test.mjs`).
