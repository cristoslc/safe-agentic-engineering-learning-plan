// Pure assertion functions for the generated static site.
//
// Every function takes a `facts` object collected from the rendered page (see
// collect.mjs) and returns one result:
//
//   { ok, selector, expected, actual, details? }
//
// Keeping the decisions here means scripts/uat/harness.test.mjs can pin each
// one with a good fixture and a bad fixture without launching a browser.

const normalize = (value) => String(value ?? "").replace(/\s+/g, " ").trim();

/** The UA default link colors that mean "the stylesheet never colored this". */
const UA_DEFAULT_COLORS = new Map([
  ["0,0,238", "UA link blue"],
  ["85,26,139", "UA visited purple"],
]);

/** Declared link tokens. Content links must resolve to `accent`. */
export const LINK_TOKENS = ["accent", "text", "textSecondary"];

/** Sections whose anchors are content links and must use `--accent`. */
export const CONTENT_LINK_SECTIONS = new Set(["book-list", "related-modules"]);

/** Mermaid node labels are excluded from the floor; see collect.mjs. */
export const FLOOR_EXCLUDED_SELECTOR = "g.node .nodeLabel";

/** Why the Mermaid labels are out of scope for the contrast floor. */
export const FLOOR_EXCLUDED_REASON =
  "HTML text inside foreignObject over a pastel SVG rect; a nearest-CSS-background walk sees the page surface (#1e1e1e) and reports a false 1.2-2.3:1, while the real label-on-fill contrast is about 12:1";

/** WCAG AA floor for normal text (13px, weight 400). */
export const MIN_LINK_CONTRAST = 4.5;

function parseColor(value) {
  const match = String(value ?? "").match(
    /rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)(?:[,\s/]+([\d.]+))?\s*\)/i,
  );
  if (!match) return null;
  const [r, g, b] = [match[1], match[2], match[3]].map(Number);
  if ([r, g, b].some((n) => Number.isNaN(n))) return null;
  return { r, g, b, a: match[4] === undefined ? 1 : Number(match[4]) };
}

const srgbChannel = (channel) => {
  const value = channel / 255;
  return value <= 0.03928
    ? value / 12.92
    : ((value + 0.055) / 1.055) ** 2.4;
};

function relativeLuminance({ r, g, b }) {
  return (
    0.2126 * srgbChannel(r) +
    0.7152 * srgbChannel(g) +
    0.0722 * srgbChannel(b)
  );
}

/**
 * WCAG contrast ratio between two `rgb(...)` strings. Returns null when either
 * value cannot be parsed, so an unparseable color cannot quietly count as pass.
 */
export function contrastRatio(foreground, background) {
  const fg = parseColor(foreground);
  const bg = parseColor(background);
  if (!fg || !bg) return null;
  const a = relativeLuminance(fg);
  const b = relativeLuminance(bg);
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}

function uaDefaultName(value) {
  const parsed = parseColor(value);
  if (!parsed) return null;
  return UA_DEFAULT_COLORS.get(`${parsed.r},${parsed.g},${parsed.b}`) ?? null;
}


/** The literal-markup tokens the renderer must never leak into the text layer. */
export const LITERAL_PATTERNS = [
  { pattern: "**", re: /\*\*/g },
  { pattern: "](", re: /\]\(/g },
  { pattern: "<strong", re: /<strong\b/gi },
  { pattern: "&lt;", re: /&lt;/g },
  { pattern: "```", re: /```/g },
  { pattern: "<p>", re: /<\/?p>/gi },
];

/**
 * Locate every literal-markup token in rendered text, with a sample around it.
 * A count alone is not actionable; the sample lets a reader find the leak.
 */
export function literalMarkupMatches(text) {
  const source = String(text ?? "");
  const matches = [];
  for (const { pattern, re } of LITERAL_PATTERNS) {
    re.lastIndex = 0;
    let hit;
    while ((hit = re.exec(source)) !== null) {
      const start = Math.max(0, hit.index - 40);
      const end = Math.min(source.length, hit.index + hit[0].length + 40);
      matches.push({
        pattern,
        index: hit.index,
        sample: normalize(source.slice(start, end)),
      });
      if (hit[0].length === 0) re.lastIndex += 1;
    }
  }
  return matches.sort((a, b) => a.index - b.index);
}

export function checkLiteralMarkup(facts) {
  const matches = literalMarkupMatches(facts.innerText);
  const ok = matches.length === 0;
  return {
    ok,
    selector: "document.body.innerText",
    expected: "no **, ](, <strong, &lt;, backtick fence, or raw <p>/</p>",
    actual: ok
      ? "none"
      : matches
          .map((m) => `${m.pattern} at ${m.index}: "${truncate(m.sample, 140)}"`)
          .join(" | "),
    details: { matches },
  };
}

export function checkAnchors(facts) {
  const checked = (facts.anchors ?? []).filter(
    (a) => a.kind === "same" || a.kind === "cross",
  );
  const unresolved = checked.filter((a) => !a.found);
  const ok = unresolved.length === 0;
  return {
    ok,
    selector: 'a[href^="#"], a[href*="#"] (external URLs excluded)',
    expected: "every hash anchor resolves in its target page output",
    actual: ok
      ? `all ${checked.length} hash anchors resolve`
      : unresolved
          .map((a) => `${a.href} (${a.kind}) -> #${a.hash} not found`)
          .join("; "),
    details: {
      checked: checked.length,
      unresolved,
      externalSkipped: (facts.anchors ?? []).filter((a) => a.kind === "external").length,
    },
  };
}

export function checkUnderscoreLabels(facts) {
  const offenders = (facts.labels ?? []).filter((l) => l.text.includes("_"));
  const ok = offenders.length === 0;
  return {
    ok,
    selector: ".score-chip, .cap-title, .section-label, .filters-label, .book-list li, graph node text",
    expected: "no display label contains an underscore",
    actual: ok
      ? `none in ${facts.labels?.length ?? 0} labels`
      : offenders.map((l) => `${l.selector}: "${l.text}"`).join("; "),
    details: { offenders },
  };
}

/** A card shorter than this is a decorative stub, not rendered content. */
export const MIN_MAIN_CARD_HEIGHT = 60;

/**
 * The main column must carry real content. The overview's `#capabilities`
 * mount point is intentionally empty: module cards render in `#module-list`
 * inside `main.content-pane`. Assert the cards that exist, not the mount point.
 */
export function checkMainColumn(facts) {
  const main = facts.main ?? { found: false };
  const problems = [];
  if (!main.found) problems.push("main.content-pane missing");
  if (main.found && !(main.contentHeight > 200)) {
    problems.push(`content height ${main.contentHeight}px is not above 200px`);
  }
  if (main.found && !((main.cardCount ?? 0) >= 1)) {
    problems.push("no .capability card was rendered inside main.content-pane");
  } else if (
    main.found &&
    main.firstCardHeight !== null &&
    main.firstCardHeight !== undefined &&
    !(main.firstCardHeight >= MIN_MAIN_CARD_HEIGHT)
  ) {
    problems.push(
      `first card is ${main.firstCardHeight}px tall, below the ${MIN_MAIN_CARD_HEIGHT}px floor`,
    );
  }
  const ok = problems.length === 0;
  return {
    ok,
    selector: "main.content-pane; main.content-pane .capability",
    expected: `content height > 200px and at least one .capability card at least ${MIN_MAIN_CARD_HEIGHT}px tall inside main.content-pane`,
    actual: [
      `contentHeight=${main.contentHeight ?? "n/a"}px`,
      `cards=${main.cardCount ?? "n/a"}`,
      `firstCardHeight=${main.firstCardHeight ?? "none"}px`,
      `capabilitiesChildren=${main.capabilitiesChildren ?? "n/a"} (informational)`,
      ...problems,
    ].join("; "),
    details: { main, problems },
  };
}

/** The renderer prefixes module graph labels with their step number: "1. ". */
const LEADING_ORDINAL = /^\d+\.\s+/;

/**
 * Every label in the "How they connect" rail equals a declared short label,
 * or the declared title when the schema carries no short label. Mismatches are
 * reported as two lists (unexpected actual labels, missing expected labels),
 * because a count hides which node is wrong.
 *
 * Module-page graph labels are rendered as "1. Evidence & The Trap"; the
 * ordinal is presentation, so it is stripped before the comparison.
 */
export function checkRailLabels(facts, expectedLabels) {
  const expected = [...new Set((expectedLabels ?? []).map(normalize))];
  const labels = (facts.rail?.labels ?? []).map((l) => ({
    source: l.source,
    text: normalize(l.text).replace(LEADING_ORDINAL, ""),
  }));
  const seen = new Set(labels.map((l) => l.text));
  const expectedSet = new Set(expected);
  const missing = expected.filter((label) => !seen.has(label));
  const unexpected = labels.filter((label) => !expectedSet.has(label.text));
  // An empty declaration is a deliberate "this page has no rail" (rubric-kind
  // pages after issue #52), so zero labels is correct there; a page that
  // declares labels must still render them.
  const ok =
    (labels.length > 0 || expected.length === 0) &&
    missing.length === 0 &&
    unexpected.length === 0;
  return {
    ok,
    selector: "#capability-graph svg g.node, .map-legend strong, .map-legend .cap-title",
    expected:
      expected.length === 0
        ? "no rail on this page (expected zero labels)"
        : expected.join(" | "),
    actual: [
      `labels=${labels.length}`,
      `unexpected=[${unexpected.map((l) => `${l.source}: ${l.text}`).join("; ")}]`,
      `missing=[${missing.join("; ")}]`,
    ].join("; "),
    details: { expected, labels, missing, unexpected },
  };
}

