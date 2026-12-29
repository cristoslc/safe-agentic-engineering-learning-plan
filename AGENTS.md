# AGENTS.md

This file is this project's agent charter, the per-project twin of the global agents constitution; the two-layer naming is ruled 2026-12-29 (`dl-20261229T155736-2563`) and defined in `~/.agents/agents-md-detail/new-project-scaffolding.md`.

Read README.md first. The invariants that keep this repo honest:

## Content is JSON, never pages

- `modules/*.json` is the only content. Never hand-edit `docs/` — regenerate:
  `.venv/bin/python scripts/render.py --no-net` (or with net for URL checks).
- Both schemas (`course.schema.json`, `module.schema.json`) have
  `additionalProperties: false`. If you need a new field, add it to the schema FIRST,
  then use it — the validator will stop you otherwise. This bit once already: the
  foundations module's `dimensions` field was rejected until the schema learned it.

## Test command

The site build stays `.venv/bin/python scripts/render.py --no-net` (see the README
bootstrap); the rendered-output UAT harness is Node and read-only against `docs/`.

```bash
npm run uat        # serve docs/, assert every page at 1440x900 and 390x844, diff screenshots
npm run live-smoke # content checks against the deployed Pages site
npm run test:uat   # unit tests for the assertion functions (good fixture / bad fixture)
```

`npm run live-smoke` reuses the same assertions against the deployed site,
requires each page's SHA-256 to match `docs/` (`serves-current-build`), checks
every live module path returns 200, and writes
`reports/runs/<sha>/live-smoke-report.{md,json}`. It skips pixels because remote
rendering is CDN-dependent.

`npm run uat` exits non-zero on any assertion or pixel-mismatch failure and
writes `reports/runs/<sha>/uat-report.md` / `.json` plus per-assertion evidence.
`reports/runs/` is gitignored, so a passing run leaves the tree clean. A pixel
change is accepted only with `npm run uat -- --update-baseline`, which rewrites
the tracked `reports/baselines/`; that is the only command that dirties the
tree. `reports/evidence/` holds the committed historical reports, and runs never
rewrite it.

## The renderer's hard rules (each exists because something broke)

1. Live modules must have data files; planned ones must not need them.
2. The shell's localStorage key must appear exactly twice after substitution —
   a one-hit replacement silently collides with sibling maps' progress storage.
3. `validate_css` runs before every write. A patch once nested
   `.format-badge.book` inside `.practice-box`, swallowing `.resource-info`'s
   `flex-grow` and shipping a broken page. Braces balanced; nothing complained.
4. URL check treats 403 as pass (bot-blocked-but-real, rubyevents-style) and
   429 as verified-with-throttle (the host refused the request, not the path),
   printing a note for each throttled URL, and skips self-references
   pre-deploy. Anything else (404, 500, transport error) fails the render.
5. `books_old` regex must consume through `</aside>` — an earlier version stopped
   at an inner `</div>` and left the TL book list rendered under "Build order".
6. The page template is tracked at `shell/course-overview.html`; never gitignore
   it again — `docs/` cannot be regenerated without it.
7. Text fields carry prose, never markup. `load_all()` fails on `**`, `](`, or an
   HTML tag in overview/bridge/capability/dimension text; emphasis is `bridge.lead`.
8. Graph labels are derived, not hand-written. `graph.steps` references a
   capability/dimension id and `mermaid_graph()` reads that entity's
   `short_label`; a missing ref or missing `short_label` fails the build.
   Node ids encode their target (`C_capability_<n>`, `D_dimension_<slug>`);
   the shell binds only nodes whose target exists, and the renderer fails if
   an emitted node's target is not on the page.
9. `role_in_course.relates_to` must name real `course.json` module ids; the
   renderer builds the module header's related links from it and fails on a
   dangling id. It is the only edge list — do not add a second one. The course
   strip (prev / home / next) is reading order from `course.json` `build_order`,
   not an edge list; a planned neighbor links to its overview card with a
   badge, never to a page that does not exist.
10. Module filter buttons are generated from the formats that module's
    resources actually use (`filter_nav()`); a hard-coded format list ships
    dead controls and hides formats the data carries.
