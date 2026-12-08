# Unit test report

_Generated 2026-12-08T02:51:34.000Z by `npm run test:uat` against commit `6b7fdee` (fix `d48e4bb`, rebased onto `c3f91a2`, the React track merge)._

Tests: 142 · passed: 142 · failed: 0.

The seven phone-layout unit cases pass: a hidden header band with five labelled
values passes, a visible band or unlabelled values fail; a transposed table
that fits 390px passes, one wider than the viewport or its wrapper fails, and a
page with no such table passes.

## Phone gate at this commit

- `.venv/bin/python scripts/render.py --net`: 197 URLs OK, 5 verified-with-throttle; `docs/` byte-identical, tree clean.
- `npm run uat`: 13 pages × 2 viewports, 411/411; the nine moved phone
  baselines (including the new React page) recaptured by command
  (`reports/evidence/6b7fdee-phone-layout-green.md`).

## Layout contract pinned

- `rail-scoreboard-phone` (phone viewport only): `.rail-scores-head` hidden;
  every `.rail-score-value` carries a non-empty `data-label`; five distinct
  dimension labels across the scoreboard.
- `dimension-tables-phone` (phone viewport only): every
  `table.dim-table.dim-transposed` fits its column, its wrapper and the
  viewport with no horizontal scroll.

Command: `npm run test:uat` (`node --test tests/uat/*.test.mjs`).
