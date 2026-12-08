#!/usr/bin/env python3
"""Safe Agentic Engineering — fractal course renderer.

Reads course.json + modules/*.json (the ONLY content source; both validate
against course.schema.json / module.schema.json) and emits:

  docs/index.html                — course overview (module cards + graph + scores matrix)
  docs/<module-id>/index.html    — one page per live module (own graph, own capabilities)

One shell (shell/course-overview.html, vendored from tl-learning-plan), N datasets.
The JSON is written to be portable: a future app (DevMaxx-class) should be able to
consume modules/*.json unchanged.

Hard rules enforced here (each exists because something broke without it):
  - JSON Schema validation of every module + the manifest, before render.
  - module ids in course.json must exactly match modules/*.json ids.
  - the shell's localStorage key is replaced everywhere (2 hits) or the render fails.
  - validate_css: a patch swallowed .resource-info once and shipped broken styles.
  - every resource URL is curl-checked unless --no-net; 200/403-with-content is OK.
  - anchors: course overview links #module-<id>; module pages link back to ../.
"""

import json
import pathlib
import re
import subprocess
import sys

ROOT = pathlib.Path(__file__).resolve().parent.parent
MODULES_DIR = ROOT / "modules"
DOCS = ROOT / "docs"
SHELL = ROOT / "shell" / "course-overview.html"
PROGRESS_KEY = "sae-progress"
# Mermaid is vendored: the pinned 11.17.2 UMD build ships in vendor/ and the
# renderer copies it into docs/assets/, so captures never fetch from a CDN.
MERMAID_VENDOR = ROOT / "vendor" / "mermaid-11.17.2.min.js"
MERMAID_ASSET = DOCS / "assets" / "mermaid.min.js"
RUBRIC_KEY = "scoring-rubric-v1"
# The rubric's comparison columns are claims from course.json, in the same order
# as dimension_table's per-language columns. The middle value is the key the
# dimension data uses (filemaker-adk's manifest id vs the `filemaker` column).
# This is the registry of known tracks, not the set of pages: a key can land
# before its manifest entry, and present_tracks() filters it out until it does.
TRACKS = [
    ("rust", "rust", "Rust"),
    ("csharp", "csharp", "Csharp"),
    ("typescript", "typescript", "Typescript"),
    ("filemaker-adk", "filemaker", "FileMaker"),
    ("truss", "truss", "Truss"),
    ("python", "python", "Python"),
    ("ruby", "ruby", "Ruby"),
    ("kotlin", "kotlin", "Kotlin"),
    ("react", "react", "React"),
    ("svelte", "svelte", "Svelte"),
    ("vue", "vue", "Vue"),
]
# Language display names for the per-language note tables (foundations).
NOTES_LANGS = [
    ("rust", "Rust"),
    ("csharp", "Csharp"),
    ("typescript", "Typescript"),
    ("filemaker", "Filemaker"),
    ("truss", "Truss"),
    ("python", "Python"),
    ("ruby", "Ruby"),
    ("kotlin", "Kotlin"),
    ("react", "React"),
    ("svelte", "Svelte"),
    ("vue", "Vue"),
]

# Phone-width rail labels. The five dimension names wrap into three ragged
# lines when squeezed into 390px; each score value shows one of these instead
# while the full name stays in the header band (desktop) and aria-label.
RAIL_PHONE_LABELS = {
    "totality": "Totality",
    "locality": "Locality",
    "testability": "Testability",
    "readability": "Readability",
    "blast-radius": "Blast",
}

# The site nav groups modules by kind: the course spine first, then the tracks.
# Group labels are presentation, not data; the links inside come from the
# manifest and build_order.
NAV_GROUPS = (
    ("Course", ("concept", "rubric", "architecture")),
    ("Language tracks", ("language",)),
)


def present_tracks(course):
    """The known tracks that course.json actually declares, in TRACKS order.

    A language key lands in the schema and in TRACKS before its manifest entry
    exists, so the language is known without rendering a column or rail row for
    a track that has no data. The mirror failure is a language module the
    registry does not know: it would render a page with no comparison row, so
    the build stops and names the missing key instead.
    """
    known = {track[0] for track in TRACKS}
    unknown = [m["id"] for m in course["modules"]
               if m.get("kind") == "language" and m["id"] not in known]
    if unknown:
        sys.exit(f"FAIL: language module(s) {unknown} are not in TRACKS; "
                 "add the track id and display name to scripts/render.py")
    declared = {m["id"] for m in course["modules"]}
    return [track for track in TRACKS if track[0] in declared]
SELF_SITE = "https://cristoslc.github.io/safe-agentic-engineering-learning-plan/"
RETIRED_SITE = "https://cristoslc.github.io/safe-agentic-engineering/"
# The source link in the page header and the overview footer. The vendored TL
# shell shipped its sister repo URL; this repo's URL is set here, once.
REPO_URL = "https://github.com/cristoslc/safe-agentic-engineering-learning-plan"

try:
    import jsonschema
except ImportError:
    # Homebrew Python is externally managed (PEP 668) and refuses pip installs,
    # so point at the project venv rather than a command that cannot work.
    sys.exit(
        "need jsonschema, and system Python refuses pip installs (PEP 668).\n"
        "Build inside the project venv:\n"
        "  python3 -m venv .venv\n"
        "  .venv/bin/pip install -r requirements.txt\n"
        "  .venv/bin/python scripts/render.py --no-net"
    )


def load_all():
    course = json.loads((ROOT / "course.json").read_text(encoding="utf-8"))
    course_schema = json.loads((ROOT / "course.schema.json").read_text(encoding="utf-8"))
    module_schema = json.loads((ROOT / "module.schema.json").read_text(encoding="utf-8"))

    jsonschema.validate(course, course_schema)

    modules = {}
    for f in sorted(MODULES_DIR.glob("*.json")):
        d = json.loads(f.read_text(encoding="utf-8"))
        jsonschema.validate(d, module_schema)
        modules[d["id"]] = d

    # Planned modules have no data file yet — allowed. Live ones must exist.
    live_ids = [m["id"] for m in course["modules"] if m["status"] == "live"]
    missing_live = [i for i in live_ids if i not in modules]
    if missing_live:
        sys.exit(f"FAIL: live modules missing data files: {missing_live}")
    manifest_ids = {m["id"] for m in course["modules"]}
    orphan = set(modules) - manifest_ids
    if orphan:
        print(f"WARN: data files not in course.json manifest: {sorted(orphan)}")

    # Text fields are prose: markup in data renders literally or gets escaped.
    bad_markup = []
    for mid, d in modules.items():
        fields = [("overview", d.get("overview"))]
        bridge = d.get("bridge") or {}
        fields += [("bridge.lead", bridge.get("lead")), ("bridge.text", bridge.get("text"))]
        for cap in d.get("capabilities", []):
            for key in ("situation", "changes", "ready", "practice", "agentic"):
                fields.append((f"capability {cap['id']}.{key}", cap.get(key)))
        for dim in d.get("dimensions", []):
            for key in ("name", "question", "responds_to"):
                fields.append((f"dimension {dim.get('id', '?')}.{key}", dim.get(key)))
            for s in dim.get("scale", []):
                fields += [("scale.label", s["label"]), ("scale.example", s["example"])]
        for entry in d.get("glossary") or []:
            fields.append((f"glossary {entry['term']!r} definition", entry["definition"]))
        for where, text in fields:
            if text and re.search(r"\*\*|\]\(|</?[a-zA-Z][^>]*>", text):
                bad_markup.append(f"{mid}:{where}")
    if bad_markup:
        sys.exit(f"FAIL: markup in text fields (use structure, not markup): {bad_markup}")

    # A glossary term is matched against escaped prose, so it cannot carry
    # characters escaping would split; and a term is only ever wrapped on a
    # live module page, so a planned module must not declare one yet.
    bad_terms = []
    live_set = set(live_ids)
    for mid, d in modules.items():
        for entry in d.get("glossary") or []:
            if mid not in live_set:
                bad_terms.append(f"{mid}: planned module declares a glossary ({entry['term']!r})")
            if not entry["term"].strip():
                bad_terms.append(f"{mid}: empty glossary term")
            elif re.search(r'[<>&"]', entry["term"]):
                bad_terms.append(f"{mid}: glossary term {entry['term']!r} carries markup characters")
    if bad_terms:
        sys.exit(f"FAIL: unusable glossary terms: {bad_terms}")

    # The fractal edge list must name real modules; a dangling id is a build failure.
    bad_edges = []
    for mid, d in modules.items():
        for rel in d.get("role_in_course", {}).get("relates_to", []):
            if rel not in manifest_ids:
                bad_edges.append(f"{mid} -> {rel}")
    if bad_edges:
        sys.exit(f"FAIL: role_in_course.relates_to names unknown modules: {bad_edges}")

    # The site moved; a self-link on the retired path is a 404 the URL check skips.
    retired = []
    for mid, d in modules.items():
        for cap in d.get("capabilities", []):
            for r in cap.get("startResources", []) + cap.get("deeperResources", []):
                if r["url"].startswith(RETIRED_SITE):
                    retired.append(f"{mid}: {r['url']}")
    if retired:
        sys.exit(f"FAIL: resource URLs use the retired site path ({RETIRED_SITE}); "
                 f"use {SELF_SITE}: {retired}")

    return course, modules


def validate_css(shell, required=()):
    """A patch once nested .format-badge.book inside .practice-box, swallowing
    .resource-info and shipping a broken page. Never again."""
    css = re.search(r"<style>(.*?)</style>", shell, re.S)
    if not css:
        sys.exit("FAIL: no <style> block in shell")
    body = css.group(1)
    if body.count("{") != body.count("}"):
        sys.exit(f"FAIL: CSS braces unbalanced ({body.count('{')}/{body.count('}')})")
    for sel in (".resource-info", ".resource-time", ".resource-title", ".resource-author",
                ".resource-desc", ".format-badge.book", ".practice-box", ".subsection-body",
                ".ready-box", ".cap-number", ".cap-title", ".cap-check") + tuple(required):
        if not re.search(r"^\s*" + re.escape(sel) + r"\s*[^{]*\{", body, re.M):
            sys.exit(f"FAIL: {sel} has no CSS rule (swallowed by a bad patch?)")
    m = re.search(r"^\s*\.resource-info\s*\{([^}]*)\}", body, re.M)
    if not m or "flex-grow" not in m.group(1):
        sys.exit("FAIL: .resource-info lost its flex-grow declaration")


