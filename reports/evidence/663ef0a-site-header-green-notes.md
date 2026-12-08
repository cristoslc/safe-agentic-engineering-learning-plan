# UAT report — site header (green)

_Generated 2026-12-08T14:30:01.000Z by `npm run uat` against commit `663ef0a` (nav `dda1786`, baselines `663ef0a`)._

Pages: 15 · viewports: `1440x900`, `390x844` · assertions: 550 · passed: 550 ·
failed: 0.

Raw report: `reports/evidence/663ef0a-site-header-green.md` and `.json` (every
assertion with selector, expected, actual and evidence path).

## Site header assertions

| assertion | what it pins |
| --- | --- |
| `site-header` (desktop and phone) | one `header.page-header nav.site-nav` with aria-label "Course modules", two or more groups, a link to all 14 live modules derived from course.json, and exactly one `aria-current="page"` naming the page |
| `site-header-phone` | at 390px the panel is closed on load, the "Modules" toggle is visible, one click opens it with every live module link visible, and neither state widens the document, the header, or the nav past the viewport |
| `source-link` | the h1 GitHub link is `https://github.com/cristoslc/safe-agentic-engineering-learning-plan` and names the source |

## Red to green

- Red at `8d72291`: 550 assertions, 75 failed (site-header and source-link on
  all 15 pages at both viewports, site-header-phone at 390px).
  `reports/evidence/8d72291-site-header-red.md`.
- Green at `663ef0a`: 550/550. Unit suite 155/155
  (`reports/evidence/663ef0a-site-header-unit-green.md`).

## Other gates

- `.venv/bin/python scripts/render.py --net` at `dda1786`: 242 URLs OK, 5
  verified-with-throttle; `docs/` byte-identical to the committed build, tree
  clean.
- Baselines: all 15 pages at both viewports recaptured with
  `npm run uat -- --update-baseline` from the merge tree (`663ef0a`); the
  desktop and phone sets both moved because the header renders on every page.
- The course strip still renders in build_order reading order; the glossary,
  the rail scoreboard and the phone layout assertions are unchanged and green.
