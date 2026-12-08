# UAT report — site header (red)

_Generated 2026-12-08T14:18:40.000Z at `8d72291` with the new assertions in the working tree; the site itself is the unmodified `8d72291` build._

Pages: 15 (`overview`, `safe-agentic-foundations`, `scoring-rubric`,
`agentic-architecture`, `csharp`, `typescript`, `rust`, `filemaker-adk`, `truss`,
`python`, `ruby`, `svelte`, `react`, `kotlin`, `vue`) · viewports: `1440x900`,
`390x844` · assertions: 550 · passed: 475 · failed: 75.

The 75 failures are exactly five per page: `site-header` and `source-link` at
both viewports, plus `site-header-phone` at 390x844. No pre-existing assertion
regressed, and no baseline moved — the page pixels are still `8d72291`'s.

## What the failures say

| assertion | failure |
| --- | --- |
| `site-header` (desktop and phone) | `no header.page-header nav.site-nav on the page; site nav aria-label is null, expected "Course modules"; site nav has 0 group(s); ... no reachable header link to:` the whole manifest |
| `source-link` (desktop and phone) | `source link points at "https://github.com/cristoslc/safe-agentic-engineering", expected ".../safe-agentic-engineering-learning-plan"` |
| `site-header-phone` | `no site-nav toggle, so the panel cannot be opened at phone width; could not open the site-nav panel: locator.click: Timeout 3000ms exceeded; ...` |

## What this proves

Every page today offers only the build_order strip and a title header: reaching
a sibling module means going home first, as the operator saw on the live site.
The GitHub icon in the h1 is inherited from the TL shell and names the sister
repository, and the footer carries the same wrong URL.

The fix is renderer and shell work: a grouped site nav generated from
`course.json`'s modules manifest, a phone disclosure, and the corrected source
URL. The expected link set in `siteNavExpectation()` comes from the manifest
(`status: "live"`, ordered by `build_order`), so the header can never silently
drift from the data.

Command: `npm run uat`. Raw report: `reports/evidence/8d72291-site-header-red.md`
and `.json`.
