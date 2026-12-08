# Unit test report

_Generated 2026-12-08T14:30:01.000Z by `npm run test:uat` against commit `663ef0a`._

Tests: 155 · passed: 155 · failed: 0. The suite grew from 143 to 155 with the
site-header contract: 12 fixtures covering the header, the source link and the
phone disclosure.

## New fixtures

| assertion | good fixture | bad fixtures |
| --- | --- | --- |
| `site-header` | grouped nav with a link per live module and one current marker | module link missing, desktop link hidden, nav outside the page header, two current markers |
| `source-link` | this repository | the TL shell's sister repo URL |
| `site-header-phone` | panel closed on load, opens on one click, every link visible, no overflow | panel open on load, links hidden after opening, document scrolls sideways, probe never opened the panel |

Command: `npm run test:uat` (`node --test tests/uat/*.test.mjs`).