11. The rubric page is one assessment grid: rows are entities (Your system
    first, always visible; one row per language track behind the compare
    toggle), columns are the five dimensions. Only the rubric-kind module
    renders the interactive ladder, so `scoring-rubric-v1` appears exactly
    twice and only there; a language track renders one read-only claim per
    dimension (score from `course.json`, rung wording from the rubric module)
    and links to the rubric page. Track rows and claim blocks come from
    `course.json` `scores` read through `score_key()` (`blast-radius` ->
    `blast_radius`), so a missing claim or a claim with no matching rung stops
    the render. `#rubric-compare-table` is the tbody holding the track rows
    inside the grid, hidden by default; `td.rubric-yours-cell`,
    `#rubric-total`, and `#rubric-compare` keep their names. Dimensions
    without a scale keep the per-language note table, transposed like the
    rubric grid (dimensions as columns, one row per language with notes); a
    language with no notes renders no row and `dimension_table()` fails when
    no language has notes at all. A language page's rail adds a scoreboard
    under the graph: the page's own language first and highlighted, the other
    tracks in TRACKS order, every row an anchor to its track page (a planned
    row is inert with a badge), all from `course.json` `scores` and TRACKS.
    The format-filter listener is scoped to
    `.filters` so the compare toggle shares `.filter-btn` styling without
    driving `formatFilter`.
12. Mermaid is vendored, never fetched. `vendor/mermaid-11.17.2.min.js` is the
    only copy, the renderer copies it to `docs/assets/mermaid.min.js` on every
    build, and the shell's marked block (`<!-- mermaid -->`) loads that local
    path via `__MERMAID_SRC__` (per-page relative). No page may reference a
    CDN; uat captures must render with the network blocked.
13. A glossary entry is data a capability box must show. `glossary` is a
    module-level array of `{term, definition}`; the scan unit is one numbered
    capability box, never the page. Per box, `GlossaryBox.weave` wraps the FIRST
    occurrence of each declared term in that box's prose, in render order
    (situation, changes, agentic, ready, practice); that term's later mentions
    in the same box stay plain, and a term that appears in several boxes is
    wrapped once in each, with ids `glossary-<slug>-<box>`. Text outside the
    boxes (summary, overview, bridge, page chrome, navigation, resource cards)
    is never wrapped. Matching runs on escaped prose, whole-word and
    case-sensitive, so a term never matches inside a tag or a longer word and is
    written the way the box reads it (`noUncheckedIndexedAccess`, not a
    sentence-case rewrite). A declared term that no box carries is invalid
    data, not a no-op: the build fails and the term gets swapped for one the
    boxes use. Definitions are prose (rule 7), and `aria-describedby` names the
    tooltip's unique id. The CSS opens the card on hover and focus, and the
    script only places it: an inline term that breaks across lines gives an
    absolute card the first line fragment as its containing block, which would
    start the card mid-paragraph and overflow. Every module page that declares a
    glossary also renders it as a readable section after the last numbered box
    (`glossary_section_html()`): `section#glossary`, a `div.section-label` heading,
    and a `dl.glossary-list` with one `div.glossary-row` per declared term
    (`dt.glossary-term` in the wrap's dotted link color, `dd.glossary-def` as
    plain prose). It is derived from the same data, one row per term, never
    padded; a module with no glossary renders no section.

## Module conventions

- Every capability after foundations carries an `agentic` field — the woven thread.
  The renderer appends it to "What changes" as an "Agentic interaction" block.
- Volatility caveats go in `status.caveats` (module) or `status_note` (manifest entry)
  as data. ADK caveats ≠ Truss caveats — do not conflate: ADK's Developer Preview
  expires Feb 2027 and is macOS-only (Dec 2026); Truss is a prototype (Apache 2.0,
  Nov 2026) with no expiry. The manifest keeps them separate per module.
- Scores in `course.json` are claims, not measurements. The rubric module's
  Practice This exists to turn them into measurements.

## Future app (DevMaxx-class)

The JSON is the product; the renderer is disposable. When building the app:
- Read `course.schema.json` for the module list; each `kind` implies a layout.
- `module.schema.json` `$defs/dimensionList` per-language keys are fixed: rust,
  csharp, typescript, filemaker, truss, python, ruby, kotlin, react, svelte,
  vue.
  The same key set appears on `properties.dimensions.items`. Adding a language
  means extending both schema sets first, then the renderer's `TRACKS` and
  `NOTES_LANGS`, then the harness's `TRACK_ORDER` and `CHART_LANGUAGE_LABELS`,
  in that order. A key may land before its track has a manifest entry:
  `present_tracks()` narrows known keys to declared modules, so no column, rail
  row or page appears until the module entry does.
- `role_in_course.relates_to` is the fractal edge list — render module-to-module
  navigation from it, not from hardcoded links.
