# Unit test report

_Generated 2026-12-08T03:18:54.000Z by `npm run test:uat` against commit `e46fc8b` (fix `docs(readme)` on base `1bd2899`)._

Tests: 143 · passed: 143 · failed: 0.

The two documentation claim checks red at `1bd2899` now pass:

| test | state |
| --- | --- |
| `README language-track list names every live track` | 11 tracks named, matching course.json |
| `README build order names every live track in course order` | 11 tracks in course.json build_order |
| `README and AGENTS per-language key lists match the schema` | green on red too; both lists already held all 11 keys |

## Lists verified against course.json

`course.json` at `1bd2899` declares 14 modules, 11 of them live language
tracks, with this build order:

`safe-agentic-foundations, scoring-rubric, csharp, typescript, agentic-architecture, rust, filemaker-adk, truss, python, ruby, svelte, react, kotlin, vue`

## Page gates at this commit

- `.venv/bin/python scripts/render.py --net`: 243 URLs OK, 4 verified-with-throttle; `docs/` byte-identical, tree clean.
- `npm run uat`: 15 pages × 2 viewports, 475/475, no baseline move
  (`reports/evidence/e46fc8b-docs-track-lists-green.md`).

Command: `npm run test:uat` (`node --test tests/uat/*.test.mjs`).