def url_verdict(code):
    """200 and 403 (bot-blocked but real) are verified. 429 is throttled but
    real: the host refused the request, not the path. Everything else is a
    dead or broken link and stays fatal."""
    if code in ("200", "403"):
        return "ok"
    if code == "429":
        return "throttled"
    return "bad"


def check_urls(modules, use_net=True):
    if not use_net:
        return
    urls = {}
    for mid, d in modules.items():
        for cap in d.get("capabilities", []):
            for r in cap.get("startResources", []) + cap.get("deeperResources", []):
                urls.setdefault(r["url"], mid)
    bad = []
    throttled = []
    for u, mid in urls.items():
        if u.startswith(SELF_SITE):
            continue  # self-references resolve once deployed; checked post-deploy
        try:
            r = subprocess.run(
                ["curl", "-sS", "-o", "/dev/null", "-w", "%{http_code}", "-L", "--max-time", "20",
                 "-A", "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/126 Safari/537.36", u],
                capture_output=True, text=True, timeout=30)
            code = r.stdout.strip()
        except Exception as e:
            code = f"ERR:{e}"
        verdict = url_verdict(code)
        if verdict == "throttled":
            throttled.append(f"[{mid}] {u}")
        elif verdict == "bad":
            bad.append(f"{code} [{mid}] {u}")
    if bad:
        print("URL CHECK FAILURES:")
        for b in bad:
            print("  " + b)
        sys.exit(1)
    if throttled:
        print(f"note: {len(throttled)} URL(s) throttled (429) but real:")
        for t in throttled:
            print("  " + t)
    print(f"URL check: {len(urls) - len(throttled)} unique URLs OK, "
          f"{len(throttled)} verified-with-throttle")


def esc(s):
    return (s.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;")
             .replace('"', "&quot;"))


def glossary_pattern(term):
    """Whole-word, case-sensitive. Underscore counts as a word character so an
    identifier like `blast_radius` never matches a prose term by accident."""
    return re.compile(r"(?<![A-Za-z0-9_])" + re.escape(term) + r"(?![A-Za-z0-9_])")


class GlossaryWeaver:
    """Per-box first occurrences for one module page.

    The operator's correction scopes "first appearance ... in any capability"
    to each numbered capability box: `box(i)` wraps the first mention of a term
    inside box i, ignores that term's later mentions in the same box, and each
    box starts clean, so a term that appears in three boxes is wrapped once in
    each. Text outside the boxes (summary, overview, bridge, page chrome) is
    never wrapped. A term no box carries is a data defect: `missing()` reports
    it and the page render fails, because a glossary entry a reader cannot reach
    is a silent no-op.
    """

    def __init__(self, mod):
        self.mod = mod["id"]
        self.entries = [(e["term"], e["definition"]) for e in mod.get("glossary") or []]
        self.definitions = {term: definition for term, definition in self.entries}
        if len(self.definitions) != len(self.entries):
            sys.exit(f"FAIL: {self.mod}: glossary declares the same term twice")
        self.slugs = {}
        for term in self.definitions:
            slug = re.sub(r"[^a-z0-9]+", "-", term.lower()).strip("-")
            if not slug:
                sys.exit(f"FAIL: {self.mod}: glossary term {term!r} has no id-safe slug")
            self.slugs[term] = slug
        self.matched = set()

    def box(self, index):
        return GlossaryBox(self, index)

    def missing(self):
        """Terms that no capability box on this page carries."""
        return [term for term in self.definitions if term not in self.matched]


class GlossaryBox:
    """One capability box's weaving pass over its prose, in render order."""

    def __init__(self, weaver, index):
        self.weaver = weaver
        self.index = index
        self.wrapped = set()

    def markup(self, term, matched):
        tip_id = f"glossary-{self.weaver.slugs[term]}-{self.index}"
        return (f'<span class="gl-term" tabindex="0" aria-describedby="{tip_id}">'
                f"{matched}"
                f'<span class="gl-tip" id="{tip_id}" role="tooltip">'
                f'<span class="gl-tip-term">{matched}</span>'
                f'<span class="gl-tip-def">{esc(self.weaver.definitions[term])}</span>'
                "</span></span>")

    def weave(self, text):
        """Wrap the first mention of each not-yet-wrapped term in this box."""
        if not text or not self.weaver.entries:
            return text
        pending = []
        for term in self.weaver.definitions:
            if term in self.wrapped:
                continue
            pending.extend((m.start(), m.end(), term)
                           for m in glossary_pattern(term).finditer(text))
        if not pending:
            return text
        pending.sort()
        claimed, chosen = [], []
        for start, end, term in pending:
            if term in self.wrapped:
                continue
            if any(start < taken_end and taken_start < end
                   for taken_start, taken_end in claimed):
                continue
            claimed.append((start, end))
            chosen.append((start, end, term))
            self.wrapped.add(term)
            self.weaver.matched.add(term)
        out, cursor = [], 0
        for start, end, term in chosen:
            out.append(text[cursor:start])
            out.append(self.markup(term, text[start:end]))
            cursor = end
        out.append(text[cursor:])
        return "".join(out)


def glossary_section_html(mod):
    """The readable glossary, after the last numbered capability box.

    The in-box wrap defines a term where it first appears; this section is where
    a visitor can see the module's vocabulary in one place and learn the page
    has a glossary at all. One definition-list row per declared term, the term
    in the wrap's dotted link color, the definition as plain prose. A module
    with no glossary renders no section (the planned architecture page).
    """
    entries = mod.get("glossary") or []
    if not entries:
        return ""
    rows = "".join(
        '<div class="glossary-row">'
        f'<dt class="glossary-term">{esc(entry["term"])}</dt>'
        f'<dd class="glossary-def">{esc(entry["definition"])}</dd>'
        "</div>"
        for entry in entries
    )
    return (
        '<section class="glossary" id="glossary" aria-labelledby="glossary-heading">'
        '<div class="section-label" id="glossary-heading">Glossary</div>'
        f'<dl class="glossary-list">{rows}</dl>'
        "</section>"
    )


def score_label(key):
    """Display label for a score key: blast_radius -> 'Blast radius'.

    One helper for every renderer, so a new snake_case key reads as words
    instead of leaking the schema name into the UI.
    """
    return key.replace("_", " ").capitalize()


def module_status(course):
    return {m["id"]: m["status"] for m in course["modules"]}


def derive_graph(course, graph):
    """Status and labels are derived facts: drop hand-authored class/style
    directives that encode status, emit the planned class from each module's
    status, and rewrite each node label from the manifest title."""
    nodes = course["graph"]["graph_nodes"]
    manifest = {m["id"]: m for m in course["modules"]}
    status = module_status(course)
    for nid, mid in nodes.items():
        title = manifest[mid]["title"]
        if '"' in title:
            sys.exit(f"FAIL: graph node {nid} title contains a quote: {title!r}")
        graph, hits = re.subn(rf'^(\s*){re.escape(nid)}\["[^"]*"\]',
                              lambda m: f'{m.group(1)}{nid}["{title}"]', graph, flags=re.M)
        if not hits:
            sys.exit(f"FAIL: graph node {nid} has no definition in course.json graph.mermaid")
    graph = re.sub(r"^\s*class\s+[^\n]*\n?", "", graph, flags=re.M)
    planned = [nid for nid, mid in nodes.items() if status.get(mid) == "planned"]
    for nid in planned:
        # A `style` line beats a classDef in Mermaid, so a planned node must not
        # keep one or it renders solid despite its class.
        graph = re.sub(rf"^\s*style\s+{re.escape(nid)}\s+[^\n]*\n?", "", graph, flags=re.M)
    if planned:
        graph = graph.rstrip() + "\n    class " + ",".join(planned) + " planned\n"
    return graph


def validate_graph_labels(course, graph):
    """Fail the build when a graph label has drifted from its module title."""
    manifest = {m["id"]: m for m in course["modules"]}
    problems = []
    for nid, mid in course["graph"]["graph_nodes"].items():
        m = re.search(rf'^\s*{re.escape(nid)}\["([^"]*)"\]', graph, re.M)
        if not m:
            problems.append(f"graph node {nid} has no label definition")
        elif m.group(1) != manifest[mid]["title"]:
            problems.append(f"graph node {nid} label {m.group(1)!r} != "
                            f"module title {manifest[mid]['title']!r}")
    if problems:
        sys.exit("FAIL: graph label drift:\n  " + "\n  ".join(problems))


def validate_graph_status(course, graph):
    """Fail the build when a node's class has drifted from its module's status."""
    nodes = course["graph"]["graph_nodes"]
    status = module_status(course)
    planned_in_graph = set()
    for m in re.finditer(r"^\s*class\s+([^\n]+?)\s+planned\s*$", graph, re.M):
        planned_in_graph.update(n.strip() for n in m.group(1).split(",") if n.strip())
    styled = set(re.findall(r"^\s*style\s+(\w+)\s", graph, re.M))
    problems = []
    for mid in status:
        if mid not in nodes.values():
            problems.append(f"module {mid} has no graph node in graph_nodes")
    for nid, mid in nodes.items():
        if mid not in status:
            problems.append(f"graph node {nid} maps to unknown module {mid}")
            continue
        st = status[mid]
        if st == "planned" and nid not in planned_in_graph:
            problems.append(f"planned module {mid} node {nid} is not class planned")
        if st == "live" and nid in planned_in_graph:
            problems.append(f"live module {mid} node {nid} is class planned")
        if st == "planned" and nid in styled:
            problems.append(f"planned module {mid} node {nid} has a style override")
    if problems:
        sys.exit("FAIL: graph status drift:\n  " + "\n  ".join(problems))


