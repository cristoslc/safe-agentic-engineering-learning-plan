# Safe Agentic Engineering

A fractal course on what "safe" means when AI agents write your code — and how each
language's enforcement systems constrain them differently.

Live site: **https://cristoslc.github.io/safe-agentic-engineering-learning-plan/**

Sister project of [tl-learning-plan](https://github.com/cristoslc/tl-learning-plan),
[rails-capability-map](https://github.com/cristoslc/rails-capability-map), and
[ruby-capability-map](https://github.com/cristoslc/ruby-capability-map) — same design
language, different architecture.

## The fractal shape

The course overview relates the modules. Each module is itself a capability map with
its own graph, capabilities, and role in the whole. Nothing is a flat page:

- **Foundations** (*What "Safe" Actually Means*) — the research base and the three-part
  definition. Gateway module.
- **The Scoring Rubric** — five dimensions, 0–5 per language, each anchored to the
  research finding it responds to.
- **Language tracks** — TypeScript, C#, Rust, FileMaker/ADK, Truss, Python, Ruby,
  Svelte, React, Kotlin, Vue — each scores against the rubric with per-language
  justification.
- **Agentic Architecture** — the tl-learning-plan branch: review gates that don't depend
  on attention, trust boundaries, provenance.

## Material is data, not pages

The entire corpus lives in `modules/*.json` + `course.json`, validated against
`module.schema.json` / `course.schema.json`. `scripts/render.py` reads the data and
emits pages from one vendored shell. **No module gets its own hand-written page.**

The language keys a track may use are fixed by `module.schema.json`
`$defs/dimensionList`: rust, csharp, typescript, filemaker, truss, python, ruby,
kotlin, react, svelte, vue. The renderer's `TRACKS`/`NOTES_LANGS` and the
harness's `TRACK_ORDER` mirror that set; a key with no `course.json` module
entry renders nothing.

The schema is built to outlive this renderer: the same JSON should eventually feed an
app (DevMaxx-class) without transformation. Fields exist for what a future app needs
(`status.maturity`, `role_in_course.relates_to`, `scores`, `dimensions[].scale`) even
where this renderer only partially displays them today.

The renderer needs `jsonschema`, pinned in `requirements.txt`. Homebrew Python is
externally managed (PEP 668) and refuses `pip install`, so the dependency goes into
a project venv:

```bash
python3 -m venv .venv                          # once
.venv/bin/pip install -r requirements.txt      # once, or after the pin changes
.venv/bin/python scripts/render.py             # validate + render + URL-check
.venv/bin/python scripts/render.py --no-net    # validate + render only
```

## Automated UAT

The site build is Python; the UAT harness is Node and only reads `docs/`.
It serves the generated site on an ephemeral local port, visits the overview and
every live module at 1440x900 and 390x844, and checks the rendered DOM for the
defect classes the renderer cannot see (literal markdown/HTML, labels with
underscores, an empty main column, inert filters, unresolved anchors, graph
labels that match no declared `short_label`, graph status that disagrees with
the manifest, links still pointing at the retired Pages path). Module-page rail
labels are resolved from `graph.steps`, and the renderer's leading `N. ` step
ordinal is stripped before comparison. Glossary terms are checked per
capability box: the first occurrence inside each box is wrapped once, nothing is
wrapped outside the boxes, dotted underline and link color come from computed
style, `aria-describedby` names a unique tooltip, and the card's visibility and
definition are driven by real hover and focus. The readable glossary is checked
too: `section#glossary` after the last capability box, one definition-list row
per declared term with the definition verbatim and no row the module does not
declare, each row term in the same link color and dotted underline as the
wraps. Each page also gets a full-page
screenshot compared with a committed baseline through `pixelmatch`.

```bash
npm install
npm run uat                         # assert + screenshot-diff the build in docs/
npm run uat -- --update-baseline    # accept the current pixels as the baseline
npm run live-smoke                  # content checks against the deployed Pages site
npm run test:uat                    # unit tests for the assertion functions
```

Each run writes under `reports/runs/<sha>/`: `uat-report.md`, `uat-report.json`,
per-assertion JSON, and screenshots. That directory is gitignored, so a passing
run leaves `git status` clean. Baselines stay tracked under
`reports/baselines/`, and the harness PR's historical red and green reports
live in `reports/evidence/`. Every assertion appears with its page, viewport,
selector, expected value, actual value, and an evidence path.

### Live smoke

`npm run live-smoke` targets
`https://cristoslc.github.io/safe-agentic-engineering-learning-plan/` by
default; pass `--url <target>` to point it elsewhere. It reuses the same fact
collector and content assertions as `npm run uat`, and adds two checks: each
deployed page's SHA-256 must equal the local `docs/` page's SHA-256
(`serves-current-build`, with both hashes in the failure evidence), and every
live module path in `course.json` must return HTTP 200. It writes
`reports/runs/<sha>/live-smoke-report.md` and `.json`.

It does not compare pixels. Remote rendering depends on CDN latency and cache,
so a pixel diff against a local baseline is noise; the content assertions cover
the same defect classes (literal markup, labels, layout height, filters,
anchors, graph labels and status, retired links).

The Mermaid import is pinned to an exact version (`mermaid@11.17.2`) in
`shell/course-overview.html`, because a floating `@11` lets a CDN minor release
change diagram layout and turn the pixel baseline red with no site change. Pinning
is the preferred trade: the diagram keeps its pixel coverage instead of being
masked, and a version bump is one line plus regenerated `docs/`.

A first run against a site with known rendered-output defects is expected to
fail. Run `--update-baseline` only when a pixel change is intended; it is the
only command that writes a tracked file, `reports/baselines/`, so commit it
with the change that caused it. Judgment calls that a script should not decide
live in `tests/manual/*.yaml`.

## Standing on AISVS, not beside it

The scoring ladder is **OWASP AISVS 1.0 L1–L3** — adopted, not invented. The rubric's
five dimensions are the language-side complement that AISVS (an organizational
standard) doesn't score:

| Dimension | Responds to |
|---|---|
| Totality | 22.7% of AI-introduced issues survived to latest revision (arXiv 2603.28592) |
| Locality of failure | 87% of agent PRs shipped vulnerabilities (DryRun, Mar 2026) |
| Testability of intent | hollow tests pass; mutation testing is the only mechanical detector |
| Contract readability | Kimi K3.1 Pro's valid proof of a narrower contract than requested |
| Blast radius | agents as supply-chain actors (AISVS framing); DepDec-Bench −98 vs +1,316 |

## Build order

Per the course author: spine (foundations + rubric) → C# → TypeScript → architecture →
Rust → FileMaker/ADK → Truss → Python → Ruby → Svelte → React → Kotlin → Vue.
Planned modules render as dimmed cards with status notes; each module's volatility
caveats (ADK's macOS-only early access and Feb-2027 preview expiry; Truss's prototype
status) live in `course.json` as **data**, not prose.

## Deploy

GitHub Pages, branch source `main:/docs`. Any push redeploys.
