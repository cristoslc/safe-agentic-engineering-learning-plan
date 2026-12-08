# Unit test report

_Generated 2026-12-08T02:39:11.000Z by `npm run test:uat` against the tree at `6397b15` (implementation `8c077a3`, rebased onto `a8abb58`)._

Tests: 135 · passed: 135 · failed: 0.

The three tests red at `08b7ca1` now pass on the rebased tree, and every
pre-existing test passes. The rebase picked up the Svelte track merge
(`a8abb58`), which moves the page count to 13; the Vue key still renders no
page until its manifest entry exists.

## The five newer languages

| language | schema | renderer | harness |
| --- | --- | --- | --- |
| kotlin | pass | pass | pass |
| react | pass | pass | pass |
| cue | pass | pass | pass |
| svelte | pass | pass | pass |
| vue | pass | pass | pass |

## Page gates at this commit

- `.venv/bin/python scripts/render.py --net`: 195 URLs OK, 4 verified-with-throttle; `docs/` byte-identical, tree clean.
- `npm run uat`: 13 pages × 2 viewports, 389/389, no baseline update
  (`reports/evidence/6397b15-vue-plumbing-green.md`).

Command: `npm run test:uat` (`node --test tests/uat/*.test.mjs`).