def validate_build_order(course):
    """Fail the build when build_order names a module the manifest does not define."""
    manifest_ids = {m["id"] for m in course["modules"]}
    unknown = [mid for mid in course.get("build_order", []) if mid not in manifest_ids]
    if unknown:
        sys.exit(f"FAIL: build_order ids not in course.json modules: {unknown}")


def resource_html(r):
    s = (f'<div class="resource"><span class="format-badge {esc(r["format"])}">'
         f'{esc(r["format"])}</span><div class="resource-info">'
         f'<div class="resource-title"><a href="{esc(r["url"])}" target="_blank" rel="noopener">'
         f'{esc(r["title"])}</a></div><div class="resource-author">{esc(r["author"])}</div>'
         f'<div class="resource-desc">{esc(r["desc"])}</div></div>'
         f'<span class="resource-time">{esc(r["time"])}</span></div>')
    return s


def cap_body(cap):
    out = []
    if cap.get("situation"):
        out.append('<div class="section-label">The situation</div>')
        out.append(f'<p class="prose">{esc(cap["situation"])}</p>')
    out.append('<div class="section-label">What changes</div>')
    out.append(f'<p class="prose">{esc(cap["changes"])}</p>')
    out.append('<div class="section-label">You\'re ready when</div>')
    out.append(f'<div class="ready-box">{esc(cap["ready"])}</div>')
    return "\n".join(out)


def rubric_labels(modules):
    """Rubric dimension id -> {score: label}: the single home for rung wording.
    Track pages state a claim and borrow the rubric's words for it."""
    rubric = modules.get("scoring-rubric")
    if rubric is None:
        sys.exit("FAIL: no scoring-rubric module to borrow rung labels from")
    index = {}
    for d in rubric.get("dimensions", []):
        if d.get("scale"):
            index[d["id"]] = {s["score"]: s["label"] for s in d["scale"]}
    if not index:
        sys.exit("FAIL: scoring-rubric has no scale-bearing dimensions")
    return index


def rubric_dimensions(modules):
    """The rubric's scale-bearing dimensions in their declared order: the
    column order the grid and the scoreboard both use."""
    rubric = modules.get("scoring-rubric")
    if rubric is None:
        sys.exit("FAIL: no scoring-rubric module to take the dimension order from")
    dims = [d for d in rubric.get("dimensions", []) if d.get("scale")]
    if not dims:
        sys.exit("FAIL: scoring-rubric has no scale-bearing dimensions")
    return dims


def rail_scoreboard_html(course, modules, mod):
    """The rail's compact track scoreboard: this page's language first and
    highlighted, every other track below in TRACKS order, one row per language
    with its five claims. Planned tracks render inert with a badge."""
    dims = rubric_dimensions(modules)
    scores = track_scores(course, dims)
    manifest = {m["id"]: m for m in course["modules"]}
    entries = sorted(present_tracks(course), key=lambda t: 0 if t[0] == mod["id"] else 1)
    head = "".join(f"<span>{esc(d['name'])}</span>" for d in dims)
    rows = []
    for module_id, lang, label in entries:
        m = manifest[module_id]
        values = "".join(
            f'<span class="rail-score-value" '
            f'data-label="{esc(RAIL_PHONE_LABELS.get(d["id"], d["name"]))}">'
            f'{scores[lang][d["id"]]}</span>' for d in dims)
        aria = ", ".join(f"{d['name']} {scores[lang][d['id']]}" for d in dims)
        name = f'<span class="rail-score-name">{esc(label)}</span>'
        if m["status"] == "live":
            own = " own" if module_id == mod["id"] else ""
            rows.append(f'<li><a class="rail-score{own}" href="../{module_id}/" '
                        f'aria-label="{esc(label)}: {esc(aria)}">{name}{values}</a></li>')
        else:
            rows.append(f'<li><span class="rail-score planned" '
                        f'aria-label="{esc(label)} (planned): {esc(aria)}">'
                        f'<span class="rail-score-name">{esc(label)} '
                        '<span class="planned-badge">Planned</span></span>'
                        f'{values}</span></li>')
    return ('<div class="rail-scores">'
            '<h3>Where the tracks sit</h3>'
            f'<div class="rail-scores-head" aria-hidden="true"><span>Language</span>{head}</div>'
            f'<ul class="rail-scores-list">{"".join(rows)}</ul></div>')


def track_claim_html(course, mod, labels):
    """A language track shows where it sits, not a second ladder: the claim
    comes from course.json, the rung wording from the rubric module, and the
    self-assessment lives on the rubric page only. Any per-track scale data
    stays inert."""
    manifest = {m["id"]: m for m in course["modules"]}
    claims = (manifest.get(mod["id"]) or {}).get("scores") or {}
    out = ['<div class="track-claims">']
    for d in mod.get("dimensions", []):
        if not d.get("scale"):
            continue
        dim_id = d["id"]
        score = claims.get(score_key(dim_id))
        if score is None:
            sys.exit(f"FAIL: {mod['id']} dimension {dim_id} has no score claim in course.json")
        rung = labels.get(dim_id, {}).get(score)
        if rung is None:
            sys.exit(f"FAIL: {mod['id']} claims {dim_id}={score}, "
                     "but the rubric has no rung at that score")
        out.append(
            f'<div class="track-dimension" id="dimension-{esc(dim_id)}">'
            f'<div class="section-label">{esc(d["name"])}</div>'
            f'<p class="prose track-question">{esc(d["question"])}</p>'
            f'<p class="track-claim"><span class="track-score">{score}</span> '
            f'{esc(rung)}</p>'
            f'<p class="prose track-responds"><em>{esc(d.get("responds_to", ""))}</em></p>'
            "</div>")
    out.append('<p class="track-rubric-link">These are the track&rsquo;s claims, not your '
               'score. <a href="../scoring-rubric/">Score your own system on The Scoring '
               "Rubric</a>.</p>")
    out.append("</div>")
    return "".join(out)


TRACK_CLAIM_CSS = """
  /* Language-track claims (read-only; the rubric owns the ladder) */
  .track-dimension { margin: 0.9rem 0 0; }
  .track-question { margin: 0.2rem 0 0.3rem; }
  .track-claim { font-size: 0.95rem; font-weight: 600; margin: 0.1rem 0 0.3rem; }
  .track-score { display: inline-block; min-width: 1.4rem; text-align: center; background: var(--accent); color: var(--on-accent); border-radius: 999px; padding: 0.05rem 0.4rem; font-weight: 800; }
  .track-responds { color: var(--text-secondary); font-size: 0.82rem; }
  .track-rubric-link { margin: 0.8rem 0 0.2rem; font-size: 0.85rem; }
"""

GLOSSARY_CSS = """
  /* Glossary: the first occurrence of a declared term, defined on the spot.
     The card opens on :hover / :focus with CSS alone; the script only places
     it, because an inline term that breaks across lines gives an absolute
     child the first fragment as its containing block. */
  .gl-term { position: relative; color: var(--accent); border-bottom: 1px dotted var(--accent); cursor: help; }
  .gl-term:focus-visible { outline: 2px solid var(--focus); outline-offset: 2px; border-radius: 2px; }
  .gl-tip { display: none; position: absolute; left: 0; top: calc(100% + 0.4rem); z-index: 40; width: max-content; max-width: min(20rem, calc(100vw - 2rem)); padding: 0.55rem 0.7rem; background: var(--surface); color: var(--text); border: 1px solid var(--accent); border-left-width: 3px; border-radius: var(--radius); box-shadow: 0 6px 22px rgba(0, 0, 0, 0.18); font-size: 0.82rem; line-height: 1.45; font-weight: 400; text-align: left; white-space: normal; }
  .gl-term:hover .gl-tip, .gl-term:focus .gl-tip, .gl-term.is-open .gl-tip { display: block; }
  .gl-tip-term { display: block; font-weight: 700; color: var(--accent); margin-bottom: 0.2rem; }
  .gl-tip-def { display: block; }
  /* The readable glossary: one row per declared term, after the last capability
     box. The term keeps the in-box wrap's dotted underline and link color so
     the two readings of one declaration look like the same thing. */
  #glossary { margin: 1.1rem 0 0; }
  .glossary-list { margin: 0.35rem 0 0; }
  .glossary-row + .glossary-row { margin-top: 0.7rem; }
  .glossary-term { display: inline-block; color: var(--accent); border-bottom: 1px dotted var(--accent); font-weight: 700; line-height: 1.35; }
  .glossary-def { margin: 0.2rem 0 0; font-size: 0.9rem; line-height: 1.6; }
"""


def dimension_table(dims):
    """Per-language notes with dimensions as columns, the rubric grid's
    orientation. A language with no notes renders no row; an entirely empty
    table still fails the build."""
    if not dims:
        return ""
    langs = [(key, label) for key, label in NOTES_LANGS
             if any(d.get(key) not in (None, "", "—") for d in dims)]
    if not langs:
        sys.exit("FAIL: per-language dimension table is entirely empty (every cell '—'). "
                 "Either the data carries per-language notes or the table must not render.")
    head = "".join(
        f'<th scope="col">{esc(d["name"])}'
        f'<span class="dim-q">{esc(d["question"])}</span></th>'
        for d in dims)
    rows = "".join(
        f'<tr><th scope="row">{esc(label)}</th>'
        + "".join(
            f'<td data-label="{esc(d["name"])}">{esc(d.get(key, "—"))}</td>'
            for d in dims)
        + "</tr>"
        for key, label in langs)
    return ('<div style="overflow-x:auto;margin:0.6rem 0;">'
            '<table class="dim-table dim-transposed">'
            f'<thead><tr><th scope="col">Language</th>{head}</tr></thead>'
            f"<tbody>{rows}</tbody></table></div>")