/**
 * Issue #21: the site moved from `/safe-agentic-engineering/` to
 * `/safe-agentic-engineering-learning-plan/`. Any href or src still pointing at
 * the retired path is a deploy-time 404. The check is on the rendered DOM, so
 * it covers links the renderer emits as well as ones a template hardcodes.
 */
export function checkRetiredSiteLinks(facts, retiredRoot) {
  const root = String(retiredRoot ?? "").replace(/\/$/, "");
  const offenders = (facts.links ?? []).filter(({ value }) => {
    const link = String(value ?? "");
    return link === root || link.startsWith(`${root}/`);
  });
  const ok = root.length > 0 && offenders.length === 0;
  return {
    ok,
    selector: "[href], [src]",
    expected: `no href or src starts with the retired path ${root}/`,
    actual: !root.length
      ? "no retired path supplied"
      : ok
        ? `none in ${facts.links?.length ?? 0} links`
        : offenders
            .map((l) => `${l.tag}[${l.attribute}]="${truncate(l.value, 160)}"`)
            .join("; "),
    details: {
      retiredRoot: root,
      checked: facts.links?.length ?? 0,
      offenders,
    },
  };
}

/**
 * Issue #28 / #31: the color check covers two element sets plus the skip link.
 *
 *   Anchors: every anchor must use a resolved link token (`--accent`, `--text`,
 *   `--text-secondary`); anchors inside .book-list or .related-modules must use
 *   the resolved `--accent`. The focus-only skip link is a control, so only the
 *   floor applies to it.
 *
 *   Pressed controls: `button[aria-pressed="true"]` (theme toggle and format
 *   filters) are floored, not token-matched.
 *
 * Every measured element must clear 4.5:1 against its nearest opaque
 * background in both themes. Resource titles may stay `--text` and the GitHub
 * link `--text-secondary`; both pass.
 *
 * Mermaid node labels (`g.node .nodeLabel`) are excluded by that exact
 * selector: they sit in a foreignObject over a pastel SVG rect, so the nearest
 * CSS background walk sees the page surface and reports a false low ratio.
 * The exclusion is named in `selector` and `details.excludedSelector` so it is
 * visible, not silent.
 */
export function checkLinkColor(facts) {
  const all = [...(facts.anchorColors ?? []), ...(facts.pressedControls ?? [])];
  const excluded = all.filter((entry) => entry.excluded === true);
  const measurements = all.filter((entry) => entry.excluded !== true);
  const themeTokens = new Map(
    (facts.themeTokens ?? []).map((entry) => [entry.theme, entry]),
  );
  const themes = [...new Set(measurements.map((entry) => entry.theme))];
  const colorKey = (value) => {
    const parsed = parseColor(value);
    return parsed ? `${parsed.r},${parsed.g},${parsed.b}` : null;
  };

  const annotated = measurements.map((entry) => {
    const tokens = themeTokens.get(entry.theme) ?? null;
    const key = colorKey(entry.color);
    const accent = tokens?.accent ?? null;
    const accentKey = accent ? colorKey(accent) : null;
    const token =
      tokens && key
        ? (LINK_TOKENS.find((name) => colorKey(tokens[name]) === key) ?? null)
        : null;
    const ua = uaDefaultName(entry.color);
    const ratio = contrastRatio(entry.color, entry.background);
    const problems = [];
    if (!accentKey) problems.push("no-accent-context");
    if (ua) problems.push("ua-default-color");
    if (entry.kind === "anchor") {
      if (!token) problems.push("anchor-not-a-link-token");
      if (CONTENT_LINK_SECTIONS.has(entry.section) && token !== "accent") {
        problems.push("content-link-not-accent");
      }
    }
    if (ratio === null) {
      problems.push("contrast-unknown");
    } else if (ratio < MIN_LINK_CONTRAST) {
      problems.push(`contrast-${ratio.toFixed(2)}-below-${MIN_LINK_CONTRAST}`);
    }
    return {
      ...entry,
      accent,
      token,
      ua,
      ratio: ratio === null ? null : Number(ratio.toFixed(2)),
      problems,
    };
  });

  const byAnchor = new Map();
  for (const entry of annotated) {
    if (entry.problems.length === 0) continue;
    const key = `${entry.kind}|${entry.section}|${entry.control ?? ""}|${
      entry.href
    }|${entry.text}`;
    const offender = byAnchor.get(key) ?? {
      kind: entry.kind,
      section: entry.section,
      control: entry.control ?? null,
      tag: entry.tag,
      href: entry.href,
      text: entry.text,
      themes: [],
    };
    offender.themes.push({
      theme: entry.theme,
      color: entry.color,
      background: entry.background,
      ratio: entry.ratio,
      accent: entry.accent,
      token: entry.token,
      ua: entry.ua,
      fontSize: entry.fontSize,
      fontWeight: entry.fontWeight,
      visible: entry.visible,
      problems: entry.problems,
    });
    byAnchor.set(key, offender);
  }

  const offenders = [...byAnchor.values()];
  const hasProblem = (offender, name) =>
    offender.themes.some((entry) => entry.problems.includes(name));
  const uaDefaultOffenders = offenders.filter((offender) =>
    hasProblem(offender, "ua-default-color"),
  );
  const notAccentOffenders = offenders.filter((offender) =>
    hasProblem(offender, "content-link-not-accent"),
  );
  const notTokenOffenders = offenders.filter((offender) =>
    hasProblem(offender, "anchor-not-a-link-token"),
  );
  // Contrast failures not already explained by a color-rule problem. On the
  // pre-#32 build these are the five pressed controls at 2.62:1 (#31).
  const contrastOnlyOffenders = offenders.filter(
    (offender) =>
      !offender.themes.some((entry) =>
        entry.problems.some((problem) =>
          [
            "ua-default-color",
            "anchor-not-a-link-token",
            "content-link-not-accent",
          ].includes(problem),
        ),
      ) &&
      offender.themes.some((entry) =>
        entry.problems.some((problem) => problem.startsWith("contrast-")),
      ),
  );

  const ok = measurements.length > 0 && offenders.length === 0;
  const describe = (offender) => {
    const label = offender.text ? `"${offender.text}"` : offender.href;
    const role =
      offender.kind === "pressed-control"
        ? `pressed-control:${offender.control}`
        : offender.kind === "anchor"
          ? `anchor:${offender.section}`
          : offender.kind;
    const ua = offender.themes.find((entry) => entry.ua)?.ua;
    const seen = offender.themes
      .map(
        (entry) =>
          `${entry.theme} ${entry.color} on ${entry.background} ${
            entry.ratio ?? "?"
          }:1 ${entry.problems.join(",")}`,
      )
      .join(" / ");
    return `${label} [${role}]${ua ? ` ${ua}` : ""} (${seen})`;
  };

  return {
    ok,
    selector: `a, button[aria-pressed="true"] (floor excludes ${FLOOR_EXCLUDED_SELECTOR})`,
    expected:
      "no UA default colors; anchors use a resolved link token (content links use --accent); anchors, pressed buttons, and the skip link clear 4.5:1 on their opaque backgrounds in both themes; g.node .nodeLabel is excluded from the floor",
    actual:
      measurements.length === 0
        ? "no anchor or pressed-control measurements collected"
        : ok
          ? `none in ${measurements.length} measurements across ${themes.join("+")} (${excluded.length} excluded by ${FLOOR_EXCLUDED_SELECTOR})`
          : `${offenders.length} offenders (${uaDefaultOffenders.length} UA default, ${notAccentOffenders.length} not accent, ${notTokenOffenders.length} not token, ${contrastOnlyOffenders.length} contrast-only): ${offenders.map(describe).join("; ")}`,
    details: {
      checked: measurements.length,
      themes,
      minContrast: MIN_LINK_CONTRAST,
      linkTokens: LINK_TOKENS,
      themeTokens: [...themeTokens.values()],
      excludedSelector:
        facts.floorExcluded?.selector ?? FLOOR_EXCLUDED_SELECTOR,
      excludedReason: FLOOR_EXCLUDED_REASON,
      excludedCount: facts.floorExcluded?.count ?? excluded.length,
      excludedMeasurements: excluded,
      counts: {
        offenders: offenders.length,
        uaDefault: uaDefaultOffenders.length,
        notAccent: notAccentOffenders.length,
        notToken: notTokenOffenders.length,
        contrastOnly: contrastOnlyOffenders.length,
      },
      offenders,
      measurements: annotated,
    },
  };
}

export function checkFilters(facts) {
  const filters = facts.filters ?? [];
  const offenders = filters.filter(
    (f) => f.filter !== "all" && !f.hidden && f.count === 0,
  );
  const ok = offenders.length === 0;
  return {
    ok,
    selector: '.filter-btn[data-filter]:not([data-filter="all"])',
    expected: "every shown format filter matches at least one resource on the page",
    actual: filters
      .map((f) => `${f.filter}: ${f.count}${f.hidden ? " (hidden)" : " (shown)"}`)
      .join("; "),
    details: { offenders, filters },
  };
}

