# Unit test report

_Generated 2026-12-08T14:48:51.000Z by `npm run test:uat` against commit `44c8a0d`._

Tests: 156 · passed: 156 · failed: 0.

The repair's red-first test is green. On `44c8a0d` no module overview opens with the verbless fragment "This module inside the course." any more; the red run at `b136eb6` counted thirteen.

## What this proves

Each of the thirteen repaired overviews now opens with a complete sentence, and the overview field is the only field the repair touched. The test reads every file in `modules/`, so a track that lands later is held to the same opener.

Command: `npm run test:uat` (`node --test tests/uat/*.test.mjs`).