def score_key(dim_id):
    """Dimension ids are slugs (blast-radius); course.json score keys are
    snake_case (blast_radius). One convention, one place."""
    return dim_id.replace("-", "_")


def track_scores(course, dims):
    """The comparison column values, read from each language track's `scores`
    claim in course.json. A missing claim is a build failure: a silently empty
    column would read as "that language scores nothing"."""
    manifest = {m["id"]: m for m in course["modules"]}
    keys = {d["id"]: score_key(d["id"]) for d in dims}
    scores, problems = {}, []
    for module_id, lang, _label in present_tracks(course):
        module = manifest[module_id]
        claimed = module.get("scores") or {}
        missing = [d for d, key in keys.items() if key not in claimed]
        if missing:
            problems.append(f"{module_id} claims no score for {missing} "
                            f"(looked for {[keys[d] for d in missing]})")
            continue
        scores[lang] = {d: claimed[key] for d, key in keys.items()}
    if problems:
        sys.exit("FAIL: rubric comparison cannot be built:\n  " + "\n  ".join(problems))
    return scores


def scale_list_html(d):
    """A static rung list for scale-bearing dimensions on non-rubric modules.
    Language tracks carry abridged scales (the rungs that language occupies),
    so they stay reference material, not a scoring surface."""
    anchor = f' id="dimension-{esc(d["id"])}"' if d.get("id") else ""
    out = [f'<div{anchor} style="margin-top:0.9rem">'
           f'<div class="section-label">{esc(d["name"])} — {esc(d["question"])}</div>',
           f'<p class="prose" style="margin:0.2rem 0 0.3rem"><em>{esc(d.get("responds_to", ""))}</em></p>',
           '<div class="resources">']
    for s in d["scale"]:
        out.append(f'<div class="resource"><span class="format-badge reference">{s["score"]}</span>'
                   f'<div class="resource-info"><div class="resource-title">{esc(s["label"])}</div>'
                   f'<div class="resource-desc">{esc(s["example"])}</div></div></div>')
    out.append("</div></div>")
    return "".join(out)


def rubric_html(course, dims):
    """The interactive self-assessment: one radio group per scale-bearing
    dimension, a live summary table, and the language comparison on demand.
    Everything here is derived from the module data and course.json claims."""
    scores = track_scores(course, dims)
    top_rung = sum(max(s["score"] for s in d["scale"]) for d in dims)

    blocks = []
    for d in dims:
        dim_id = esc(d["id"])
        rungs = []
        for s in d["scale"]:
            rungs.append(
                '<label class="rubric-option">'
                f'<input type="radio" name="rubric-{dim_id}" value="{s["score"]}" '
                'class="rubric-option-input">'
                f'<span class="rubric-option-text">{s["score"]} &mdash; {esc(s["label"])}</span>'
                f'<span class="rubric-option-example">{esc(s["example"])}</span>'
                "</label>")
        blocks.append(
            f'<section class="rubric-dimension" data-dimension="{dim_id}" id="dimension-{dim_id}">'
            f'<h3 class="rubric-question">{esc(d["question"])}</h3>'
            f'<p class="rubric-responds">{esc(d.get("responds_to", ""))}</p>'
            f'<div class="rubric-options" role="radiogroup" aria-label="{esc(d["name"])}">'
            + "".join(rungs) + "</div></section>")

    head = "".join(f'<th scope="col">{esc(d["name"])}</th>' for d in dims)
    yours = "".join(
        f'<td class="rubric-yours-cell" data-dimension="{esc(d["id"])}" '
        'data-state="unanswered">Not scored</td>' for d in dims)
    track_rows = "".join(
        f'<tr data-track="{esc(lang)}"><th scope="row">{esc(label)}</th>'
        + "".join(f"<td>{scores[lang][d['id']]}</td>" for d in dims)
        + "</tr>"
        for _mid, lang, label in present_tracks(course))

    return (
        '<div class="rubric" id="rubric">'
        '<div class="section-label">Score your system</div>'
        '<p class="rubric-hint">Pick the rung that matches your stack for each dimension. '
        'Nothing leaves this browser; answers are stored locally.</p>'
        + "".join(blocks)
        + '<div class="section-label">Your system</div>'
        f'<p class="rubric-total" id="rubric-total" aria-live="polite">Your system: 0 of {top_rung}</p>'
        '<button class="filter-btn" id="rubric-compare" aria-pressed="false" '
        'aria-controls="rubric-compare-table">Compare with target languages</button>'
        '<div class="rubric-grid-wrap">'
        '<table class="dim-table rubric-grid" id="rubric-yours-table">'
        f'<thead><tr><th scope="col">Assessment</th>{head}</tr></thead>'
        f'<tbody><tr data-row="yours"><th scope="row">Your system</th>{yours}</tr></tbody>'
        f'<tbody id="rubric-compare-table" hidden>{track_rows}</tbody>'
        "</table></div>"
        "</div>")



def score_pills(scores):
    if not scores:
        return ""
    chips = "".join(
        f'<span class="score-chip" title="{esc(score_label(k))}">{esc(score_label(k))} '
        f'<b>{v}/5</b></span>' for k, v in scores.items())
    return f'<div class="score-pills">{chips}</div>'


DIM_TABLE_CSS = """
  .dim-table { border-collapse: collapse; width: 100%; font-size: 0.78rem; }
  .dim-table th, .dim-table td { border: 1px solid var(--border); padding: 0.35rem 0.5rem; text-align: left; vertical-align: top; }
  .dim-table thead th { background: var(--accent-light); color: var(--accent-on-light); font-size: 0.72rem; text-transform: uppercase; letter-spacing: 0.04em; }
  .dim-table .dim-q { font-style: italic; color: var(--text-secondary); min-width: 14rem; }
  .dim-table.dim-transposed { table-layout: fixed; min-width: 880px; }
  .dim-table.dim-transposed th:first-child { width: 6.5rem; }
  .dim-table.dim-transposed th .dim-q { display: block; min-width: 0; margin-top: 0.25rem; font-size: 0.7rem; font-weight: 400; font-style: italic; text-transform: none; letter-spacing: 0; }
  .score-pills { display: flex; flex-wrap: wrap; gap: 0.4rem; margin: 0.4rem 0 0.2rem; }
  .score-chip { background: var(--accent-light); color: var(--accent-on-light); border-radius: 999px; padding: 0.12rem 0.55rem; font-size: 0.72rem; font-weight: 600; white-space: nowrap; }
  .score-chip b { font-weight: 800; }
  .status-banner { background: var(--c7-light); color: var(--c7-on-light); border-left: 3px solid var(--c7); padding: 0.5rem 0.8rem; border-radius: 0 var(--radius) var(--radius) 0; font-size: 0.82rem; margin: 0.5rem 0; }
  .planned { opacity: 0.55; }
  .overview .module-list { display: flex; flex-direction: column; }
  .overview .cap-title a { color: var(--accent); text-decoration: none; }
  .overview .cap-title a:hover { text-decoration: underline; }
  .overview .status-badge { display: inline-block; font-size: 0.66rem; font-weight: 700; text-transform: uppercase; letter-spacing: 0.05em; padding: 0.12rem 0.5rem; border-radius: 999px; white-space: nowrap; }
  .overview .status-badge.badge-live { background: var(--c6-light); color: var(--c6-on-light); }
  .overview .status-badge.badge-planned { background: var(--c7-light); color: var(--c7-on-light); }
  .overview .filters-row { justify-content: flex-end; }
  .related-modules { font-size: 0.78rem; color: var(--text-secondary); margin: 0.15rem 0 0; }
  .related-modules .related-label { font-weight: 600; color: var(--text); }
  .related-modules .planned-ref { opacity: 0.65; }
  .bridge-box strong { font-weight: 700; }

  /* Rubric pages drop the rail and take the full width. */
  .layout.no-rail { grid-template-columns: 1fr; }
  @media (max-width: 960px) { .layout.no-rail { grid-template-rows: auto 1fr; } }

  /* Course strip: reading order from build_order, not the relates_to edges. */
  .course-strip { display: grid; grid-template-columns: 1fr auto 1fr; align-items: center; gap: 0.5rem; font-size: 0.78rem; margin: 0 0 0.75rem; padding-bottom: 0.55rem; border-bottom: 1px solid var(--border); }
  .course-strip-link { text-decoration: none; }
  .course-strip-link.next { text-align: right; }
  .course-strip-home { text-align: center; font-weight: 600; }
  .course-strip-empty { display: block; }
  .course-strip .planned-badge { background: var(--c7-light); color: var(--c7-on-light); font-size: 0.62rem; font-weight: 700; text-transform: uppercase; letter-spacing: 0.04em; padding: 0.1rem 0.4rem; border-radius: 999px; white-space: nowrap; }
  @media (max-width: 640px) {
    .course-strip { grid-template-columns: 1fr; gap: 0.2rem; }
    .course-strip-link.next, .course-strip-home { text-align: left; }
    .course-strip-empty { display: none; }
  }

  /* Rail scoreboard: the track's five claims, own language first. */
  .rail-scores { margin: 1rem 0 0.4rem; }
  .rail-scores h3 { font-size: 0.72rem; text-transform: uppercase; letter-spacing: 0.05em; color: var(--text-secondary); margin: 0 0 0.45rem; }
  .rail-scores-head, .rail-score { display: grid; grid-template-columns: minmax(5rem, 1.15fr) repeat(5, 1fr); gap: 0.25rem; align-items: center; }
  .rail-scores-head { font-size: 0.6rem; text-transform: uppercase; letter-spacing: 0.02em; color: var(--text-secondary); padding: 0 0.4rem 0.3rem; }
  .rail-scores-list { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 0.2rem; }
  .rail-score { padding: 0.35rem 0.4rem; border-radius: var(--radius); font-size: 0.8rem; text-decoration: none; color: var(--accent); }
  .rail-score.own { background: var(--accent-light); color: var(--accent); border-left: 3px solid var(--accent); font-weight: 700; }
  .rail-score:not(.own):hover { background: var(--accent-light); }
  .rail-score-value { text-align: center; font-variant-numeric: tabular-nums; }
  .rail-score.planned { color: var(--text-secondary); }
  .rail-scores .planned-badge { background: var(--c7-light); color: var(--c7-on-light); font-size: 0.58rem; font-weight: 700; text-transform: uppercase; letter-spacing: 0.04em; padding: 0.08rem 0.35rem; border-radius: 999px; white-space: nowrap; }

  /* Phone width: the six-column rail header has no room for five dimension
     names, so hide it and label each value. Desktop keeps the header band. */
  @media (max-width: 640px) {
    .rail-scores-head { display: none; }
    .rail-score { grid-template-columns: repeat(5, minmax(0, 1fr)); row-gap: 0.2rem; }
    .rail-score-name { grid-column: 1 / -1; }
    .rail-score-value { display: flex; flex-direction: column; align-items: center; font-size: 0.92rem; line-height: 1.1; }
    .rail-score-value::before { content: attr(data-label); margin-bottom: 0.12rem; font-size: 0.52rem; font-weight: 600; text-transform: uppercase; letter-spacing: 0.02em; color: var(--text-secondary); text-align: center; }
  }

  /* Phone width: a transposed scorecard is 880px wide by design, so stack it
     as one card per language instead of asking the reader to scroll sideways. */
  @media (max-width: 640px) {
    .dim-table.dim-transposed { min-width: 0; table-layout: auto; }
    .dim-table.dim-transposed thead { display: none; }
    .dim-table.dim-transposed tbody,
    .dim-table.dim-transposed tr,
    .dim-table.dim-transposed th,
    .dim-table.dim-transposed td { display: block; width: auto; }
    .dim-table.dim-transposed tr { margin: 0 0 0.7rem; border: 1px solid var(--border); border-radius: var(--radius); overflow: hidden; }
    .dim-table.dim-transposed tr:last-child { margin-bottom: 0; }
    .dim-table.dim-transposed th,
    .dim-table.dim-transposed td { border: 0; border-bottom: 1px solid var(--border); padding: 0.4rem 0.55rem; }
    .dim-table.dim-transposed th:first-child { width: auto; }
    .dim-table.dim-transposed tr > *:last-child { border-bottom: 0; }
    .dim-table.dim-transposed th[scope="row"] { background: var(--accent-light); color: var(--accent-on-light); }
    .dim-table.dim-transposed td::before { content: attr(data-label); display: block; margin-bottom: 0.15rem; font-size: 0.62rem; font-weight: 700; text-transform: uppercase; letter-spacing: 0.04em; color: var(--text-secondary); }
  }
"""


