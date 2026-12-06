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
- **Language tracks** — TypeScript, C#, Rust, FileMaker/ADK, Truss — each scores against
  the rubric with per-language justification.
- **Agentic Architecture** — the tl-learning-plan branch: review gates that don't depend
  on attention, trust boundaries, provenance.

## Material is data, not pages

The entire corpus lives in `modules/*.json` + `course.json`, validated against
`module.schema.json` / `course.schema.json`. `scripts/render.py` reads the data and
emits pages from one vendored shell. **No module gets its own hand-written page.**

The schema is built to outlive this renderer: the same JSON should eventually feed an
app (DevMaxx-class) without transformation. Fields exist for what a future app needs
(`status.maturity`, `role_in_course.relates_to`, `scores`, `dimensions[].scale`) even
where this renderer only partially displays them today.

```bash
python3 scripts/render.py            # validate + render + URL-check
python3 scripts/render.py --no-net   # validate + render only
```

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
Rust → FileMaker/ADK → Truss. Planned modules render as dimmed cards with status notes;
each module's volatility caveats (ADK's macOS-only early access and Feb-2027 preview
expiry; Truss's prototype status) live in `course.json` as **data**, not prose.

## Deploy

GitHub Pages, branch source `main:/docs`. Any push redeploys.
