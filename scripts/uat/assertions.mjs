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