RUBRIC_CSS = """
  /* Interactive rubric (rubric page only) */
  .rubric { margin: 0.2rem 0 0.6rem; }
  .rubric-hint { font-size: 0.82rem; color: var(--text-secondary); margin: 0.1rem 0 0.6rem; }
  .rubric-dimension { border: 1px solid var(--border); border-radius: var(--radius); background: var(--surface); padding: 0.7rem 0.85rem; margin: 0.55rem 0; }
  .rubric-question { font-size: 0.9rem; font-weight: 700; margin: 0 0 0.15rem; }
  .rubric-responds { font-size: 0.76rem; color: var(--text-secondary); font-style: italic; margin: 0 0 0.45rem; }
  .rubric-options { display: flex; flex-direction: column; gap: 0.2rem; }
  .rubric-option { display: grid; grid-template-columns: auto 1fr; column-gap: 0.55rem; row-gap: 0.1rem; align-items: start; padding: 0.35rem 0.45rem; border: 1px solid transparent; border-radius: var(--radius); cursor: pointer; }
  .rubric-option:hover { background: var(--accent-light); }
  .rubric-option:has(.rubric-option-input:checked) { background: var(--accent-light); border-color: var(--accent); }
  .rubric-option-input { grid-row: 1 / span 2; margin: 0.2rem 0 0; accent-color: var(--accent); }
  .rubric-option-text { font-size: 0.84rem; font-weight: 600; color: var(--text); }
  .rubric-option-example { font-size: 0.76rem; color: var(--text-secondary); }
  .rubric-grid-wrap { overflow-x: auto; margin: 0.15rem 0 0.2rem; }
  .rubric-grid { table-layout: fixed; min-width: 560px; width: 100%; }
  .rubric-grid th, .rubric-grid td { border: 1px solid var(--border); padding: 0.4rem 0.45rem; text-align: left; vertical-align: top; }
  .rubric-grid thead th { background: var(--accent-light); color: var(--accent-on-light); font-size: 0.68rem; text-transform: uppercase; letter-spacing: 0.03em; }
  .rubric-grid thead th:first-child, .rubric-grid tbody th { width: 7.5rem; }
  .rubric-grid tbody th { font-weight: 600; white-space: nowrap; }
  .rubric-grid tbody[hidden] { display: none; }
  .rubric-grid tr[data-row="yours"] { background: var(--surface); }
  .rubric-yours-cell[data-state="unanswered"] { color: var(--text-secondary); font-style: italic; }
  .rubric-total { font-size: 0.9rem; font-weight: 700; margin: 0.5rem 0 0.6rem; }
  #rubric-compare { margin: 0.1rem 0 0.55rem; }
  table[hidden], tbody[hidden] { display: none; }
"""

# Rubric answers persist under RUBRIC_KEY. The key must appear exactly twice,
# for the same reason the shell's progress key must: a one-hit substitution
# leaves one site writing where the other reads.
RUBRIC_JS = """
(function () {
  var root = document.getElementById('rubric');
  if (!root) return;

  var answers = {};
  try {
    answers = JSON.parse(localStorage.getItem('__RUBRIC_KEY__') || '{}') || {};
  } catch (err) {
    answers = {};
  }

  function saveRubric() {
    var key = '__RUBRIC_KEY__';
    if (Object.keys(answers).length) {
      localStorage.setItem(key, JSON.stringify(answers));
    } else {
      localStorage.removeItem(key);
    }
  }

  var totalEl = document.getElementById('rubric-total');
  var compareBtn = document.getElementById('rubric-compare');
  var compareTable = document.getElementById('rubric-compare-table');
  var totalMax = 0;

  function sections() {
    return Array.prototype.slice.call(root.querySelectorAll('.rubric-dimension'));
  }

  function optionText(dim, score) {
    var input = root.querySelector('.rubric-dimension[data-dimension="' + dim + '"] .rubric-option-input[value="' + score + '"]');
    var text = input && input.parentElement.querySelector('.rubric-option-text');
    return text ? text.textContent.replace(/\\s+/g, ' ').trim() : String(score);
  }

  function cellsFor(dim) {
    return Array.prototype.slice.call(
      root.querySelectorAll('td.rubric-yours-cell[data-dimension="' + dim + '"]')
    );
  }

  function paint(dim) {
    var score = answers[dim];
    var answered = score !== undefined && score !== null && score !== '';
    var text = answered ? optionText(dim, score) : 'Not scored';
    cellsFor(dim).forEach(function (cell) {
      cell.dataset.state = answered ? 'answered' : 'unanswered';
      cell.textContent = text;
    });
  }

  function paintTotal() {
    var sum = 0;
    Object.keys(answers).forEach(function (dim) { sum += Number(answers[dim]) || 0; });
    if (totalEl) totalEl.textContent = 'Your system: ' + sum + ' of ' + totalMax;
  }

  // The max is each dimension's top rung, summed — not a hard-coded 25.
  sections().forEach(function (section) {
    var values = Array.prototype.map.call(
      section.querySelectorAll('.rubric-option-input'),
      function (input) { return Number(input.value); }
    );
    totalMax += values.length ? Math.max.apply(null, values) : 0;
  });

  sections().forEach(function (section) { paint(section.dataset.dimension); });
  root.querySelectorAll('.rubric-option-input').forEach(function (input) {
    var dim = input.closest('.rubric-dimension').dataset.dimension;
    if (String(answers[dim]) === input.value) input.checked = true;
  });
  paintTotal();

  root.addEventListener('change', function (event) {
    var target = event.target;
    if (!target.classList || !target.classList.contains('rubric-option-input')) return;
    var dim = target.closest('.rubric-dimension').dataset.dimension;
    answers[dim] = Number(target.value);
    saveRubric();
    paint(dim);
    paintTotal();
  });

  if (compareBtn && compareTable) {
    compareBtn.addEventListener('click', function () {
      var open = compareBtn.getAttribute('aria-pressed') !== 'true';
      compareBtn.setAttribute('aria-pressed', open ? 'true' : 'false');
      compareTable.hidden = !open;
    });
  }

  // Reset progress clears rubric answers too. The original confirms before it
  // resets, so ask once here and let the original proceed silently.
  if (typeof window.resetProgress === 'function') {
    var baseReset = window.resetProgress;
    window.resetProgress = function () {
      if (!window.confirm('Reset all progress?')) return;
      var realConfirm = window.confirm;
      window.confirm = function () { return true; };
      try {
        baseReset();
      } finally {
        window.confirm = realConfirm;
      }
      answers = {};
      saveRubric();
      root.querySelectorAll('.rubric-option-input').forEach(function (input) { input.checked = false; });
      sections().forEach(function (section) { paint(section.dataset.dimension); });
      paintTotal();
    };
  }
})();
"""