export function checkDiagram(facts, { expectRendered = true } = {}) {
  const diagram = facts.diagram ?? { rendered: false, nodeCount: 0, error: "not collected" };
  if (!expectRendered) {
    // Issue #52: a rubric-kind page drops the map pane, so a rendered diagram
    // there is the defect. Absence is the expected state, not a missing render.
    const ok = diagram.rendered !== true;
    return {
      ok,
      selector: "#capability-graph svg g.node",
      expected: "no capability graph on a rubric-kind page (map pane removed)",
      actual: ok
        ? "no diagram or map pane, as expected"
        : `unexpected diagram rendered; nodeCount=${diagram.nodeCount}`,
      details: { diagram, expectRendered },
    };
  }
  const ok = diagram.rendered === true && diagram.nodeCount > 0;
  return {
    ok,
    selector: "#capability-graph svg g.node",
    expected: "Mermaid svg with at least one node",
    actual: diagram.rendered
      ? `svg rendered; nodeCount=${diagram.nodeCount}`
      : `svg missing; error=${diagram.error ?? "unknown"}`,
    details: { diagram, expectRendered },
  };
}

export function checkModuleInMain(facts, moduleIds) {
  const byId = new Map((facts.modules ?? []).map((m) => [m.id, m]));
  const notInMain = [];
  const alsoInAside = [];
  for (const id of moduleIds ?? []) {
    const m = byId.get(id) ?? { id, inMain: false, inAside: false };
    if (!m.inMain) notInMain.push(id);
    if (m.inAside) alsoInAside.push(id);
  }
  const ok = notInMain.length === 0 && alsoInAside.length === 0;
  return {
    ok,
    selector: "main.content-pane #module-<id> / aside.map-pane #module-<id>",
    expected: "every manifest module card is inside main.content-pane and none in aside.map-pane",
    actual: [
      ...notInMain.map((id) => `${id}: not in main`),
      ...alsoInAside.map((id) => `${id}: also in aside`),
    ].join("; ") || "all module cards in main",
    details: { notInMain, alsoInAside, modules: facts.modules },
  };
}

/**
 * The graph's node styling must agree with the manifest status. The
 * TypeScript node is planned in course.json but was drawn with the live style;
 * that is a real rendered-output defect, not a cosmetic one.
 */
export function checkGraphStatus(facts, expected) {
  const nodes = facts.graphNodes ?? [];
  const mismatches = [];
  for (const { label, status } of expected ?? []) {
    const node = nodes.find((n) => normalize(n.text) === normalize(label));
    if (!node) {
      mismatches.push(`${label}: node not found`);
      continue;
    }
    const drawnPlanned = (node.classList ?? []).includes("planned");
    const shouldBePlanned = status === "planned";
    if (drawnPlanned !== shouldBePlanned) {
      mismatches.push(
        `${label}: drawn ${drawnPlanned ? "planned" : "live"}, manifest ${status}`,
      );
    }
  }
  const ok = mismatches.length === 0;
  return {
    ok,
    selector: "#capability-graph svg g.node[class]",
    expected: (expected ?? [])
      .map((e) => `${e.label}=${e.status}`)
      .join(" | "),
    actual: ok ? "all node styles match the manifest" : mismatches.join("; "),
    details: { mismatches, graphNodes: nodes, expected },
  };
}

/**
 * The deployed page must be the page this commit builds. A stale deploy or a
 * partial upload shows up as a hash mismatch; both hashes land in the evidence
 * so a reader does not have to re-fetch either side to see what happened.
 */
export function checkServesCurrentBuild({
  page,
  localSha256,
  liveSha256,
  url,
}) {
  const ok = Boolean(localSha256) && localSha256 === liveSha256;
  return {
    ok,
    selector: `sha256(${url}) vs sha256(${page})`,
    expected: "live HTML is byte-identical to the local docs/ page",
    actual: ok
      ? `live ${liveSha256} = local ${localSha256}`
      : `live ${liveSha256 ?? "(missing)"} != local ${localSha256 ?? "(missing)"}`,
    details: {
      page,
      url,
      localSha256: localSha256 ?? null,
      liveSha256: liveSha256 ?? null,
    },
  };
}

/** Every live module in the manifest must answer 200 at its deployed path. */
export function checkLiveModuleResponses(responses) {
  const list = responses ?? [];
  const offenders = list.filter((entry) => entry.status !== 200);
  const ok = list.length > 0 && offenders.length === 0;
  return {
    ok,
    selector: "GET /<module-id>/ on the deployed site",
    expected: "every live module path returns HTTP 200",
    actual: list.length
      ? list.map((entry) => `${entry.id}: ${entry.status ?? "error"}`).join("; ")
      : "no live modules declared",
    details: { responses: list, offenders },
  };
}

export function checkPages({ filesystemPages, liveModuleIds, manifestModuleIds }) {
  const expected = new Set([
    "/",
    ...(liveModuleIds ?? []).map((id) => `/${id}/`),
  ]);
  const named = new Set([
    "/",
    ...(manifestModuleIds ?? liveModuleIds ?? []).map((id) => `/${id}/`),
  ]);
  const actual = new Set(filesystemPages ?? []);
  const missing = [...expected].filter((p) => !actual.has(p));
  const orphans = [...actual].filter((p) => !named.has(p));
  const ok = missing.length === 0 && orphans.length === 0;
  return {
    ok,
    selector: "docs/**/index.html",
    expected: `pages: ${[...expected].sort().join(", ")}`,
    actual: [
      `found: ${[...actual].sort().join(", ")}`,
      ...(missing.length ? [`missing page: ${missing.join(", ")}`] : []),
      ...(orphans.length ? [`orphan page: ${orphans.join(", ")}`] : []),
    ].join("; "),
    details: { expected: [...expected], found: [...actual], missing, orphans },
  };
}

// --- Interactive rubric (issue #36) -----------------------------------------

/** The marker that must never stand in for an answer. */
export const RUBRIC_EMPTY_MARKER = "—";

/** The five declared comparison tracks. */
// The five tracks the compare table must carry. The table may grow (Python
// lands before this branch merges), so the assertion is a superset check: all
// five must be present, and any extra track is recorded and accepted.
export const RUBRIC_TRACKS = ["rust", "csharp", "typescript", "filemaker", "truss"];
export const RUBRIC_OPTIONAL_TRACKS = ["python", "kotlin", "react", "svelte", "vue"];

const TRACK_ALIASES = {
  rust: ["rust"],
  csharp: ["csharp", "c"],
  typescript: ["typescript", "ts"],
  filemaker: ["filemaker", "filemakeradk", "filemakerserver"],
  truss: ["truss"],
  python: ["python"],
  kotlin: ["kotlin", "kt"],
  react: ["react", "reactjs"],
  svelte: ["svelte", "sveltekit"],
  vue: ["vue", "vuejs"],
};

/** Map a header or data-track value to one of the five canonical track keys. */
export function rubricTrackKey(label) {
  const key = normalize(label).toLowerCase().replace(/[^a-z0-9]/g, "");
  if (!key) return null;
  for (const [track, aliases] of Object.entries(TRACK_ALIASES)) {
    if (aliases.includes(key)) return track;
  }
  return null;
}

/**
 * An answered cell renders the picked rung as "score — label". Accept `-` and
 * `–` as separators too, because the separator is presentation; the score and
 * the rung label are the contract.
 */
function scoreLabelMatches(text, score, label) {
  const value = normalize(text);
  if (!value) return false;
  const marker = String(score ?? "").trim();
  if (!marker) return false;
  const scorePattern = new RegExp(`(^|\\D)${marker.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(\\D|$)`);
  if (!scorePattern.test(value)) return false;
  const expectedLabel = normalize(label);
  if (!expectedLabel) return true;
  return value.toLowerCase().includes(expectedLabel.toLowerCase());
}

/**
 * Issue #36: the rubric must let the reader pick one rung per scale-bearing
 * dimension, write the picked "score — label" into the your-system cell, raise
 * the running total, and keep the answer across a reload.
 */
