# Unit test report

_Generated 2026-12-08T02:58:53.000Z by `npm run test:uat` against commit `8fa7b7d`._

Tests: 143 · passed: 142 · failed: 1.

The failure is the removal's red-first test. On current main the closed
dimension objects still declare `cue`, so a CUE per-dimension note validates.
That is the state this change removes.

## Failure

| test | failure |
| --- | --- |
| `module schema rejects a cue dimension note and still accepts vue` | `properties.dimensions.items still accepts a cue dimension note; the CUE key must be removed` |

## What this proves

A module author could still write a `cue` dimension note against current main,
even though `modules/cue.json` is gone and the CUE track no longer exists. The
same test asserts that a `vue` dimension note still validates, so removing cue
must not disturb the replacement key.

Command: `npm run test:uat` (`node --test tests/uat/*.test.mjs`).