# The CSS opens the card; this places it. An inline term that breaks across
# lines gives an absolutely positioned card the first fragment as its
# containing block, so the card would start mid-paragraph and overflow. Fixed
# coordinates clamped to the viewport are the honest placement; the CSS
# fallback still shows the card if this script never runs.
GLOSSARY_JS = """
(function () {
  var terms = document.querySelectorAll('.gl-term');
  if (!terms.length) return;
  var MARGIN = 12;

  function tipOf(term) {
    return term.querySelector('.gl-tip');
  }

  function place(term) {
    var tip = tipOf(term);
    if (!tip) return;
    tip.style.position = 'fixed';
    tip.style.left = '0px';
    tip.style.top = '0px';
    var rect = tip.getBoundingClientRect();
    if (!rect.width) return;
    var box = term.getBoundingClientRect();
    var maxLeft = Math.max(MARGIN, window.innerWidth - MARGIN - rect.width);
    var left = Math.min(Math.max(box.left, MARGIN), maxLeft);
    var top = box.bottom + 8;
    if (top + rect.height > window.innerHeight - MARGIN) {
      top = Math.max(MARGIN, box.top - rect.height - 8);
    }
    tip.style.left = Math.round(left) + 'px';
    tip.style.top = Math.round(top) + 'px';
  }

  function release(term) {
    var tip = tipOf(term);
    if (!tip) return;
    tip.style.position = '';
    tip.style.left = '';
    tip.style.top = '';
  }

  terms.forEach(function (term) {
    term.addEventListener('mouseenter', function () {
      term.classList.add('is-open');
      place(term);
    });
    term.addEventListener('mouseleave', function () {
      term.classList.remove('is-open');
      release(term);
    });
    term.addEventListener('focus', function () {
      term.classList.add('is-open');
      place(term);
    });
    term.addEventListener('blur', function () {
      term.classList.remove('is-open');
      release(term);
    });
  });

  // A fixed card does not travel with the text it belongs to, so re-place it
  // while the page scrolls instead of closing it out from under the pointer.
  document.addEventListener('scroll', function () {
    var open = document.querySelector('.gl-term.is-open');
    if (open) place(open);
  }, true);
})();
"""

GRAPH_INIT = """%%{init: {
  'theme': 'base',
  'themeVariables': {
    'primaryColor': '#eef0fa',
    'primaryBorderColor': '#00049E',
    'primaryTextColor': '#00049E',
    'lineColor': '#706F6F',
    'fontSize': '13px',
    'fontFamily': 'Arial, sans-serif',
    'edgeLabelBackground': '#ffffff'
  }
}}%%"""

# fill, stroke, text — the palette the hand-written graphs used.
GRAPH_TONES = {
    "blue": ("#eef0fa", "#00049E", "#00049E"),
    "teal": ("#e6f7f7", "#006b6b", "#005555"),
    "green": ("#edf7f1", "#2d7a4a", "#1f6338"),
    "indigo": ("#ededfc", "#1a1f99", "#1a1f99"),
    "plum": ("#f8edf4", "#7a2d5a", "#5e1d45"),
    "amber": ("#fef3e6", "#8a4500", "#6b3600"),
}
GRAPH_TONE_CYCLE = ["blue", "teal", "green", "indigo", "plum", "amber"]


def graph_target(mod, step):
    """The DOM id a graph step names: the capability card, or the dimension
    section the renderer gives an anchor."""
    if step["kind"] == "capability":
        position = next((i for i, c in enumerate(mod["capabilities"], 1)
                         if c["id"] == step["id"]), None)
        if position is None:
            return None
        return f"capability-{position}"
    return f"dimension-{step['id']}"


def graph_node_id(step, target):
    """Node ids encode the jump target: C_capability_1, D_dimension_blast_radius.
    Mermaid appends -<index> to the DOM id, which the shell strips."""
    if not re.fullmatch(r"[a-z0-9-]+", target):
        sys.exit(f"FAIL: graph target {target!r} is not slug-safe")
    return f"{'C' if step['kind'] == 'capability' else 'D'}_{target.replace('-', '_')}"


def page_targets(mod):
    """Every anchor a module page can navigate to."""
    targets = {f"capability-{i}" for i, _ in enumerate(mod["capabilities"], 1)}
    targets |= {f"dimension-{d['id']}" for d in mod.get("dimensions", [])
                if d.get("id") and d.get("scale")}
    return targets


def mermaid_graph(mod):
    """Build the graph from declared steps. Labels come from the referenced
    capability/dimension `short_label`; node ids encode their jump target for
    the shell's click-to-jump handler."""
    steps = (mod.get("graph") or {}).get("steps")
    if not steps:
        sys.exit(f"FAIL: {mod['id']} has no graph steps")
    caps = {c["id"]: c for c in mod["capabilities"]}
    dims = {d.get("id"): d for d in mod.get("dimensions", [])}
    targets = page_targets(mod)
    lines = [GRAPH_INIT, f"graph {(mod['graph'].get('direction') or 'TD')}"]
    styles = []
    node_ids = []
    for i, step in enumerate(steps, 1):
        entity = (caps if step["kind"] == "capability" else dims).get(step["id"])
        if entity is None:
            sys.exit(f"FAIL: {mod['id']} graph step {step['kind']}:{step['id']} resolves to nothing")
        short = entity.get("short_label")
        if not short:
            sys.exit(f"FAIL: {mod['id']} graph step {step['kind']}:{step['id']} has no declared short_label")
        if '"' in short:
            sys.exit(f"FAIL: {mod['id']} graph label contains a quote: {short!r}")
        target = graph_target(mod, step)
        if target not in targets:
            sys.exit(f"FAIL: {mod['id']} graph step {step['kind']}:{step['id']} "
                     f"targets #{target}, which the page does not render")
        node_id = graph_node_id(step, target)
        if node_id in node_ids:
            sys.exit(f"FAIL: {mod['id']} graph steps produce duplicate node id {node_id}")
        node_ids.append(node_id)
        lines.append(f'    {node_id}["{i}. {short}"]')
        tone = step.get("tone") or GRAPH_TONE_CYCLE[(i - 1) % len(GRAPH_TONE_CYCLE)]
        fill, stroke, color = GRAPH_TONES[tone]
        styles.append(f"    style {node_id} fill:{fill},stroke:{stroke},color:{color}")
    lines.append("    " + " --> ".join(node_ids))
    lines.append("    classDef default fill:#eef0fa,stroke:#00049E,stroke-width:2px,"
                 "color:#00049E,font-weight:700,rx:20,ry:20")
    lines.extend(styles)
    return "\n".join(lines) + "\n"


# Filters follow the schema's format enum, not the sister project's five buttons.
FORMAT_ORDER = ["article", "book", "video", "podcast", "guide", "research", "reference", "exercise"]


def filter_nav(mod):
    present = set()
    for cap in mod.get("capabilities", []):
        for r in cap.get("startResources", []) + cap.get("deeperResources", []):
            present.add(r["format"])
    ordered = [f for f in FORMAT_ORDER if f in present]
    buttons = ['<button class="filter-btn" aria-pressed="true" data-filter="all" '
               'aria-describedby="filter-label">All</button>']
    for f in ordered:
        buttons.append(f'<button class="filter-btn" aria-pressed="false" data-filter="{f}" '
                       f'aria-describedby="filter-label">{f.title()}</button>')
    return ('<nav class="filters" aria-label="Filter resources by format">'
            '<span class="filters-label" id="filter-label">Show:</span>'
            + "".join(buttons) + "</nav>")


def related_modules_html(course, mod):
    manifest = {m["id"]: m for m in course["modules"]}
    parts = []
    for mid in mod["role_in_course"]["relates_to"]:
        m = manifest[mid]
        if m["status"] == "live":
            parts.append(f'<a href="../{mid}/">{esc(m["title"])}</a>')
        else:
            parts.append(f'<span class="planned-ref">{esc(m["title"])} (planned)</span>')
    return ('<p class="related-modules"><span class="related-label">Related modules:</span> '
            + " &middot; ".join(parts) + "</p>")


def site_nav_html(course, current_id=None):
    """One site nav for every page, built from the modules manifest.

    Home and module pages share it; only the relative prefix and the current
    marker differ. Modules are grouped by kind, so the eleven language tracks do
    not crowd one flat row, and only live modules get a link: a planned entry
    has no page to point at. The phone disclosure is CSS + a tiny script in the
    shell; without JS the desktop list is always visible.
    """
    prefix = "../" if current_id else ""
    manifest = {m["id"]: m for m in course["modules"]}
    ordered = [mid for mid in course.get("build_order", []) if mid in manifest]
    ordered += [mid for mid in manifest if mid not in ordered]

    def item(href, label, current):
        attr = ' aria-current="page"' if current else ""
        return f'<li><a href="{href}"{attr}>{esc(label)}</a></li>'

    groups = []
    for label, kinds in NAV_GROUPS:
        items = []
        if "concept" in kinds:
            # The course group opens with the overview, so every page can get
            # home in one click without reading the strip's middle slot.
            items.append(item(prefix or "./", "Course overview", current_id is None))
        for mid in ordered:
            m = manifest[mid]
            if m.get("kind") not in kinds or m["status"] != "live":
                continue
            items.append(item(f"{prefix}{mid}/", m["title"], mid == current_id))
        if not items:
            continue
        groups.append(
            '<div class="site-nav-group">'
            f'<span class="site-nav-group-label">{esc(label)}</span>'
            f'<ul class="site-nav-list">{"".join(items)}</ul></div>')

    return (
        '<div class="site-nav-bar" data-site-nav data-open="false">'
        f'<a class="site-nav-brand" href="{prefix or "./"}">Safe Agentic Engineering</a>'
        '<button class="site-nav-toggle" type="button" aria-expanded="false" '
        'aria-controls="site-nav-menu" data-site-nav-toggle>Modules'
        '<span class="site-nav-caret" aria-hidden="true">&#9662;</span></button>'
        '<nav class="site-nav site-nav-panel" id="site-nav-menu" aria-label="Course modules">'
        + "".join(groups) + "</nav></div>")


