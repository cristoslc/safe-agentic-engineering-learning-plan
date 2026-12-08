# Unit test report

_Generated 2026-12-08T02:55:27.000Z by `npm run test:uat` against commit `0bd57f1`, rebased onto `fb67ba6` (the humanized Svelte main)._

Tests: 142 · passed: 142 · failed: 0.

The seven phone-layout unit cases pass: a hidden header band with five labelled
values passes, a visible band or unlabelled values fail; a transposed table
that fits 390px passes, one wider than the viewport or its wrapper fails, and a
page with no such table passes.

## Phone gate at this commit

- `.venv/bin/python scripts/render.py --net`: 195 URLs OK, 7 verified-with-throttle; `docs/` byte-identical, tree clean.
- `npm run uat`: 13 pages × 2 viewports, 411/411; every moved phone baseline
  recaptured by command, including React and the humanized Svelte page
  (`reports/evidence/0bd57f1-phone-layout-green.md`).

## Layout contract pinned

- `rail-scoreboard-phone` (phone viewport only): `.rail-scores-head` hidden;
  every `.rail-score-value` carries a non-empty `data-label`; five distinct
  dimension labels across the scoreboard.
- `dimension-tables-phone` (phone viewport only): every
  `table.dim-table.dim-transposed` fits its column, its wrapper and the
  viewport with no horizontal scroll.

Command: `npm run test:uat` (`node --test tests/uat/*.test.mjs`).
