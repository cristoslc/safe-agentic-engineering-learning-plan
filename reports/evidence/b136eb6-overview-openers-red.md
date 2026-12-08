# Unit test report

_Generated 2026-12-08T14:44:17.000Z by `npm run test:uat` against commit `b136eb6`._

Tests: 156 · passed: 155 · failed: 1.

The failure is the repair's red-first test. On current main (b136eb6) thirteen module overviews still open with the verbless fragment "This module inside the course." That is the state this change repairs.

## Failure

| test | failure |
| --- | --- |
| `no module overview opens with the verbless 'This module inside the course.' fragment` | `13 module overview(s) still open with the fragment: agentic-architecture, csharp, filemaker-adk, kotlin, python, react, ruby, safe-agentic-foundations, scoring-rubric, svelte, truss, typescript, vue` |

## What this proves

A module overview can open with a sentence that has no verb and every gate stays green: the humanizer scanner has no rule for a verbless fragment, and the Rust overview carried the same opener until PR #93. The test reads every file in `modules/` and names each offender, so a returning fragment is reported per module.

Command: `npm run test:uat` (`node --test tests/uat/*.test.mjs`).