def course_strip_html(course, mod):
    """Prev / home / next from build_order: reading order, not the relates_to
    edge list. A planned neighbor links to its overview card with a badge; it
    never links to a page that does not exist."""
    order = course.get("build_order", [])
    if mod["id"] not in order:
        return ""
    manifest = {m["id"]: m for m in course["modules"]}
    pos = order.index(mod["id"])

    def neighbor(mid, direction):
        m = manifest[mid]
        if m["status"] == "live":
            href, badge = f"../{mid}/", ""
        else:
            href, badge = f"../#module-{mid}", ' <span class="planned-badge">Planned</span>'
        arrow = "&larr; " if direction == "prev" else ""
        tail = " &rarr;" if direction == "next" else ""
        return (f'<a class="course-strip-link {direction}" href="{href}">'
                f'{arrow}{esc(m["title"])}{badge}{tail}</a>')

    prev_html = neighbor(order[pos - 1], "prev") if pos > 0 else '<span class="course-strip-empty"></span>'
    next_html = neighbor(order[pos + 1], "next") if pos + 1 < len(order) else '<span class="course-strip-empty"></span>'
    return ('<nav class="course-strip" aria-label="Course navigation">'
            f'{prev_html}<a class="course-strip-home" href="../">Course overview</a>{next_html}</nav>')


def render_course_overview(course, modules):
    shell = SHELL.read_text(encoding="utf-8")

    shell = shell.replace("<title>TL Capability Map</title>", "<title>Safe Agentic Engineering</title>")
    shell = shell.replace("<h1>TL Capability Map", "<h1>Safe Agentic Engineering")
    shell = shell.replace('href="https://github.com/cristoslc/tl-learning-plan"', f'href="{REPO_URL}"')
    header_old = re.search(r"<p>A capability-based program.*?</p>", shell, re.S).group(0)
    header = ('<p>' + esc(course["overview_text"]) + '</p>')
    shell = shell.replace(header_old, header, 1)
    footer_old = re.search(r"<span>TL Development Program.*?</span>", shell, re.S).group(0)
    shell = shell.replace(footer_old, '<span>Safe Agentic Engineering &mdash; December 2026 &middot; '
                          f'<a href="{REPO_URL}" '
                          'style="color: var(--accent);">Source on GitHub</a></span>', 1)
    shell = shell.replace("'tl-cap-progress'", f"'{PROGRESS_KEY}'")
    key_hits = shell.count(f"'{PROGRESS_KEY}'")
    if key_hits != 2:
        sys.exit(f"FAIL: expected 2 progress-key refs, found {key_hits}")

    # One site nav on every page, from the modules manifest.
    header_tag = '<header class="page-header" id="main-content">'
    if header_tag not in shell:
        sys.exit("FAIL: shell has no page header for the site nav")
    shell = shell.replace(header_tag, header_tag + "\n    " + site_nav_html(course), 1)

    # Course graph: node status is derived from module status, then validated.
    graph = course["graph"]["mermaid"]
    validate_graph_labels(course, graph)
    graph = derive_graph(course, graph)
    validate_graph_status(course, graph)
    validate_build_order(course)
    i = shell.index('<pre class="mermaid">')
    j = shell.index("</pre>", i) + len("</pre>")
    shell = shell[:i] + '<pre class="mermaid">\n' + graph + "</pre>" + shell[j:]

    # Module cards are the page's main content, not the right rail's legend.
    cards = []
    for m in course["modules"]:
        live = m["status"] == "live"
        href = f"{m['id']}/" if live else None
        link = (f'<a href="{href}">{esc(m["title"])}</a>' if live else esc(m["title"]))
        badge = ('<span class="status-badge badge-live">Live</span>' if live
                 else '<span class="status-badge badge-planned">Planned</span>')
        st = ('<span class="score-pills">'
              + "".join(f'<span class="score-chip">{esc(score_label(k))} <b>{v}/5</b></span>'
                        for k, v in m["scores"].items()) + "</span>") if m["scores"] else ""
        note = f'<div class="status-banner">{esc(m.get("status_note", ""))}</div>' if m.get("status_note") else ""
        cards.append(f'<article class="capability{" planned" if not live else ""}" id="module-{m["id"]}" role="listitem">'
                     f'<div class="cap-header"><div class="cap-number c1" aria-hidden="true">'
                     f'{"✓" if live else "…"}</div><div class="cap-header-content">'
                     f'<div class="cap-title-row"><h3 class="cap-title">{link}</h3>{badge}</div>'
                     f'<p class="prose" style="margin:0.15rem 0 0.2rem">{esc(m["summary"])}</p>'
                     f'{st}{note}</div></div></article>')
    caps_anchor = '<div id="capabilities" role="list" aria-label="Capabilities"></div>'
    if caps_anchor not in shell:
        sys.exit("FAIL: capabilities anchor missing from shell")
    module_section = (f'<section id="module-list" class="module-list" role="list" '
                      f'aria-label="Course modules">\n{chr(10).join(cards)}\n    </section>\n\n    {caps_anchor}')
    shell = shell.replace(caps_anchor, module_section, 1)

    # Right rail keeps the diagram and the build order; the legend is a status key.
    legend_old = re.search(r'<div class="map-legend">.*?</div>', shell, re.S).group(0)
    legend_key = ('<div class="map-legend"><strong>Status key:</strong> '
                  '<span class="status-badge badge-live">Live</span> module is available '
                  '&middot; <span class="status-badge badge-planned">Planned</span> module is in the build order</div>')
    shell = shell.replace(legend_old, legend_key, 1)

    # Books section -> build order
    books_old = re.search(r'<div class="books-section">.*?</aside>', shell, re.S)
    if books_old:
        module_by_id = {m["id"]: m for m in course["modules"]}
        order_items = "".join(
            f'<li>{i+1}. <a href="#module-{esc(mid)}">'
            f'{esc(module_by_id[mid]["title"])}</a></li>'
            for i, mid in enumerate(course.get("build_order", [])))
        new_books = (f'<div class="books-section"><h2>Build order</h2>'
                     f'<p class="sidebar-note">{esc(course.get("build_order_note", ""))}</p>'
                     f'<ul class="book-list">{order_items}</ul></div></aside>')
        shell = shell[:books_old.start()] + new_books + shell[books_old.end():]

    # Overview has no resource list and no progress, so the format filters and
    # the reset control would have no targets. Keep the theme toggle, right-aligned.
    shell = re.sub(r'<nav class="filters".*?</nav>\s*', '', shell, count=1, flags=re.S)
    shell = shell.replace('<button class="reset-btn" onclick="resetProgress()" '
                          'aria-label="Reset all progress">Reset progress</button>', '')
    shell = shell.replace("<body>", '<body class="overview">', 1)

    # DATA block: course modules as cards data is not needed (cards are static above),
    # so drop the old DATA and stub with the overview module list for any JS that expects it.
    i = shell.index("const DATA = [")
    j = shell.index("const CHEVRON_SVG")
    caps_json = json.dumps([], ensure_ascii=False, indent=2)
    shell = shell[:i] + "const DATA =\n" + caps_json + ";\n\n" + shell[j:]

    # Extra CSS for our extensions
    shell = shell.replace("</style>", DIM_TABLE_CSS + "\n</style>", 1)

    validate_css(shell)

    shell = shell.replace("__MERMAID_SRC__", "assets/mermaid.min.js")
    if "__MERMAID_SRC__" in shell:
        sys.exit("FAIL: overview still carries an unresolved mermaid source")

    (DOCS / "index.html").write_text(shell, encoding="utf-8")