export function checkRubricInteractive(facts) {
  const problems = [];
  const dimensions = facts.dimensions ?? [];
  const expectedCount = facts.expectedCount ?? 0;

  if (!facts.present) problems.push("no section.rubric-dimension on the page");
  if (facts.present) {
    if (dimensions.length !== expectedCount) {
      problems.push(
        `${dimensions.length} section.rubric-dimension rendered, ${expectedCount} scale-bearing dimensions declared`,
      );
    }
    for (const dimension of dimensions) {
      const rungs = [...(dimension.expectedRungs ?? [])].sort();
      const options = [...(dimension.optionValues ?? [])].sort();
      if (
        dimension.optionCount !== rungs.length ||
        options.join(",") !== rungs.join(",")
      ) {
        problems.push(
          `${dimension.id}: ${dimension.optionCount} options [${options.join(",")}], expected one per rung [${rungs.join(",")}]`,
        );
      }
      if ((dimension.groupNames ?? []).length !== 1) {
        problems.push(
          `${dimension.id}: radio group names ${JSON.stringify(dimension.groupNames)}, expected exactly one name per dimension`,
        );
      }
      if (!dimension.cell?.found) {
        problems.push(`${dimension.id}: no td.rubric-yours-cell for this dimension`);
      }
    }
    // The pivoted page puts the Your-system row above the track rows; each
    // column must be represented by exactly one data-dimension cell.
    const grid = facts.grid ?? null;
    if (grid?.found) {
      const cellDims = (grid.yoursCells ?? [])
        .map((cell) => cell.dimension)
        .filter(Boolean);
      const declaredIds = dimensions.map((dimension) => dimension.id);
      const missing = declaredIds.filter((id) => !cellDims.includes(id));
      if (missing.length > 0) {
        problems.push(`your-system row missing cell(s) for ${missing.join(", ")}`);
      }
      if ((grid.yoursCells ?? []).length !== expectedCount) {
        problems.push(
          `your-system row has ${(grid.yoursCells ?? []).length} cells, expected ${expectedCount}`,
        );
      }
      if ((grid.columnLabels ?? []).length && grid.columnLabels.length < expectedCount + 1) {
        problems.push(
          `grid header has ${grid.columnLabels.length} columns, expected an assessment label plus ${expectedCount} dimensions`,
        );
      }
    }
  }

  const probe = facts.probe ?? null;
  if (facts.present && !probe) {
    problems.push("no rung could be clicked: no radio input inside section.rubric-dimension");
  }
  if (probe) {
    if (!probe.checked) problems.push(`clicking rung ${probe.value} left its radio unchecked`);
    if (!probe.cellAfter?.found) {
      problems.push(`no td.rubric-yours-cell after clicking rung ${probe.value}`);
    } else {
      if (probe.cellAfter.state !== "answered") {
        problems.push(
          `cell data-state=${JSON.stringify(probe.cellAfter.state)} after clicking ${probe.value}, expected "answered"`,
        );
      }
      if (!scoreLabelMatches(probe.cellAfter.text, probe.value, probe.labelText)) {
        problems.push(
          `cell text ${JSON.stringify(probe.cellAfter.text)} does not carry the picked score ${probe.value} and label ${JSON.stringify(probe.labelText)}`,
        );
      }
      if (normalize(probe.cellBefore?.text) === normalize(probe.cellAfter.text)) {
        problems.push("cell text did not change when the rung was clicked");
      }
    }
    const before = probe.totalBefore?.value ?? null;
    const after = probe.totalAfter?.value ?? null;
    if (before === null) problems.push("#rubric-total carries no number before the click");
    if (after === null) problems.push("#rubric-total carries no number after the click");
    if (before !== null && after !== null && after !== before + Number(probe.value)) {
      problems.push(
        `#rubric-total went ${before} -> ${after}, expected ${before + Number(probe.value)} after picking ${probe.value}`,
      );
    }
    const persisted = facts.persisted ?? null;
    if (!persisted || !persisted.cellFound) {
      problems.push(`answered cell for ${probe.dimensionId} not found after reload`);
    } else {
      if (persisted.cellState !== "answered") {
        problems.push(
          `after reload data-state=${JSON.stringify(persisted.cellState)}, expected "answered"`,
        );
      }
      if (normalize(persisted.cellText) !== normalize(probe.cellAfter?.text)) {
        problems.push(
          `after reload cell text ${JSON.stringify(persisted.cellText)} differs from ${JSON.stringify(probe.cellAfter?.text)}`,
        );
      }
      if (persisted.totalValue !== after) {
        problems.push(
          `after reload #rubric-total is ${persisted.totalValue}, expected ${after}`,
        );
      }
    }
  }

  const ok = problems.length === 0;
  return {
    ok,
    selector: "section.rubric-dimension input[type=radio], td.rubric-yours-cell, #rubric-total",
    expected:
      "every scale-bearing dimension offers one radio per rung; clicking a rung marks its cell answered with the picked score and label, raises #rubric-total, and survives a reload",
    actual: ok
      ? `${dimensions.length} dimensions, ${dimensions.reduce((sum, d) => sum + d.optionCount, 0)} options; ${facts.grid?.found ? `grid ${(facts.grid.yoursCells ?? []).length} your-system cells; ` : ""}picked ${probe?.dimensionId}=${probe?.value} "${probe?.cellAfter?.text}" total ${probe?.totalBefore?.value}->${probe?.totalAfter?.value}, persisted after reload`
      : problems.join("; "),
    details: {
      sectionCount: facts.sectionCount ?? 0,
      expectedCount,
      dimensions,
      grid: facts.grid ?? null,
      probe,
      persisted: facts.persisted ?? null,
      problems,
    },
  };
}

/**
 * Issue #36: the compare toggle is a pressed button. Off by default, it flips
 * `aria-pressed` and reveals the five declared tracks out of
 * #rubric-compare-table, then hides them again.
 */
export function checkRubricCompare(facts) {
  const problems = [];
  const compare = facts.compare ?? {};
  const before = compare.before ?? {};
  const after = compare.after ?? {};
  if (!facts.present) problems.push("no section.rubric-dimension on the page");
  if (!compare.foundButton) problems.push("#rubric-compare button missing");
  if (!compare.foundTable) problems.push("#rubric-compare-table missing");

  if (compare.foundButton && compare.foundTable) {
    if (before.pressed !== "false") {
      problems.push(
        `#rubric-compare aria-pressed=${JSON.stringify(before.pressed)} by default, expected "false"`,
      );
    }
    if (before.hidden !== true) {
      problems.push("#rubric-compare-table is not hidden by default");
    }
    if (after.pressed !== "true") {
      problems.push(
        `#rubric-compare aria-pressed=${JSON.stringify(after.pressed)} after the toggle, expected "true"`,
      );
    }
    if (after.hidden !== false) {
      problems.push("#rubric-compare-table still carries hidden after the toggle");
    }
    if (after.visible !== true) {
      problems.push("#rubric-compare-table is not visible after the toggle");
    }
    const headerKeys = (compare.headerLabels ?? [])
      .map(rubricTrackKey)
      .filter(Boolean);
    const trackKeys = (compare.trackLabels ?? [])
      .map(rubricTrackKey)
      .filter(Boolean);
    const dataKeys = (compare.dataTracks ?? [])
      .map((track) => rubricTrackKey(track) ?? normalize(track).toLowerCase())
      .filter(Boolean);
    const found = new Set([...headerKeys, ...trackKeys, ...dataKeys]);
    const missing = RUBRIC_TRACKS.filter((track) => !found.has(track));
    if (missing.length > 0) {
      problems.push(
        `compare columns missing ${missing.join(", ")}; headers [${(compare.headerLabels ?? []).join(" | ")}], tracks [${(compare.trackLabels ?? []).join(", ")}], data-tracks [${(compare.dataTracks ?? []).join(", ")}]`,
      );
    }
    const extras = [...found].filter((track) => !RUBRIC_TRACKS.includes(track));
    const grid = facts.grid ?? null;
    if (grid?.found && (grid.trackRows ?? []).length > 0) {
      if (grid.trackRows.length < RUBRIC_TRACKS.length) {
        problems.push(
          `${grid.trackRows.length} track rows, expected at least ${RUBRIC_TRACKS.length}`,
        );
      }
      for (const row of grid.trackRows) {
        if (row.scores.length !== (facts.expectedCount ?? 0)) {
          problems.push(
            `${row.track} row has ${row.scores.length} score cells, expected ${facts.expectedCount ?? 0}`,
          );
        }
        const notScores = row.scores.filter((score) => !/^\d+$/.test(score));
        if (notScores.length > 0) {
          problems.push(
            `${row.track} row carries non-numeric score(s) ${JSON.stringify(notScores)}`,
          );
        }
      }
    }
    if (!((compare.rowCount ?? 0) >= (facts.expectedCount ?? 0))) {
      problems.push(
        `compare table has ${compare.rowCount ?? 0} rows, expected at least ${facts.expectedCount ?? 0}`,
      );
    }
    compare.detectedTracks = [...found];
    compare.extraTracks = extras;
  }

  const grid = facts.grid ?? null;
  const gridNote =
    grid?.found && (grid.trackRows ?? []).length > 0
      ? `, ${grid.trackRows.length} track rows × ${Math.max(0, (grid.columnLabels ?? []).length - 1)} dimensions`
      : "";

  const ok = problems.length === 0;
  const detected = compare.detectedTracks ?? [];
  const extras = compare.extraTracks ?? [];
  return {
    ok,
    selector: "#rubric-compare[aria-pressed], #rubric-compare-table",
    expected:
      "compare is off by default (aria-pressed=false, table hidden); toggling sets aria-pressed=true and reveals at least the five track columns (rust, csharp, typescript, filemaker, truss); extra tracks are accepted",
    actual: ok
      ? `hidden by default; toggled to aria-pressed=${after.pressed}, visible=${after.visible}, tracks=${detected.join(",") || "(none detected)"}${extras.length ? ` (extra tracks accepted: ${extras.join(",")})` : ""}${gridNote}; restored to aria-pressed=${compare.restored?.pressed}`
      : problems.join("; "),
    details: {
      compare,
      grid,
      expectedTracks: RUBRIC_TRACKS,
      optionalTracks: RUBRIC_OPTIONAL_TRACKS,
      detectedTracks: detected,
      extraTracks: extras,
      problems,
    },
  };
}

/**
 * Issue #36: unanswered is an explicit state, never the em-dash placeholder.
 * A defect is a your-system cell that is only `—`, or any element whose whole
 * text is `—` (the old all-dash language table). Prose em dashes are ordinary
 * typography, so the page-wide count is recorded as evidence and not failed.
 */
export function checkNoEmptyRubricCells(facts) {
  const problems = [];
  const empty = facts.empty ?? {};
  if (!facts.present) problems.push("no section.rubric-dimension on the page");
  if ((empty.emptyCells ?? []).length > 0) {
    problems.push(
      `${empty.emptyCells.length} rubric cell(s) render the empty marker ${RUBRIC_EMPTY_MARKER}`,
    );
  }
  if ((empty.dashCells ?? []).length > 0) {
    const sample = empty.dashCells
      .slice(0, 5)
      .map((cell) => `${cell.tag}.${cell.className || "(no class)"}`)
      .join(", ");
    problems.push(
      `${empty.dashCells.length} element(s) still render ${RUBRIC_EMPTY_MARKER} as their whole text: ${sample}`,
    );
  }

  const ok = problems.length === 0;
  return {
    ok,
    selector: ".rubric-yours-cell, .rubric-compare-yours, main.content-pane *",
    expected:
      "no em-dash placeholder stands in for an answer: no your-system cell is only the marker and no element renders the marker as its whole text; unanswered rows carry an explicit state",
    actual: ok
      ? `${empty.cellCount ?? 0} your-system cells; 0 empty markers; ${empty.proseDashCount ?? 0} prose em dash(es) ignored`
      : problems.join("; "),
    details: { ...empty, problems },
  };
}

