# Unit test report

_Generated 2026-12-08T03:18:33.000Z by `npm run test:uat` against commit `1bd2899` (origin/main, the Vue-track tip), with the README restored to that commit and the final test file in the tree._

Tests: 143 · passed: 141 · failed: 2.

Both failures are the documentation claim check for this change. The Vue track
landed on main (`78b2570`) and the README still names five tracks, so the two
hand-written lists lag the manifest by six language tracks. `course.json` on
main is the source of truth here, not the request that prompted this check.

## Failures

| test | failure |
| --- | --- |
| `README language-track list names every live track` | `README.md **Language tracks** disagrees with course.json (missing: python, ruby, svelte, react, kotlin, vue; extra: none)` |
| `README build order names every live track in course order` | `README.md build order lists the live tracks as [c#, typescript, rust, filemaker adk, truss]; course.json build_order says [c#, typescript, rust, filemaker adk, truss, python, ruby, svelte, react, kotlin, vue]` |

## What passed on red, and why that is correct

`README and AGENTS per-language key lists match the schema` already passes: both
files list all eleven schema keys (rust, csharp, typescript, filemaker, truss,
python, ruby, kotlin, react, svelte, vue). That list was kept current when the
cue key was removed and Vue landed. Only the two prose lists drifted.

## How the expected set is derived

`tests/uat/docs-lists.test.mjs` reads `course.json`, keeps modules with
`kind: "language"` and `status: "live"`, and orders them by `build_order`. It
never compares README against AGENTS, and it does not read the request that
asked for this check. Two prose labels differ from their manifest titles and are
mapped explicitly: `ruby` renders as "Ruby" (title: Ruby on Rails Track) and
`filemaker-adk` as "FileMaker/ADK" (title: FileMaker ADK Track). The
`**Language tracks**` bullet is read as a whole block, so a wrapped bullet is
handled and the fix is free to reflow its lines.

Command: `npm run test:uat` (`node --test tests/uat/*.test.mjs`).