def render_module_page(course, mod, modules):
    shell = SHELL.read_text(encoding="utf-8")
    # One weaver per page; each capability box gets its own pass, because the
    # operator scopes "first appearance" to the box, not the page.
    weaver = GlossaryWeaver(mod)
    shell = shell.replace("<title>TL Capability Map</title>", f"<title>{esc(mod['title'])} — Safe Agentic Engineering</title>")
    shell = shell.replace("<h1>TL Capability Map", f"<h1>{esc(mod['title'])}")
    shell = shell.replace('href="https://github.com/cristoslc/tl-learning-plan"', f'href="{REPO_URL}"')
    header_old = re.search(r"<p>A capability-based program.*?</p>", shell, re.S).group(0)
    header = ('<p>' + esc(mod.get("overview") or mod["summary"]) + '</p>\n    '
              + related_modules_html(course, mod))
    shell = shell.replace(header_old, header, 1)
    footer_old = re.search(r"<span>TL Development Program.*?</span>", shell, re.S).group(0)
    shell = shell.replace(footer_old, f'<span>{esc(mod["title"])} &mdash; Safe Agentic Engineering &middot; '
                          '<a href="../" style="color: var(--accent);">← Course overview</a></span>', 1)
    shell = shell.replace("'tl-cap-progress'", f"'{PROGRESS_KEY}-{mod['id']}'")
    if shell.count(f"'{PROGRESS_KEY}-{mod['id']}'") != 2:
        sys.exit(f"FAIL: progress key hits wrong in {mod['id']}")

    # One site nav on every page, from the modules manifest; the current page
    # carries aria-current so the header doubles as a you-are-here marker.
    header_tag = '<header class="page-header" id="main-content">'
    if header_tag not in shell:
        sys.exit(f"FAIL: {mod['id']}: shell has no page header for the site nav")
    shell = shell.replace(header_tag, header_tag + "\n    " + site_nav_html(course, mod["id"]), 1)

    # A rubric page gives its space to the grid: no rail, no diagram. The rail
    # duplicated the five dimensions the columns already carry.
    rubric_page = mod.get("kind") == "rubric"

    if not rubric_page:
        # Mermaid graph, derived from declared steps
        i = shell.index('<pre class="mermaid">')
        j = shell.index("</pre>", i) + len("</pre>")
        shell = shell[:i] + '<pre class="mermaid">\n' + mermaid_graph(mod) + "</pre>" + shell[j:]

        # Right rail: this module's own relationship, not the vendored sister legend.
        legend_old = re.search(r'<div class="map-legend">.*?</div>', shell, re.S).group(0)
        rel_text = mod.get("role_in_course", {}).get("relationship_text", "")
        shell = shell.replace(legend_old, f'<div class="map-legend">{esc(rel_text)}</div>', 1)
        books_old = re.search(r'<div class="books-section">.*?</aside>', shell, re.S)
        if books_old:
            shell = shell[:books_old.start()] + "</aside>" + shell[books_old.end():]
        if mod.get("kind") == "language":
            marker = '<div class="map-legend">'
            if marker not in shell:
                sys.exit(f"FAIL: {mod['id']}: no rail legend marker for the scoreboard")
            shell = shell.replace(marker, rail_scoreboard_html(course, modules, mod)
                                  + "\n    " + marker, 1)
    else:
        aside_old = re.search(r'<aside class="map-pane".*?</aside>', shell, re.S)
        if not aside_old:
            sys.exit(f"FAIL: {mod['id']}: no map pane to remove on a rubric page")
        shell = shell[:aside_old.start()] + shell[aside_old.end():]
        shell = shell.replace('<div class="layout">', '<div class="layout no-rail">', 1)

    # Filters follow the formats this module carries; no zero-match buttons.
    nav_old = re.search(r'<nav class="filters".*?</nav>', shell, re.S).group(0)
    shell = shell.replace(nav_old, filter_nav(mod), 1)

    # Status banner
    banner = ""
    for c in mod.get("status", {}).get("caveats", []):
        banner += f'<div class="status-banner">{esc(c)}</div>'
    if banner:
        anchor = '<div class="filters-row">'
        shell = shell.replace(anchor, banner + "\n    " + anchor, 1)

    # Bridge: `lead` is the emphasized sentence; text stays plain.
    bridge_html = ""
    if mod.get("bridge"):
        lead = mod["bridge"].get("lead")
        lead_html = f'<strong>{esc(lead)}</strong> ' if lead else ""
        bridge_html = (f'<div class="section-label">{esc(mod["bridge"]["label"])}</div>'
                       f'<div class="bridge-box">{lead_html}{esc(mod["bridge"]["text"])}</div>')

    # Dimensions: the interactive self-assessment is the rubric page's feature,
    # single-homed. A language track states its claim per dimension and links to
    # the rubric; other scale-bearing modules keep the static reference list;
    # anything without a scale keeps the per-language comparison table.
    all_dims = mod.get("dimensions", [])
    scaled_dims = [d for d in all_dims if d.get("scale")]
    interactive = bool(scaled_dims) and mod.get("kind") == "rubric"
    track_claims = bool(scaled_dims) and mod.get("kind") == "language"
    dims_html = dimension_table([d for d in all_dims if not d.get("scale")])
    if interactive:
        dims_html += rubric_html(course, scaled_dims)
    elif track_claims:
        dims_html += track_claim_html(course, mod, rubric_labels(modules))
    else:
        dims_html += "".join(scale_list_html(d) for d in scaled_dims)

    # Capabilities as DATA (the shell's own card renderer handles them)
    caps = []
    for i, cap in enumerate(mod["capabilities"]):
        c = dict(cap)
        # The shell's card template emits onchange="toggleCheck(${cap.id}, ...)" and
        # sorts/keys progress by id — it needs NUMBERS. JSON ids stay strings for
        # portability; the renderer maps them positionally.
        c["id"] = i + 1
        c.pop("dimensions", None)
        # This box's own first occurrences, in the order the card renders:
        # situation, changes, agentic, ready, then the practice subsection.
        box = weaver.box(i + 1)
        c["situation"] = box.weave(esc(cap["situation"]))
        c["changes"] = box.weave(esc(cap["changes"]))
        agentic_html = box.weave(esc(cap["agentic"])) if cap.get("agentic") else ""
        c["ready"] = box.weave(esc(cap["ready"]))
        c["practice"] = box.weave(esc(cap["practice"]))
        # inject agentic text into changes
        if agentic_html:
            c["changes"] += (
                '<div class="section-label" style="margin-top:0.55rem">Agentic interaction</div>'
                f'<p class="prose">{agentic_html}</p>')
        # move any inline dimensions into bridge-like block under situation
        if cap.get("dimensions"):
            tbl = dimension_table(cap["dimensions"])
            c["situation"] += f'<div style="margin-top:0.5rem">{tbl}</div>'
        caps.append(c)
    data = json.dumps(caps, ensure_ascii=False, indent=2)

    i = shell.index("const DATA = [")
    j = shell.index("const CHEVRON_SVG")
    shell = shell[:i] + "const DATA =\n" + data + ";\n\n" + shell[j:]

    # Reading-order strip at the top of the content pane.
    main_tag = '<main class="content-pane" role="main">'
    if main_tag not in shell:
        sys.exit(f"FAIL: {mod['id']}: no main content pane for the course strip")
    shell = shell.replace(main_tag, main_tag + "\n" + course_strip_html(course, mod), 1)

    # Insert bridge + dims before the capabilities container
    if bridge_html or dims_html:
        anchor = '<div id="capabilities" role="list" aria-label="Capabilities"></div>'
        inject = f'<div class="cap-body" style="border-bottom:1px solid var(--border); margin-bottom:0.9rem">{bridge_html}{dims_html}</div>'
        shell = shell.replace(anchor, inject + "\n    " + anchor, 1)

    # Readable glossary: the same declarations as one section, after the last
    # numbered box (the cards render into the container just above it).
    glossary_html = glossary_section_html(mod)
    if glossary_html:
        anchor = '<div id="capabilities" role="list" aria-label="Capabilities"></div>'
        if anchor not in shell:
            sys.exit(f"FAIL: {mod['id']}: no capabilities container for the glossary section")
        shell = shell.replace(anchor, anchor + "\n\n    " + glossary_html, 1)

    # Every emitted node id must resolve on the page it is drawn on: the
    # dimension anchors are static HTML, the capability cards are built from DATA.
    problems = []
    for step in (mod.get("graph") or {}).get("steps", []):
        target = graph_target(mod, step)
        node_id = graph_node_id(step, target)
        if target.startswith("capability-"):
            if f'"id": {target.split("-")[1]}' not in shell:
                problems.append(f"{node_id} -> #{target} (no card in DATA)")
        elif f'id="{target}"' not in shell:
            problems.append(f"{node_id} -> #{target} (no section anchor)")
    if problems:
        sys.exit(f"FAIL: {mod['id']} graph nodes have no target: {problems}")

    # A glossary entry no capability box carries is invalid, not a no-op: the
    # operator's correction says the term gets swapped for one the boxes use.
    missing_terms = weaver.missing()
    if missing_terms:
        sys.exit(f"FAIL: {mod['id']}: glossary term(s) appear in no capability box; "
                 f"swap them for terms the box prose carries: {missing_terms}")

    shell = shell.replace("__MERMAID_SRC__", "../assets/mermaid.min.js")
    if "__MERMAID_SRC__" in shell:
        sys.exit(f"FAIL: {mod['id']} still carries an unresolved mermaid source")
    shell = shell.replace("</style>", DIM_TABLE_CSS + "\n</style>", 1)
    if track_claims:
        shell = shell.replace("</style>", TRACK_CLAIM_CSS + "\n</style>", 1)
    if interactive:
        shell = shell.replace("</style>", RUBRIC_CSS + "\n</style>", 1)
        rubric_js = RUBRIC_JS.replace("__RUBRIC_KEY__", RUBRIC_KEY)
        module_marker = '<!-- mermaid -->'
        if module_marker not in shell:
            sys.exit(f"FAIL: {mod['id']}: no module script marker for the rubric script")
        shell = shell.replace(module_marker, f"<script>{rubric_js}</script>\n{module_marker}", 1)
        key_hits = shell.count(RUBRIC_KEY)
        if key_hits != 2:
            sys.exit(f"FAIL: {mod['id']}: expected 2 rubric-key refs, found {key_hits}")
    if weaver.entries:
        shell = shell.replace("</style>", GLOSSARY_CSS + "\n</style>", 1)
        # The card needs no JS to open (CSS :hover and :focus do that); the
        # script only keeps a card near the right edge inside the viewport.
        module_marker = '<!-- mermaid -->'
        if module_marker not in shell:
            sys.exit(f"FAIL: {mod['id']}: no module script marker for the glossary script")
        shell = shell.replace(module_marker, f"<script>{GLOSSARY_JS}</script>\n{module_marker}", 1)
    if rubric_page:
        # No diagram on this page, so no mermaid asset load and no node handlers.
        mermaid_script = re.search(r'<!-- mermaid -->.*?<!-- /mermaid -->', shell, re.S)
        if not mermaid_script:
            sys.exit(f"FAIL: {mod['id']}: no mermaid script block to drop")
        shell = shell[:mermaid_script.start()] + shell[mermaid_script.end():]
    validate_css(shell, required=(".gl-term", ".gl-tip", ".glossary-term") if weaver.entries else ())

    out_dir = DOCS / mod["id"]
    out_dir.mkdir(parents=True, exist_ok=True)
    (out_dir / "index.html").write_text(shell, encoding="utf-8")


def main():
    use_net = "--no-net" not in sys.argv
    course, modules = load_all()
    DOCS.mkdir(parents=True, exist_ok=True)
    if not MERMAID_VENDOR.exists() or MERMAID_VENDOR.stat().st_size < 1_000_000:
        sys.exit(f"FAIL: vendored mermaid missing or truncated: {MERMAID_VENDOR}")
    MERMAID_ASSET.parent.mkdir(parents=True, exist_ok=True)
    MERMAID_ASSET.write_bytes(MERMAID_VENDOR.read_bytes())
    if use_net:
        check_urls(modules)
    render_course_overview(course, modules)
    for mid in [m["id"] for m in course["modules"] if m["status"] == "live"]:
        render_module_page(course, modules[mid], modules)
    live = sum(1 for m in course["modules"] if m["status"] == "live")
    print(f"OK: overview + {live} module pages -> docs/ ({', '.join(sorted(modules))})")
    print("note: self-references (module links) skipped pre-deploy; re-check after Pages is live")


if __name__ == "__main__":
    main()