function truncate(text, max) {
  const value = String(text ?? "");
  return value.length <= max ? value : `${value.slice(0, max - 1)}…`;
}

/**
 * Issue #56: the foundations per-language chart must read like the rubric grid,
 * with the five dimensions as columns and one row per language that has data.
 * Python joins as a row once its exemplar notes are authored.
 */
export function checkDimensionChart(facts, expected = {}) {
  const dimensions = (expected.dimensions ?? []).map(normalize);
  const languages = expected.languages ?? [];
  const chart = facts.chart ?? { found: false, tables: [] };
  const problems = [];
  let table = null;
  let headers = [];

  if (dimensions.length === 0) problems.push("no dimension expectation declared");
  if (!chart.found) {
    problems.push("no table rendered inside main.content-pane");
  } else {
    for (const candidate of chart.tables) {
      let candidateHeaders = (candidate.headerLabels ?? []).map(normalize);
      if (candidateHeaders.length && /^(language|assessment)$/i.test(candidateHeaders[0])) {
        candidateHeaders = candidateHeaders.slice(1);
      }
      const matches =
        candidateHeaders.length === dimensions.length &&
        dimensions.every(
          (dimension, index) =>
            dimension.toLowerCase() === candidateHeaders[index].toLowerCase(),
        );
      if (matches) {
        table = candidate;
        headers = candidateHeaders;
        break;
      }
      if (headers.length === 0) headers = candidate.headerLabels ?? [];
    }
    if (!table) {
      problems.push(
        `no chart with the five dimensions as ordered columns [${dimensions.join(", ")}]; headers seen [${headers.join(", ")}]`,
      );
    }
  }

  if (table) {
    const rowByLabel = new Map(
      table.rows.map((row) => [normalize(row.label).toLowerCase(), row]),
    );
    for (const language of languages) {
      const row =
        rowByLabel.get(normalize(language.label).toLowerCase()) ??
        rowByLabel.get(normalize(language.key).toLowerCase());
      if (!row) {
        problems.push(`no ${language.label} row`);
        continue;
      }
      if (row.cells.length !== dimensions.length) {
        problems.push(
          `${language.label} row has ${row.cells.length} cells, expected ${dimensions.length}`,
        );
      }
      const empty = row.cells.filter((cell) => !cell || cell === "—");
      if (empty.length > 0) {
        problems.push(
          `${language.label} row has ${empty.length} empty or placeholder cell(s)`,
        );
      }
    }
  }

  const ok = problems.length === 0;
  return {
    ok,
    selector: "main.content-pane table thead th, main.content-pane table tbody tr",
    expected: `dimensions as columns [${dimensions.join(", ")}], one row per language with data [${languages.map((language) => language.label).join(", ")}]`,
    actual: ok
      ? `chart: ${dimensions.length} dimension columns; rows=${languages.map((language) => language.label).join(",")}`
      : problems.join("; "),
    details: { chart, table, headers, dimensions, languages, problems },
  };
}

function navSegment(href) {
  const clean = String(href ?? "")
    .split("#")[0]
    .split("?")[0]
    .replace(/\/+$/, "");
  return clean.split("/").filter(Boolean).pop() ?? null;
}

/**
 * Issue #58: every kind=language page carries a rail scoreboard. The page's own
 * language is first and highlighted, live languages link to their track pages,
 * and a planned language renders inert with its planned badge.
 */
export function checkRailScoreboard(facts, expected = {}) {
  const scoreboard = facts.scoreboard ?? { found: false, rows: [] };
  const rows = scoreboard.rows ?? [];
  const own = expected.own ?? null;
  const tracks = expected.tracks ?? [];
  const problems = [];

  const rowTrack = (row) => {
    const segment = navSegment(row.href);
    const label = normalize(row.label).toLowerCase();
    return (
      tracks.find((track) => track.id === segment) ??
      tracks.find((track) => {
        const title = normalize(track.title).toLowerCase();
        return title === label || title.replace(/\s+track$/, "") === label;
      }) ??
      null
    );
  };

  if (!scoreboard.found) {
    problems.push(
      `no rail scoreboard: ${rows.length} row(s) carrying five scores in aside.map-pane`,
    );
  }

  if (own) {
    const first = rows[0];
    const firstTrack = first ? rowTrack(first) : null;
    const firstIsOwn =
      first &&
      (firstTrack?.id === own.id || normalize(first.label) === normalize(own.title));
    if (!first) {
      problems.push("scoreboard has no rows");
    } else if (!firstIsOwn) {
      problems.push(
        `first scoreboard row is ${JSON.stringify(first.label)}, expected the page's own language ${own.title}`,
      );
    }
    if (first && !first.current) {
      problems.push(`${own.title} row is not marked as the current language`);
    }
    const ownRow = firstIsOwn ? first : rows.find((row) => rowTrack(row)?.id === own.id);
    if (ownRow && own.scores) {
      if (ownRow.numbers.join(",") !== own.scores.join(",")) {
        problems.push(
          `${own.title} row scores [${ownRow.numbers.join(",")}], expected [${own.scores.join(",")}]`,
        );
      }
    }
  }

  for (const track of tracks) {
    const row = rows.find((candidate) => rowTrack(candidate)?.id === track.id);
    if (!row) {
      problems.push(`no ${track.title} row`);
      continue;
    }
    if (track.status === "live") {
      if (!row.href) {
        problems.push(`${track.title} is live but its row is not a link`);
      } else if (navSegment(row.href) !== track.id) {
        problems.push(
          `${track.title} row links to ${JSON.stringify(row.href)}, expected its track page`,
        );
      }
    } else if (track.status === "planned") {
      if (row.href && navSegment(row.href) === track.id) {
        problems.push(`${track.title} is planned but its row links to its own page`);
      }
      if (!row.planned) {
        problems.push(`${track.title} is planned but its row carries no planned badge`);
      }
    }
    if (track.scores && row.numbers.join(",") !== track.scores.join(",")) {
      problems.push(
        `${track.title} row scores [${row.numbers.join(",")}], expected [${track.scores.join(",")}]`,
      );
    }
  }

  if (own) {
    const afterOwn = rows
      .slice(1)
      .map((row) => rowTrack(row)?.id)
      .filter(Boolean);
    const wanted = tracks
      .filter((track) => track.id !== own.id)
      .map((track) => track.id);
    const comparable = afterOwn.slice(0, wanted.length);
    if (comparable.join(",") !== wanted.join(",")) {
      problems.push(
        `rows after ${own.title} run [${comparable.join(",")}], expected the fixed track order [${wanted.join(",")}]`,
      );
    }
  }

  const ok = problems.length === 0;
  return {
    ok,
    selector: "aside.map-pane rows carrying five scores",
    expected:
      "rail scoreboard with the page's own language first and highlighted, live languages linked to their pages, planned ones inert with a badge, in the fixed track order",
    actual: ok
      ? `scoreboard: ${rows.length} rows; own=${own?.title ?? "n/a"} first; order=${rows.map((row) => rowTrack(row)?.id ?? row.label).join(",")}`
      : problems.join("; "),
    details: { scoreboard, own, tracks, problems },
  };
}

/**
 * Phone-width rail scoreboard: the six-column header band cannot fit 390px.
 * At that width the renderer hides the band and labels every score value with
 * its dimension name (`data-label`); this pins that contract so the crowded
 * header cannot come back.
 */
export function checkRailScoreboardPhone(facts) {
  const layout = facts.phoneLayout ?? {};
  const head = layout.railHead ?? { found: false, visible: false, cells: [] };
  const values = layout.railValues ?? [];
  const problems = [];

  if (!head.found) {
    problems.push("no .rail-scores-head in the rail scoreboard");
  } else if (head.visible) {
    problems.push(
      "the six-column header band is still visible at phone width; its dimension labels crowd the right edge",
    );
  }

  if (values.length === 0) {
    problems.push("no .rail-score-value in the rail scoreboard");
  }
  const unlabeled = values.filter((value) => !String(value.label ?? "").trim());
  if (unlabeled.length > 0) {
    problems.push(
      `${unlabeled.length} score value(s) carry no data-label, so each value has no dimension name once the header band is hidden`,
    );
  }
  const labels = [
    ...new Set(values.map((value) => String(value.label ?? "").trim()).filter(Boolean)),
  ];
  if (values.length > 0 && labels.length !== 5) {
    problems.push(
      `expected five distinct dimension labels on the score values, found ${labels.length}: [${labels.join(", ")}]`,
    );
  }

  const ok = problems.length === 0;
  return {
    ok,
    selector: "aside.map-pane .rail-scores-head, aside.map-pane .rail-score-value",
    expected:
      "at phone width the six-column header band is hidden and every score value carries its dimension name in data-label",
    actual: ok
      ? `header hidden; ${values.length} score values labelled [${labels.join(", ")}]`
      : problems.join("; "),
    details: { head, values, labels, problems },
  };
}

/**
 * Phone-width dimension tables: a transposed scorecard declares min-width
 * 880px, so at 390px it used to require a sideways scroll inside its wrapper.
 * At phone width every transposed table must fit its column and its viewport.
 */
