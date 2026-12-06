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
  const ok = labels.length > 0 && missing.length === 0 && unexpected.length === 0;
  return {
    ok,
    selector: "#capability-graph svg g.node, .map-legend strong, .map-legend .cap-title",
    expected: expected.length === 0 ? "no declaration" : expected.join(" | "),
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

export function checkDiagram(facts) {
  const diagram = facts.diagram ?? { rendered: false, nodeCount: 0, error: "not collected" };
  const ok = diagram.rendered === true && diagram.nodeCount > 0;
  return {
    ok,
    selector: "#capability-graph svg g.node",
    expected: "Mermaid svg with at least one node",
    actual: diagram.rendered
      ? `svg rendered; nodeCount=${diagram.nodeCount}`
      : `svg missing; error=${diagram.error ?? "unknown"}`,
    details: { diagram },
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

function truncate(text, max) {
  const value = String(text ?? "");
  return value.length <= max ? value : `${value.slice(0, max - 1)}…`;
}