export function checkDimensionTablesPhone(facts) {
  const layout = facts.phoneLayout ?? {};
  const tables = layout.transposedTables ?? [];
  const problems = [];

  tables.forEach((table, index) => {
    const where = `transposed table ${index + 1} (.${table.className || "dim-table"})`;
    if (!table.inMain) problems.push(`${where} is outside main.content-pane`);
    if (table.scrollWidth > table.clientWidth + 1) {
      problems.push(
        `${where} scrolls sideways: scrollWidth ${table.scrollWidth}px > clientWidth ${table.clientWidth}px`,
      );
    }
    if (table.clientWidth > table.viewportWidth + 1) {
      problems.push(
        `${where} is ${table.clientWidth}px wide inside a ${table.viewportWidth}px viewport`,
      );
    }
    if (
      table.wrapperScrollWidth !== null &&
      table.wrapperScrollWidth !== undefined &&
      table.wrapperScrollWidth > table.wrapperClientWidth + 1
    ) {
      problems.push(
        `${where} overflows its wrapper: scrollWidth ${table.wrapperScrollWidth}px > clientWidth ${table.wrapperClientWidth}px`,
      );
    }
    if (table.right > table.viewportWidth + 1) {
      problems.push(
        `${where} runs past the viewport edge: right ${table.right}px > ${table.viewportWidth}px`,
      );
    }
  });

  const ok = problems.length === 0;
  return {
    ok,
    selector: "main.content-pane table.dim-table.dim-transposed",
    expected:
      "at phone width every transposed dimension table fits its column and the viewport, with no horizontal scroll",
    actual:
      tables.length === 0
        ? "no transposed dimension table on this page"
        : ok
          ? `${tables.length} transposed table(s) fit: ${tables
              .map((table) => `${table.clientWidth}/${table.viewportWidth}px`)
              .join(", ")}`
          : problems.join("; "),
    details: { tables, problems },
  };
}

function resolveHref(href, pagePath) {  if (!href) return null;
  try {
    const url = new URL(href, `https://uat.invalid${pagePath}`);
    return { pathname: url.pathname, hash: url.hash };
  } catch {
    return null;
  }
}

/**
 * Issue #53: every module page carries a prev / home / next course strip in
 * build_order reading order. Live neighbors link to their page; planned ones
 * link to their overview card with a Planned badge; the first and last pages
 * degrade to an empty placeholder on the missing side. The overview has none.
 */
export function checkCourseStrip(facts, expected = null) {
  const strip = facts.strip ?? {
    found: false,
    count: 0,
    children: [],
    prev: null,
    home: null,
    next: null,
  };
  const problems = [];

  if (!expected) {
    if (strip.count > 0) {
      problems.push(`expected no course strip, found ${strip.count}`);
    }
    const ok = problems.length === 0;
    return {
      ok,
      selector: "nav.course-strip",
      expected: "no course strip on the overview page",
      actual: ok ? "no course strip" : problems.join("; "),
      details: { strip, problems },
    };
  }

  if (!strip.found) {
    problems.push("no nav.course-strip on the page");
  } else {
    if (strip.count !== 1) problems.push(`expected one course strip, found ${strip.count}`);
    if (!strip.inMain) problems.push("course strip is not inside main.content-pane");
    if (normalize(strip.ariaLabel) !== "Course navigation") {
      problems.push(
        `course strip aria-label is ${JSON.stringify(strip.ariaLabel)}, expected "Course navigation"`,
      );
    }
    if (strip.children.length !== 3) {
      problems.push(
        `course strip has ${strip.children.length} slot(s), expected three (prev, home, next)`,
      );
    }
    if (strip.children[1] !== strip.home) {
      problems.push("course strip's middle slot is not the course overview link");
    }
    const home = strip.home;
    if (!home) {
      problems.push("course strip has no home slot");
    } else {
      if (home.tag !== "a" || !home.href) {
        problems.push("course overview slot is not a link");
      }
      if (normalize(home.label) !== "Course overview") {
        problems.push(
          `home slot reads ${JSON.stringify(home.label)}, expected "Course overview"`,
        );
      }
      const homeUrl = resolveHref(home.href, expected.pagePath);
      if (!homeUrl || homeUrl.pathname !== "/") {
        problems.push(
          `home slot links to ${JSON.stringify(home.href)}, expected the course overview`,
        );
      }
    }

    const checkNeighbor = (slot, name, neighbor) => {
      if (!neighbor) {
        if (!slot) {
          problems.push(`course strip has no ${name} slot`);
        } else if (!slot.empty) {
          problems.push(
            `${name} slot is ${JSON.stringify(slot.label)}, expected an empty placeholder at the end of build_order`,
          );
        } else if (slot.href) {
          problems.push(`${name} placeholder links to ${JSON.stringify(slot.href)}, expected no link`);
        }
        return;
      }
      if (!slot) {
        problems.push(`course strip has no ${name} slot`);
        return;
      }
      if (slot.empty) {
        problems.push(`${name} slot is empty, expected ${JSON.stringify(neighbor.title)}`);
        return;
      }
      if (slot.tag !== "a" || !slot.href) {
        problems.push(`${name} slot is not a link to ${JSON.stringify(neighbor.title)}`);
        return;
      }
      if (normalize(slot.label) !== normalize(neighbor.title)) {
        problems.push(
          `${name} slot reads ${JSON.stringify(slot.label)}, expected ${JSON.stringify(neighbor.title)}`,
        );
      }
      const url = resolveHref(slot.href, expected.pagePath);
      if (!url) {
        problems.push(`${name} slot href ${JSON.stringify(slot.href)} does not resolve`);
        return;
      }
      if (neighbor.status === "live") {
        if (url.pathname !== `/${neighbor.id}/`) {
          problems.push(
            `${name} slot links to ${JSON.stringify(slot.href)}, expected /${neighbor.id}/`,
          );
        }
        if (slot.planned) {
          problems.push(`${name} slot ${JSON.stringify(neighbor.title)} is live but carries a Planned badge`);
        }
      } else if (neighbor.status === "planned") {
        if (url.pathname !== "/" || url.hash !== `#module-${neighbor.id}`) {
          problems.push(
            `${name} slot links to ${JSON.stringify(slot.href)}, expected the overview card #module-${neighbor.id}`,
          );
        }
        if (!slot.planned) {
          problems.push(`${name} slot ${JSON.stringify(neighbor.title)} is planned but carries no Planned badge`);
        }
      } else {
        problems.push(
          `${name} slot ${JSON.stringify(neighbor.title)} has unknown status ${JSON.stringify(neighbor.status)}`,
        );
      }
    };

    checkNeighbor(strip.prev, "prev", expected.prev);
    checkNeighbor(strip.next, "next", expected.next);
  }

  const describe = (neighbor) =>
    neighbor ? `${neighbor.id}${neighbor.status === "planned" ? " (planned)" : ""}` : "none";
  const ok = problems.length === 0;
  return {
    ok,
    selector: "nav.course-strip",
    expected: `course strip in build_order order: prev=${describe(expected.prev)}, home=overview, next=${describe(expected.next)}`,
    actual: ok
      ? `prev=${describe(expected.prev)}; next=${describe(expected.next)}`
      : problems.join("; "),
    details: { strip, expected, problems },
  };
}

// --- Glossary tooltips -------------------------------------------------------
// A module page defines a few terms on the spot. The operator's correction
// scopes "first occurrence" to each numbered capability box: the first mention
// of a term inside a box is wrapped, later mentions inside that box stay plain,
// and a term that appears in several boxes is wrapped once in each. Text
// outside the boxes (summary, overview, bridge, page chrome) is never wrapped.
// The two checks split the static contract (checkGlossary) from the interaction
// (checkGlossaryTooltip, which reads snapshots taken before, during, and after
// real hover and focus).

/**
 * The wrapped terms must equal, box by box, the terms discovery resolved from
 * the module data: every (box, term) pair exactly once, nothing outside a box,
 * every wrap dotted in the link color, focusable, and aria-wired to a tooltip
 * card carrying the declared definition. A second wrap inside one box breaks
 * first-occurrence-only just as badly as a missing one.
 */
export function checkGlossary(facts, expected = { terms: [], boxes: [] }) {
  const glossary = facts.glossary ?? {
    found: false,
    accent: null,
    terms: [],
    boxes: [],
  };
  const terms = glossary.terms ?? [];
  const declared = new Map(
    (expected.terms ?? []).map((entry) => [normalize(entry.term), entry]),
  );
  const expectedBoxes = (expected.boxes ?? []).map((box) => ({
    id: box.id,
    capability: box.capability ?? null,
    terms: (box.terms ?? []).map(normalize),
  }));
  const boxesById = new Map(expectedBoxes.map((box) => [box.id, box]));
  const problems = [];

  if (declared.size === 0) {
    problems.push(
      "the module declares no glossary; every live module page defines at least one term",
    );
  }
  if (!glossary.found) problems.push("no .gl-term element on the page");
  if (expectedBoxes.length === 0) {
    problems.push("the module declares no capability box to scope the glossary to");
  }

  // What the page wrapped, grouped by the capability box each wrap sits in.
  const wrappedByBox = new Map();
  for (const term of terms) {
    const key = term.inBox ? term.boxId : "(outside any capability box)";
    const list = wrappedByBox.get(key) ?? [];
    list.push(term.text);
    wrappedByBox.set(key, list);
  }

  for (const [boxId, texts] of wrappedByBox) {
    if (!boxesById.has(boxId)) {
      problems.push(
        `${texts.length} wrapped term(s) sit in ${boxId}, which is not a declared capability box`,
      );
      continue;
    }
    const expectedTerms = boxesById.get(boxId).terms;
    const counts = new Map();
    for (const text of texts) counts.set(text, (counts.get(text) ?? 0) + 1);
    for (const [text, count] of counts) {
      if (count > 1) {
        problems.push(
          `"${text}" is wrapped ${count} times in ${boxId}; only its first occurrence in that box is wrapped`,
        );
      }
      if (!expectedTerms.includes(text)) {
        problems.push(
          `"${text}" is wrapped in ${boxId} but does not appear in that box's prose`,
        );
      }
    }
    for (const term of expectedTerms) {
      if (!counts.has(term)) {
        problems.push(`"${term}" appears in ${boxId} but is not wrapped there`);
      }
    }
  }
  for (const box of expectedBoxes) {
    if (box.terms.length && !wrappedByBox.has(box.id)) {
      problems.push(`${box.id} wraps no term; expected ${box.terms.join(", ")}`);
    }
  }

  const wrappedAnywhere = new Set(terms.map((term) => term.text));
  const declaredInABox = new Set(expectedBoxes.flatMap((box) => box.terms));
  for (const term of declared.keys()) {
    if (!wrappedAnywhere.has(term)) {
      problems.push(`"${term}" is declared but wrapped in no capability box`);
    }
    if (!declaredInABox.has(term)) {
      problems.push(
        `"${term}" appears in no capability box's prose; swap it for a term the boxes carry`,
      );
    }
  }

  const idCounts = new Map();
  for (const term of terms) {
    if (!term.inBox) {
      problems.push(
        `"${term.text}" is wrapped outside a capability box; only box prose is wrapped`,
      );
    }
    if (term.inCode) problems.push(`"${term.text}" is wrapped inside a code span`);
    if (term.inNavigation) {
      problems.push(`"${term.text}" is wrapped inside generated navigation`);
    }
    if (term.tabindex !== "0") {
      problems.push(
        `"${term.text}" has tabindex=${JSON.stringify(term.tabindex)}, expected "0" so it can be focused`,
      );
    }
    if (!term.dotted) {
      const { borderStyle, borderWidth, decorationLine, decorationStyle } =
        term.underline ?? {};
      problems.push(
        `"${term.text}" has no dotted underline (border-bottom ${borderStyle} ${borderWidth}px, text-decoration ${decorationLine || "none"} ${decorationStyle || ""})`,
      );
    }
    if (term.color !== glossary.accent) {
      problems.push(
        `"${term.text}" color ${term.color} is not the page's link color ${glossary.accent}`,
      );
    }
    if (term.tipId) idCounts.set(term.tipId, (idCounts.get(term.tipId) ?? 0) + 1);
    if (!term.describedBy) {
      problems.push(`"${term.text}" has no aria-describedby naming its tooltip`);
    } else if (!term.tipFound) {
      problems.push(`"${term.text}" has no .gl-tip tooltip card`);
    } else {
      if (term.describedBy !== term.tipId) {
        problems.push(
          `"${term.text}" aria-describedby=${JSON.stringify(term.describedBy)} but its tooltip id is ${JSON.stringify(term.tipId)}`,
        );
      }
      if (term.tipRole !== "tooltip") {
        problems.push(
          `"${term.text}" tooltip role is ${JSON.stringify(term.tipRole)}, expected "tooltip"`,
        );
      }
      const entry = declared.get(term.text) ?? null;
      const definition = normalize(entry?.definition);
      if (definition && !term.tipText.includes(definition)) {
        problems.push(
          `"${term.text}" tooltip text does not carry the declared definition ${JSON.stringify(definition)}`,
        );
      }
    }
  }
  for (const [id, count] of idCounts) {
    if (count > 1) {
      problems.push(
        `the tooltip id ${JSON.stringify(id)} is used ${count} times; ids must be unique per page`,
      );
    }
  }

  const ok = problems.length === 0;
  const boxSummary = expectedBoxes
    .map((box) => `${box.id}:${box.terms.join("+") || "-"}`)
    .join(" ");
  return {
    ok,
    selector: "main.content-pane .capability .gl-term, .gl-term .gl-tip",
    expected: declared.size
      ? `per capability box, the first occurrence of each declared term (${[...declared.keys()].join(", ")}) wrapped once, in the link color ${glossary.accent ?? "accent"} with a dotted underline, tabindex=0, and aria-describedby naming a role=tooltip card that carries the definition; nothing wrapped outside a box; boxes ${boxSummary}`
      : "a module glossary with at least one term",
    actual: ok
      ? `${terms.length} wrap(s) across ${wrappedByBox.size} box(es), one per term per box; all dotted, aria-wired, definitions present`
      : problems.join("; "),
    details: { glossary, expected, wrappedByBox: [...wrappedByBox], problems },
  };
}

/**
 * The readable glossary. The in-box wraps define a term where it first appears;
 * the section is the same declarations in one place, after the last numbered
 * box, so a visitor can see that the module has a glossary at all. One
 * definition-list row per declared term, the term in the same link color and
 * dotted underline as the wraps, the definition verbatim, nothing padded and
 * nothing declared that the module does not carry.
 */
export function checkGlossarySection(facts, expected = { terms: [], boxes: [] }) {
  const glossary = facts.glossary ?? { accent: null, section: null };
  const section = glossary.section ?? {
    found: false,
    heading: null,
    rows: [],
    insideCapability: false,
    afterLastBox: false,
  };
  const declared = new Map(
    (expected.terms ?? []).map((entry) => [normalize(entry.term), entry]),
  );
  const lastBoxId = (expected.boxes ?? []).at(-1)?.id ?? null;
  const rows = section.rows ?? [];
  const problems = [];

  if (declared.size === 0) {
    if (section.found) {
      problems.push(
        "the module declares no glossary but the page renders a glossary section",
      );
    }
  } else if (!section.found) {
    problems.push("no glossary section (#glossary) after the last capability box");
  } else {
    if (section.insideCapability) {
      problems.push("the glossary section sits inside a capability box");
    }
    if (!section.afterLastBox) {
      problems.push(
        `the glossary section does not follow the last capability box ${lastBoxId ?? "(none)"}`,
      );
    }
    if (normalize(section.heading) !== "Glossary") {
      problems.push(
        `the section heading is ${JSON.stringify(section.heading)}, expected "Glossary"`,
      );
    }
    if (rows.length !== declared.size) {
      problems.push(
        `${rows.length} glossary row(s) for ${declared.size} declared term(s)`,
      );
    }
    const counts = new Map();
    for (const row of rows) counts.set(row.term, (counts.get(row.term) ?? 0) + 1);
    for (const [term, entry] of declared) {
      const count = counts.get(term) ?? 0;
      if (count === 0) {
        problems.push(`"${term}" has no glossary row`);
        continue;
      }
      if (count > 1) problems.push(`"${term}" has ${count} glossary rows`);
      const row = rows.find((candidate) => candidate.term === term);
      const definition = normalize(entry.definition);
      if (row && definition && row.definition !== definition) {
        problems.push(
          `the "${term}" row reads ${JSON.stringify(row.definition)}, expected the declared definition ${JSON.stringify(definition)}`,
        );
      }
      if (row && row.color !== glossary.accent) {
        problems.push(
          `the "${term}" row color ${row.color} is not the page's link color ${glossary.accent}`,
        );
      }
      if (row && !row.dotted) {
        problems.push(`the "${term}" row has no dotted underline`);
      }
    }
    for (const row of rows) {
      if (!declared.has(row.term)) {
        problems.push(
          `the glossary section lists "${row.term}", which the module does not declare`,
        );
      }
    }
  }

  const ok = problems.length === 0;
  const terms = [...declared.keys()];
  return {
    ok,
    selector: "section#glossary .glossary-row .glossary-term, .glossary-def",
    expected: terms.length
      ? `a "Glossary" section after ${lastBoxId ?? "the last capability box"} with one row per declared term (${terms.join(", ")}), each term in the link color with a dotted underline and its declared definition as prose`
      : "no glossary section, because the module declares no glossary",
    actual: ok
      ? terms.length
        ? `${rows.length} row(s) after ${lastBoxId}, terms dotted in the link color, definitions verbatim`
        : "no glossary section and no declared terms"
      : problems.join("; "),
    details: { glossary, expected, problems },
  };
}

/**
 * The tooltip is hidden until hovered or focused, appears on both, carries the
 * definition, and stays inside the viewport width. The snapshots come from real
 * Playwright hover and focus, so a card that never computes visible (display:
 * none, zero size, off-screen) still fails.
 */
export function checkGlossaryTooltip(facts, expected = { terms: [] }) {
  const before = facts.before ?? null;
  const hover = facts.hover ?? null;
  const focus = facts.focus ?? null;
  const declared = new Map(
    (expected.terms ?? []).map((entry) => [normalize(entry.term), entry]),
  );
  const problems = [];

  if (facts.probeError) {
    problems.push(`hover/focus probe failed: ${facts.probeError}`);
  }
  if (!before || !before.found) {
    problems.push("no .gl-term element to probe");
  } else {
    if (!before.tipFound) problems.push(".gl-term carries no .gl-tip card");
    else if (before.visible) {
      problems.push("the tooltip is visible before any hover or focus");
    }
  }

  const checkSnapshot = (name, snapshot) => {
    if (!snapshot || !snapshot.found) {
      problems.push(`no ${name} snapshot of the tooltip`);
      return;
    }
    if (!snapshot.visible) {
      problems.push(
        `the tooltip did not appear on ${name} (display ${snapshot.display})`,
      );
    }
    const entry = declared.get(snapshot.term) ?? null;
    const definition = normalize(entry?.definition);
    if (definition && !normalize(snapshot.text).includes(definition)) {
      problems.push(
        `on ${name} the tooltip for "${snapshot.term}" lacks the declared definition`,
      );
    }
    if (snapshot.withinViewportWidth === false) {
      problems.push(`on ${name} the tooltip overflows the viewport horizontally`);
    }
  };

  checkSnapshot("hover", hover);
  checkSnapshot("focus", focus);
  if (focus && focus.found && !focus.focused) {
    problems.push("focusing the term did not move focus to it");
  }

  const ok = problems.length === 0;
  return {
    ok,
    selector: ".gl-term:first-of-type, .gl-term .gl-tip",
    expected:
      "tooltip hidden at rest, visible on hover and on focus, carrying the declared definition and staying inside the viewport width",
    actual: ok
      ? `hidden at rest; visible on hover ("${truncate(hover?.term, 40)}") and focus; definition present`
      : problems.join("; "),
    details: { before, hover, focus, problems },
  };
}

// --- Site header navigation -------------------------------------------------
// The operator's review of the live site: module pages offered only the
// build_order strip, so reaching a sibling meant going home first. Every page
// now carries one site nav in the page header, built from course.json's modules
// manifest — never hardcoded. The expected set is derived by discover.mjs from
// the same manifest, so a track added to the data must reach every page.

export const SITE_NAV_ARIA_LABEL = "Course modules";
export const SITE_SOURCE_URL =
  "https://github.com/cristoslc/safe-agentic-engineering-learning-plan";

/**
 * The header contract on every page, at both viewports: one nav inside
 * header.page-header, grouped, with a link to every live module and exactly one
 * aria-current marker naming the page being read.
 */
export function checkSiteHeader(facts = {}, expected = null, { requireVisible = false } = {}) {
  if (!expected) {
    return {
      ok: false,
      selector: "header.page-header nav.site-nav",
      expected: "a site nav expectation derived from course.json",
      actual: "no expectation supplied",
      details: null,
    };
  }

  const problems = [];
  const links = facts.links ?? [];
  const groups = facts.groups ?? [];

  if (!facts.found) problems.push("no header.page-header nav.site-nav on the page");
  if (facts.count > 1) problems.push(`${facts.count} site navs found; expected one`);
  if (facts.found && !facts.inHeader) {
    problems.push("the site nav is outside header.page-header");
  }
  if (normalize(facts.ariaLabel) !== SITE_NAV_ARIA_LABEL) {
    problems.push(
      `site nav aria-label is ${JSON.stringify(facts.ariaLabel)}, expected ${JSON.stringify(SITE_NAV_ARIA_LABEL)}`,
    );
  }
  if (groups.length < 2) {
    problems.push(
      `site nav has ${groups.length} group(s); the modules are grouped by kind`,
    );
  }
  const emptyGroups = groups.filter((group) => group.links === 0);
  if (emptyGroups.length > 0) {
    problems.push(
      `group(s) with no links: [${emptyGroups.map((group) => group.label).join(", ")}]`,
    );
  }

  const resolved = links.map((entry) => ({
    ...entry,
    pathname: resolveHref(entry.href, expected.pagePath)?.pathname ?? null,
  }));

  const missing = [];
  const mislabelled = [];
  for (const module of expected.modules) {
    const target = `/${module.id}/`;
    const match = resolved.find((entry) => entry.pathname === target);
    if (!match) {
      missing.push(`${module.id} (${target})`);
      continue;
    }
    if (normalize(match.label) !== normalize(module.title)) {
      mislabelled.push(
        `${module.id} reads ${JSON.stringify(match.label)}, expected ${JSON.stringify(module.title)}`,
      );
    }
    if (requireVisible && !match.visible) {
      missing.push(`${module.id} (link is not visible)`);
    }
  }
  if (missing.length > 0) {
    problems.push(`no reachable header link to: [${missing.join(", ")}]`);
  }
  if (mislabelled.length > 0) {
    problems.push(...mislabelled);
  }

  const current = resolved.filter((entry) => entry.current === "page");
  if (current.length !== 1) {
    problems.push(`expected one aria-current="page" link, found ${current.length}`);
  } else if (current[0].pathname !== expected.pagePath) {
    problems.push(
      `aria-current names ${JSON.stringify(current[0].pathname)}, expected ${JSON.stringify(expected.pagePath)}`,
    );
  }

  const ok = problems.length === 0;
  return {
    ok,
    selector: "header.page-header nav.site-nav",
    expected: `one grouped site nav inside the page header with a link to each of ${expected.modules.length} live modules and one aria-current marker on ${expected.pagePath}`,
    actual: ok
      ? `${links.length} nav links across ${groups.length} groups; current = ${expected.pagePath}`
      : problems.join("; "),
    details: { groups, links: resolved, problems },
  };
}

/** Both pages linked to the sister repo, inherited from the TL shell. */
export function checkSourceLink(facts = {}) {
  const source = facts.sourceLink ?? { found: false, href: null, label: null };
  const problems = [];
  if (!source.found) problems.push("no GitHub source link in the page header h1");
  if (normalize(source.href) !== SITE_SOURCE_URL) {
    problems.push(
      `source link points at ${JSON.stringify(source.href)}, expected ${JSON.stringify(SITE_SOURCE_URL)}`,
    );
  }
  if (!/view source/i.test(String(source.label ?? ""))) {
    problems.push(
      `source link label is ${JSON.stringify(source.label)}, expected it to name the source`,
    );
  }
  const ok = problems.length === 0;
  return {
    ok,
    selector: "header.page-header h1 a.github-link",
    expected: `the source link targets ${SITE_SOURCE_URL}`,
    actual: ok ? SITE_SOURCE_URL : problems.join("; "),
    details: { source, problems },
  };
}

/**
 * Phone-width site nav: the panel is a disclosure. Closed on load, opened with
 * one click, and in neither state may the header widen the document. Every live
 * module link must be visible once the panel is open, so the whole manifest is
 * one interaction away.
 */
export function checkSiteHeaderPhone(facts = {}, expected = null) {
  const closed = facts.closed ?? {};
  const opened = facts.opened ?? null;
  const problems = [];

  if (!expected) {
    problems.push("no expectation supplied");
  }
  const closedLinks = closed.links ?? [];
  const toggle = closed.toggle ?? { found: false };

  if (!closed.found) problems.push("no header.page-header nav.site-nav on the page");
  if (!toggle.found) {
    problems.push("no site-nav toggle, so the panel cannot be opened at phone width");
  } else {
    if (!toggle.visible) problems.push("the site-nav toggle is not visible at phone width");
    if (toggle.expanded !== "false") {
      problems.push(
        `the site-nav toggle starts aria-expanded=${JSON.stringify(toggle.expanded)}, expected "false"`,
      );
    }
  }
  if (closed.panel?.visible) {
    problems.push("the site-nav panel is already open on load at phone width");
  }
  if (facts.probeError) {
    problems.push(`could not open the site-nav panel: ${facts.probeError}`);
  }

  const overflow = (state, width = {}) => {
    const viewport = width.viewport ?? null;
    if (viewport === null) {
      return [`${state}: no viewport width collected`];
    }
    const issues = [];
    if (width.documentScroll > viewport + 1) {
      issues.push(
        `${state}: document scrolls sideways (${width.documentScroll}px > ${viewport}px)`,
      );
    }
    if (
      width.headerScroll !== null &&
      width.headerClient !== null &&
      width.headerScroll > width.headerClient + 1
    ) {
      issues.push(
        `${state}: header overflows (scrollWidth ${width.headerScroll}px > clientWidth ${width.headerClient}px)`,
      );
    }
    if (width.navRight !== null && width.navRight > viewport + 1) {
      issues.push(
        `${state}: nav runs past the viewport edge (right ${width.navRight}px > ${viewport}px)`,
      );
    }
    return issues;
  };
  problems.push(...overflow("closed", closed.width ?? {}));

  if (!opened) {
    problems.push("the panel was never opened, so the links were not verified");
  } else {
    const openToggle = opened.toggle ?? {};
    if (openToggle.expanded !== "true") {
      problems.push(
        `after the click the toggle reads aria-expanded=${JSON.stringify(openToggle.expanded)}, expected "true"`,
      );
    }
    if (!opened.panel?.visible) {
      problems.push("the panel is still not visible after clicking the toggle");
    }
    problems.push(...overflow("open", opened.width ?? {}));

    if (expected) {
      const openLinks = opened.links ?? [];
      const resolved = openLinks.map((entry) => ({
        ...entry,
        pathname: resolveHref(entry.href, expected.pagePath)?.pathname ?? null,
      }));
      const hidden = expected.modules
        .filter((module) => {
          const match = resolved.find((entry) => entry.pathname === `/${module.id}/`);
          return !match || !match.visible;
        })
        .map((module) => module.id);
      if (hidden.length > 0) {
        problems.push(
          `link(s) not visible with the panel open: [${hidden.join(", ")}]`,
        );
      }
    }
  }

  const ok = problems.length === 0;
  return {
    ok,
    selector: "header.page-header nav.site-nav [data-site-nav-toggle]",
    expected:
      "at phone width the site nav is a closed disclosure that opens on one click with every live module link visible and no horizontal overflow",
    actual: ok
      ? `panel closed then open; ${closedLinks.length} links; no sideways scroll`
      : problems.join("; "),
    details: { closed, opened, problems },
  };
}
