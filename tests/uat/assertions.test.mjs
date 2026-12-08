// Unit tests for the static-site UAT assertion functions.
//
// Each assertion is a pure function over facts collected from a rendered page,
// so it can be pinned with a good fixture and a bad fixture without launching
// a browser. The browser-facing half (scripts/uat/collect.mjs) only gathers
// facts; every pass/fail decision lives here.
//
// Run: npm run test:uat

import { test } from "node:test";
import assert from "node:assert/strict";

import {
  checkAnchors,
  checkCourseStrip,
  checkDiagram,
  checkDimensionChart,
  checkDimensionTablesPhone,
  checkFilters,
  checkGlossary,
  checkGlossarySection,
  checkGlossaryTooltip,
  checkGraphStatus,
  checkLinkColor,
  checkLiteralMarkup,
  checkLiveModuleResponses,
  checkMainColumn,
  checkModuleInMain,
  checkNoEmptyRubricCells,
  checkPages,
  checkRailLabels,
  checkRailScoreboard,
  checkRailScoreboardPhone,
  checkRetiredSiteLinks,
  checkRubricCompare,
  checkRubricInteractive,
  checkServesCurrentBuild,
  checkSiteHeader,
  checkSiteHeaderPhone,
  checkSourceLink,
  checkUnderscoreLabels,
  literalMarkupMatches,
  rubricTrackKey,
  SITE_NAV_ARIA_LABEL,
  SITE_SOURCE_URL,
} from "../../scripts/uat/assertions.mjs";

test("no-literal-markup passes clean rendered text", () => {
  const result = checkLiteralMarkup({
    innerText: "The agent passed my checks. Read the rubric for the five dimensions.",
  });
  assert.equal(result.ok, true);
  assert.equal(result.actual, "none");
});

test("no-literal-markup catches **bold** and [x](#y) in rendered text", () => {
  const result = checkLiteralMarkup({
    innerText: "**This module inside the course.** See the [rubric](#module-scoring-rubric).",
  });
  assert.equal(result.ok, false);
  assert.match(result.actual, /\*\*/);
  assert.match(result.actual, /\]\(/);
});

test("no-literal-markup catches raw HTML that reached the text layer", () => {
  const result = checkLiteralMarkup({
    innerText: "One fact has to land: <strong>AI code fails</strong> and a raw </p> tail.",
  });
  assert.equal(result.ok, false);
  assert.match(result.actual, /<strong/);
  assert.match(result.actual, /<\/p>/);
});

test("literalMarkupMatches reports a located sample, not just a boolean", () => {
  const matches = literalMarkupMatches("prefix **bold** suffix");
  assert.ok(matches.length >= 1);
  assert.equal(matches[0].pattern, "**");
  assert.match(matches[0].sample, /\*\*bold\*\*/);
});

test("anchors-resolve passes when every hash anchor has a target", () => {
  const result = checkAnchors({
    anchors: [
      { href: "#main-content", kind: "same", found: true },
      { href: "../#module-rust", kind: "cross", found: true },
      { href: "https://example.com/x#frag", kind: "external", found: false },
    ],
  });
  assert.equal(result.ok, true);
  assert.match(result.actual, /all 2 hash anchors resolve/);
});

test("anchors-resolve fails with the unresolved hrefs, not a count", () => {
  const result = checkAnchors({
    anchors: [
      { href: "#module-rubric", kind: "same", found: false },
      { href: "../#module-ghost", kind: "cross", found: false },
    ],
  });
  assert.equal(result.ok, false);
  assert.match(result.actual, /#module-rubric/);
  assert.match(result.actual, /#module-ghost/);
});

test("no-underscore-labels passes clean display labels", () => {
  const result = checkUnderscoreLabels({
    labels: [
      { selector: ".score-chip", text: "Blast radius 3/5" },
      { selector: ".cap-title", text: "Know the Evidence" },
    ],
  });
  assert.equal(result.ok, true);
});

test("no-underscore-labels catches Blast_Radius on a chip", () => {
  const result = checkUnderscoreLabels({
    labels: [{ selector: ".score-chip", text: "Blast_Radius 2/5" }],
  });
  assert.equal(result.ok, false);
  assert.match(result.actual, /Blast_Radius/);
  assert.match(result.actual, /score-chip/);
});

test("main-column-height passes a populated main column with an empty #capabilities mount", () => {
  // The overview keeps #capabilities as a mount point for the future app, but
  // module cards render in #module-list. An empty mount must not fail.
  const result = checkMainColumn({
    main: {
      found: true,
      contentHeight: 4200,
      capabilitiesChildren: 0,
      cardCount: 8,
      firstCardHeight: 140,
      firstCardTop: 473,
      firstCardText: "What 'Safe' Actually Means",
      fold: 900,
    },
  });
  assert.equal(result.ok, true);
  assert.match(result.actual, /capabilitiesChildren=0 \(informational\)/);
});

test("main-column-height fails the empty overview column", () => {
  const result = checkMainColumn({
    main: {
      found: true,
      contentHeight: 48,
      capabilitiesChildren: 0,
      cardCount: 0,
      firstCardHeight: null,
      firstCardTop: null,
      firstCardText: null,
      fold: 900,
    },
  });
  assert.equal(result.ok, false);
  assert.match(result.actual, /contentHeight=48/);
  assert.match(result.actual, /no \.capability card/);
});

test("main-column-height fails a decorative card stub", () => {
  const result = checkMainColumn({
    main: {
      found: true,
      contentHeight: 900,
      capabilitiesChildren: 0,
      cardCount: 1,
      firstCardHeight: 12,
      firstCardTop: 100,
      firstCardText: "",
      fold: 900,
    },
  });
  assert.equal(result.ok, false);
  assert.match(result.actual, /12px tall/);
});

test("rail-labels-match passes when labels equal the declared titles", () => {  const result = checkRailLabels(
    { rail: { labels: [{ source: "graph", text: "Rust Track" }, { source: "legend", text: "C# Track" }] } },
    ["Rust Track", "C# Track"],
  );
  assert.equal(result.ok, true);
});

test("rail-labels-match strips the renderer's leading step ordinal", () => {
  const result = checkRailLabels(
    {
      rail: {
        labels: [
          { source: "graph", text: "1. Evidence & The Trap" },
          { source: "graph", text: "2. Unsafe's Shape" },
        ],
      },
    },
    ["Evidence & The Trap", "Unsafe's Shape"],
  );
  assert.equal(result.ok, true);
  assert.equal(result.details.labels[0].text, "Evidence & The Trap");
});

test("rail-labels-match reports every mismatched label as a list", () => {
  const result = checkRailLabels(
    {
      rail: {
        labels: [
          { source: "graph", text: "Foundations: What 'Safe' Means" },
          { source: "legend", text: "1. Smell-Test Claims" },
        ],
      },
    },
    ["What 'Safe' Actually Means", "The Scoring Rubric"],
  );
  assert.equal(result.ok, false);
  assert.match(result.actual, /Foundations: What 'Safe' Means/);
  assert.match(result.actual, /Smell-Test Claims/);
  assert.match(result.actual, /missing=.*What 'Safe' Actually Means/);
});

test("rail-labels-match accepts zero labels when the page declares no rail", () => {
  const result = checkRailLabels({ rail: { labels: [] } }, []);
  assert.equal(result.ok, true);
  assert.match(result.expected, /no rail/);
});

test("rail-labels-match still fails leftover labels when no rail is declared", () => {
  const result = checkRailLabels(
    { rail: { labels: [{ source: "graph", text: "Stray node" }] } },
    [],
  );
  assert.equal(result.ok, false);
  assert.match(result.actual, /unexpected=\[graph: Stray node\]/);
});

test("no-retired-site-links passes the new Pages path and relative links", () => {
  const result = checkRetiredSiteLinks(
    {
      links: [
        { tag: "a", attribute: "href", value: "scoring-rubric/" },
        {
          tag: "a",
          attribute: "href",
          value:
            "https://cristoslc.github.io/safe-agentic-engineering-learning-plan/scoring-rubric/",
        },
      ],
    },
    "https://cristoslc.github.io/safe-agentic-engineering",
  );
  assert.equal(result.ok, true);
  assert.match(result.actual, /none in 2 links/);
});

test("no-retired-site-links catches the old path in href and src", () => {
  const result = checkRetiredSiteLinks(
    {
      links: [
        {
          tag: "a",
          attribute: "href",
          value: "https://cristoslc.github.io/safe-agentic-engineering/scoring-rubric/",
        },
        {
          tag: "img",
          attribute: "src",
          value: "https://cristoslc.github.io/safe-agentic-engineering/logo.svg",
        },
        { tag: "a", attribute: "href", value: "https://cristoslc.github.io/safe-agentic-engineering" },
      ],
    },
    "https://cristoslc.github.io/safe-agentic-engineering/",
  );
  assert.equal(result.ok, false);
  assert.match(result.actual, /scoring-rubric/);
  assert.match(result.actual, /logo\.svg/);
  assert.equal(result.details.offenders.length, 3);
});

const LIGHT_TOKENS = {
  theme: "light",
  accent: "rgb(0, 4, 158)",
  text: "rgb(0, 0, 0)",
  textSecondary: "rgb(74, 74, 73)",
  onAccent: "rgb(255, 255, 255)",
};
const DARK_TOKENS = {
  theme: "dark",
  accent: "rgb(107, 159, 255)",
  text: "rgb(224, 224, 224)",
  textSecondary: "rgb(160, 160, 160)",
  onAccent: "rgb(22, 22, 22)",
};

const anchorFixture = (overrides) => ({
  tag: "a",
  kind: "anchor",
  section: "other",
  control: null,
  href: "#module-rust",
  text: "Rust Track",
  fontSize: "13px",
  fontWeight: "400",
  visible: true,
  excluded: false,
  ...overrides,
});

const buttonFixture = (overrides) => ({
  tag: "button",
  kind: "pressed-control",
  section: "other",
  control: "theme-toggle",
  href: "",
  text: "Auto",
  fontSize: "13px",
  fontWeight: "400",
  visible: true,
  excluded: false,
  ...overrides,
});

test("link-color passes anchors, pressed buttons, and the skip link in both themes", () => {
  const result = checkLinkColor({
    themeTokens: [LIGHT_TOKENS, DARK_TOKENS],
    floorExcluded: { selector: "g.node .nodeLabel", count: 0 },
    anchorColors: [
      anchorFixture({
        theme: "light",
        section: "book-list",
        color: LIGHT_TOKENS.accent,
        background: "rgb(255, 255, 255)",
      }),
      anchorFixture({
        theme: "dark",
        section: "book-list",
        color: DARK_TOKENS.accent,
        background: "rgb(30, 30, 30)",
      }),
      anchorFixture({
        theme: "light",
        section: "related-modules",
        href: "../scoring-rubric/",
        color: LIGHT_TOKENS.accent,
        background: "rgb(244, 244, 244)",
      }),
      anchorFixture({
        theme: "dark",
        section: "related-modules",
        href: "../scoring-rubric/",
        color: DARK_TOKENS.accent,
        background: "rgb(22, 22, 22)",
      }),
      anchorFixture({
        theme: "light",
        text: "Resource title",
        color: LIGHT_TOKENS.text,
        background: "rgb(255, 255, 255)",
      }),
      anchorFixture({
        theme: "dark",
        text: "Resource title",
        color: DARK_TOKENS.text,
        background: "rgb(30, 30, 30)",
      }),
      anchorFixture({
        theme: "light",
        text: "",
        href: "https://github.com/example",
        color: LIGHT_TOKENS.textSecondary,
        background: "rgb(255, 255, 255)",
      }),
      anchorFixture({
        theme: "dark",
        text: "",
        href: "https://github.com/example",
        color: DARK_TOKENS.textSecondary,
        background: "rgb(30, 30, 30)",
      }),
      anchorFixture({
        theme: "light",
        kind: "skip-link",
        section: "skip-link",
        href: "#main-content",
        text: "Skip to main content",
        color: LIGHT_TOKENS.onAccent,
        background: LIGHT_TOKENS.accent,
      }),
      anchorFixture({
        theme: "dark",
        kind: "skip-link",
        section: "skip-link",
        href: "#main-content",
        text: "Skip to main content",
        color: DARK_TOKENS.onAccent,
        background: DARK_TOKENS.accent,
      }),
    ],
    pressedControls: [
      buttonFixture({
        theme: "light",
        control: "theme-toggle",
        color: LIGHT_TOKENS.onAccent,
        background: LIGHT_TOKENS.accent,
      }),
      buttonFixture({
        theme: "dark",
        control: "theme-toggle",
        color: DARK_TOKENS.onAccent,
        background: DARK_TOKENS.accent,
      }),
    ],
  });
  assert.equal(result.ok, true);
  assert.match(result.actual, /none in 12 measurements/);
  const ratio = (theme, predicate) =>
    result.details.measurements.find(
      (entry) => entry.theme === theme && predicate(entry),
    ).ratio;
  assert.equal(ratio("light", (entry) => entry.section === "book-list"), 13.9);
  assert.equal(ratio("dark", (entry) => entry.section === "book-list"), 6.37);
  assert.equal(ratio("dark", (entry) => entry.kind === "skip-link"), 6.92);
  assert.equal(ratio("dark", (entry) => entry.kind === "pressed-control"), 6.92);
});

test("link-color fails UA blue and counts it as not accent and not token", () => {
  const result = checkLinkColor({
    themeTokens: [LIGHT_TOKENS, DARK_TOKENS],
    anchorColors: [
      anchorFixture({
        theme: "light",
        section: "book-list",
        color: "rgb(0, 0, 238)",
        background: "rgb(255, 255, 255)",
      }),
      anchorFixture({
        theme: "dark",
        section: "book-list",
        color: "rgb(0, 0, 238)",
        background: "rgb(30, 30, 30)",
      }),
    ],
    pressedControls: [],
  });
  assert.equal(result.ok, false);
  assert.equal(result.details.offenders.length, 1);
  assert.equal(result.details.counts.uaDefault, 1);
  assert.equal(result.details.counts.notAccent, 1);
  assert.equal(result.details.counts.notToken, 1);
  assert.equal(result.details.counts.contrastOnly, 0);
  assert.match(result.actual, /UA link blue/);
  assert.match(result.actual, /ua-default-color/);
  assert.match(result.actual, /anchor-not-a-link-token/);
  assert.match(result.actual, /content-link-not-accent/);
  assert.match(result.actual, /contrast-1\.77-below-4\.5/);
});

test("link-color fails UA visited purple", () => {
  const result = checkLinkColor({
    themeTokens: [LIGHT_TOKENS, DARK_TOKENS],
    anchorColors: [
      anchorFixture({
        theme: "dark",
        section: "related-modules",
        href: "../safe-agentic-foundations/",
        text: "What 'Safe' Actually Means",
        color: "rgb(85, 26, 139)",
        background: "rgb(22, 22, 22)",
      }),
    ],
    pressedControls: [],
  });
  assert.equal(result.ok, false);
  assert.equal(result.details.offenders.length, 1);
  assert.equal(result.details.counts.uaDefault, 1);
  assert.equal(result.details.counts.notAccent, 1);
  assert.equal(result.details.counts.notToken, 1);
  assert.match(result.actual, /UA visited purple/);
});

test("link-color fails a content anchor using --text instead of --accent", () => {
  const result = checkLinkColor({
    themeTokens: [LIGHT_TOKENS, DARK_TOKENS],
    anchorColors: [
      anchorFixture({
        theme: "light",
        section: "book-list",
        color: LIGHT_TOKENS.text,
        background: "rgb(255, 255, 255)",
      }),
      anchorFixture({
        theme: "dark",
        section: "book-list",
        color: DARK_TOKENS.text,
        background: "rgb(30, 30, 30)",
      }),
    ],
    pressedControls: [],
  });
  assert.equal(result.ok, false);
  assert.equal(result.details.offenders.length, 1);
  assert.equal(result.details.counts.uaDefault, 0);
  assert.equal(result.details.counts.notAccent, 1);
  assert.equal(result.details.counts.notToken, 0);
  assert.equal(result.details.counts.contrastOnly, 0);
  assert.match(result.actual, /content-link-not-accent/);
  assert.doesNotMatch(result.actual, /anchor-not-a-link-token/);
  assert.doesNotMatch(result.actual, /ua-default-color/);
  assert.doesNotMatch(result.actual, /contrast-[\d.]+-below/);
});

test("link-color fails a pressed control below the 4.5:1 floor", () => {
  const result = checkLinkColor({
    themeTokens: [LIGHT_TOKENS, DARK_TOKENS],
    anchorColors: [],
    pressedControls: [
      buttonFixture({
        theme: "dark",
        control: "filter",
        text: "All",
        color: "rgb(255, 255, 255)",
        background: DARK_TOKENS.accent,
      }),
    ],
  });
  assert.equal(result.ok, false);
  assert.equal(result.details.offenders.length, 1);
  assert.equal(result.details.counts.uaDefault, 0);
  assert.equal(result.details.counts.notAccent, 0);
  assert.equal(result.details.counts.notToken, 0);
  assert.equal(result.details.counts.contrastOnly, 1);
  assert.match(result.actual, /contrast-2\.62-below-4\.5/);
});

test("link-color passes a pressed control on the --on-accent palette", () => {
  const result = checkLinkColor({
    themeTokens: [LIGHT_TOKENS, DARK_TOKENS],
    anchorColors: [],
    pressedControls: [
      buttonFixture({
        theme: "dark",
        control: "theme-toggle",
        color: DARK_TOKENS.onAccent,
        background: DARK_TOKENS.accent,
      }),
    ],
  });
  assert.equal(result.ok, true);
  assert.match(result.actual, /none in 1 measurements/);
  assert.equal(result.details.measurements[0].ratio, 6.92);
  assert.equal(result.details.measurements[0].kind, "pressed-control");
});

test("link-color passes the skip link at 6.92:1 without a link token", () => {
  const result = checkLinkColor({
    themeTokens: [LIGHT_TOKENS, DARK_TOKENS],
    anchorColors: [
      anchorFixture({
        theme: "dark",
        kind: "skip-link",
        section: "skip-link",
        href: "#main-content",
        text: "Skip to main content",
        color: DARK_TOKENS.onAccent,
        background: DARK_TOKENS.accent,
      }),
    ],
    pressedControls: [],
  });
  assert.equal(result.ok, true);
  assert.match(result.actual, /none in 1 measurements/);
  assert.equal(result.details.measurements[0].ratio, 6.92);
  assert.equal(result.details.measurements[0].token, null);
});

test("link-color excludes g.node .nodeLabel from the floor", () => {
  const result = checkLinkColor({
    themeTokens: [LIGHT_TOKENS, DARK_TOKENS],
    floorExcluded: { selector: "g.node .nodeLabel", count: 1 },
    anchorColors: [
      anchorFixture({
        theme: "dark",
        section: "book-list",
        color: DARK_TOKENS.accent,
        background: "rgb(30, 30, 30)",
      }),
    ],
    pressedControls: [
      buttonFixture({
        theme: "dark",
        text: "What 'Safe' Actually Means",
        color: "rgb(255, 255, 255)",
        background: DARK_TOKENS.accent,
        excluded: true,
      }),
    ],
  });
  assert.equal(result.ok, true);
  assert.equal(result.details.excludedSelector, "g.node .nodeLabel");
  assert.equal(result.details.excludedCount, 1);
  assert.equal(result.details.excludedMeasurements.length, 1);
  assert.match(result.selector, /g\.node \.nodeLabel/);
  assert.match(result.details.excludedReason, /foreignObject/);
  assert.match(result.details.excludedReason, /pastel SVG rect/);
  assert.match(result.actual, /1 excluded by g\.node \.nodeLabel/);
});

test("link-color fails loud when the resolved accent is missing", () => {
  const result = checkLinkColor({
    themeTokens: [],
    anchorColors: [],
    pressedControls: [
      buttonFixture({
        theme: "light",
        color: "rgb(0, 0, 0)",
        background: "rgb(255, 255, 255)",
      }),
    ],
  });
  assert.equal(result.ok, false);
  assert.match(result.actual, /no-accent-context/);
});

test("link-color fails loud when no measurements were collected", () => {
  const result = checkLinkColor({ anchorColors: [], pressedControls: [] });
  assert.equal(result.ok, false);
  assert.match(result.actual, /no anchor or pressed-control measurements collected/);
  assert.equal(result.details.checked, 0);
});


test("filters-live passes when every shown filter has a matching resource", () => {
  const result = checkFilters({
    filters: [
      { filter: "all", count: 4 },
      { filter: "article", count: 4 },
    ],
  });
  assert.equal(result.ok, true);
});

test("filters-live fails a shown filter that can only produce an empty result", () => {
  const result = checkFilters({
    filters: [
      { filter: "all", count: 0 },
      { filter: "video", count: 0 },
      { filter: "book", count: 0 },
    ],
  });
  assert.equal(result.ok, false);
  assert.match(result.actual, /video: 0/);
  assert.match(result.actual, /book: 0/);
  assert.ok(result.details.offenders.every((o) => o.filter !== "all"));
});

test("diagram-rendered passes a mounted Mermaid svg", () => {
  const result = checkDiagram({ diagram: { rendered: true, nodeCount: 5, error: null } });
  assert.equal(result.ok, true);
});

test("diagram-rendered fails an empty graph box and keeps the error", () => {
  const result = checkDiagram({
    diagram: { rendered: false, nodeCount: 0, error: "timeout waiting for #capability-graph svg" },
  });
  assert.equal(result.ok, false);
  assert.match(result.actual, /timeout/);
});

test("diagram-rendered passes an absent diagram when none is expected", () => {
  const result = checkDiagram(
    { diagram: { rendered: false, nodeCount: 0, error: null } },
    { expectRendered: false },
  );
  assert.equal(result.ok, true);
  assert.match(result.expected, /no capability graph/);
});

test("diagram-rendered fails a rendered diagram when none is expected", () => {
  const result = checkDiagram(
    { diagram: { rendered: true, nodeCount: 5, error: null } },
    { expectRendered: false },
  );
  assert.equal(result.ok, false);
  assert.match(result.actual, /unexpected diagram rendered; nodeCount=5/);
});

test("module-in-main-column passes when every module card is in main and none in the rail", () => {
  const result = checkModuleInMain(
    { modules: [{ id: "rust", inMain: true, inAside: false }] },
    ["rust"],
  );
  assert.equal(result.ok, true);
});

test("module-in-main-column fails a card that lives only in aside.map-pane", () => {
  const result = checkModuleInMain(
    { modules: [{ id: "rust", inMain: false, inAside: true }] },
    ["rust"],
  );
  assert.equal(result.ok, false);
  assert.match(result.actual, /rust: not in main/);
  assert.match(result.actual, /rust: also in aside/);
});

test("graph-status-matches-manifest passes planned nodes marked planned", () => {
  const result = checkGraphStatus(
    { graphNodes: [{ text: "Rust Track", classList: ["node", "default", "planned"] }] },
    [{ label: "Rust Track", status: "planned" }],
  );
  assert.equal(result.ok, true);
});

test("graph-status-matches-manifest catches the TypeScript node drawn live", () => {
  const result = checkGraphStatus(
    { graphNodes: [{ text: "TypeScript Track", classList: ["node", "default"] }] },
    [{ label: "TypeScript Track", status: "planned" }],
  );
  assert.equal(result.ok, false);
  assert.match(result.actual, /TypeScript Track: drawn live, manifest planned/);
});

test("serves-current-build passes when the live and local hashes match", () => {
  const result = checkServesCurrentBuild({
    page: "/overview/",
    localSha256: "a".repeat(64),
    liveSha256: "a".repeat(64),
    url: "https://example.test/",
  });
  assert.equal(result.ok, true);
  assert.match(result.actual, new RegExp(`live ${"a".repeat(64)}`));
});

test("serves-current-build fails drift and keeps both hashes", () => {
  const result = checkServesCurrentBuild({
    page: "/overview/",
    localSha256: "a".repeat(64),
    liveSha256: "b".repeat(64),
    url: "https://example.test/",
  });
  assert.equal(result.ok, false);
  assert.equal(result.details.localSha256, "a".repeat(64));
  assert.equal(result.details.liveSha256, "b".repeat(64));
  assert.match(result.actual, /live b{64} != local a{64}/);
});

test("live-modules-respond-200 passes when every module answers 200", () => {
  const result = checkLiveModuleResponses([
    { id: "safe-agentic-foundations", status: 200 },
    { id: "scoring-rubric", status: 200 },
  ]);
  assert.equal(result.ok, true);
});

test("live-modules-respond-200 reports every non-200 module", () => {
  const result = checkLiveModuleResponses([
    { id: "safe-agentic-foundations", status: 200 },
    { id: "scoring-rubric", status: 404 },
  ]);
  assert.equal(result.ok, false);
  assert.match(result.actual, /scoring-rubric: 404/);
  assert.equal(result.details.offenders.length, 1);
});

test("every-live-module-has-a-page passes a complete build", () => {
  const result = checkPages({
    filesystemPages: ["/", "/rust/", "/typescript/"],
    liveModuleIds: ["rust", "typescript"],
  });
  assert.equal(result.ok, true);
});

test("every-live-module-has-a-page fails a missing page and an orphan page", () => {
  const result = checkPages({
    filesystemPages: ["/", "/rust/", "/old-track/"],
    liveModuleIds: ["rust", "typescript"],
  });
  assert.equal(result.ok, false);
  assert.match(result.actual, /missing page: \/typescript\//);
  assert.match(result.actual, /orphan page: \/old-track\//);
});

test("every-live-module-has-a-page does not call a planned module's page an orphan", () => {
  const result = checkPages({
    filesystemPages: ["/", "/rust/", "/typescript/"],
    liveModuleIds: ["rust"],
    manifestModuleIds: ["rust", "typescript"],
  });
  assert.equal(result.ok, true);
});

// --- Interactive rubric (issue #36) -----------------------------------------

const rubricDimension = (id, overrides) => ({
  id,
  name: id,
  declaredId: id,
  expectedRungs: ["5", "4", "3", "2", "1", "0"],
  optionCount: 6,
  optionValues: ["5", "4", "3", "2", "1", "0"],
  groupNames: [`rubric-${id}`],
  cell: { found: true, text: "Not answered", state: "unanswered" },
  ...overrides,
});

const RUBRIC_IDS = ["totality", "locality", "testability", "readability", "blast-radius"];

// The pivoted page: dimensions are columns, entities are rows.
const rubricGridFixture = (overrides) => ({
  found: true,
  tableId: "rubric-yours-table",
  columnLabels: [
    "Assessment",
    "Totality",
    "Locality of failure",
    "Testability of intent",
    "Contract readability",
    "Blast radius",
  ],
  yoursCells: RUBRIC_IDS.map((dimension) => ({
    dimension,
    found: true,
    text: "Not scored",
    state: "unanswered",
  })),
  trackRows: ["rust", "csharp", "typescript", "filemaker", "truss", "python"].map(
    (track) => ({ track, label: track, scores: ["1", "2", "3", "4", "5"] }),
  ),
  ...overrides,
});

const pivotFactsFixture = () => {
  const facts = rubricFactsFixture();
  const grid = rubricGridFixture();
  facts.expectedCount = RUBRIC_IDS.length;
  facts.sectionCount = RUBRIC_IDS.length;
  facts.dimensions = RUBRIC_IDS.map((id) => rubricDimension(id));
  facts.grid = grid;
  facts.compare = rubricCompareFixture({
    headerLabels: grid.columnLabels,
    trackLabels: grid.trackRows.map((row) => row.label),
    dataTracks: grid.trackRows.map((row) => row.track),
    rowCount: grid.trackRows.length,
  });
  return facts;
};

const rubricCompareFixture = (overrides) => ({  foundButton: true,
  foundTable: true,
  before: { pressed: "false", hidden: true, visible: false },
  after: { pressed: "true", hidden: false, visible: true },
  restored: { pressed: "false", hidden: true, visible: false },
  headerLabels: ["Dimension", "Your system", "Rust", "C#", "TypeScript", "FileMaker", "Truss"],
  dataTracks: ["rust", "csharp", "typescript", "filemaker", "truss"],
  rowCount: 5,
  ...overrides,
});

const rubricFactsFixture = (overrides) => ({
  present: true,
  sectionCount: 2,
  expectedCount: 2,
  dimensions: [
    rubricDimension("totality", {
      cell: { found: true, text: "3 — Most of class, explicit escapes", state: "answered" },
    }),
    rubricDimension("locality"),
  ],
  probe: {
    dimensionId: "totality",
    value: "3",
    checked: true,
    optionText: "3 Most of class, explicit escapes",
    labelText: "Most of class, explicit escapes",
    cellBefore: { found: true, text: "Not answered", state: "unanswered" },
    cellAfter: { found: true, text: "3 — Most of class, explicit escapes", state: "answered" },
    totalBefore: { found: true, text: "0 / 30", value: 0 },
    totalAfter: { found: true, text: "3 / 30", value: 3 },
  },
  persisted: {
    cellFound: true,
    cellText: "3 — Most of class, explicit escapes",
    cellState: "answered",
    totalText: "3 / 30",
    totalValue: 3,
  },
  compare: rubricCompareFixture(),
  empty: {
    marker: "—",
    cellCount: 5,
    emptyCells: [],
    dashCells: [],
    pageDashCount: 1,
    proseDashCount: 1,
    proseDashSample: "partial enforcement leaves durable debt — a prose dash",
  },
  ...overrides,
});

test("rubric-interactive passes an answered fixture with persistence", () => {
  const result = checkRubricInteractive(rubricFactsFixture());
  assert.equal(result.ok, true);
  assert.match(result.actual, /picked totality=3/);
  assert.match(result.actual, /persisted after reload/);
});

test("rubric-interactive fails an unanswered, missing-cell fixture", () => {
  const facts = rubricFactsFixture();
  facts.dimensions[1] = rubricDimension("locality", {
    cell: { found: false, text: null, state: null },
  });
  const result = checkRubricInteractive(facts);
  assert.equal(result.ok, false);
  assert.match(result.actual, /locality: no td\.rubric-yours-cell/);
});

test("rubric-interactive fails a dimension with a missing rung option", () => {
  const facts = rubricFactsFixture();
  facts.dimensions[0] = rubricDimension("totality", {
    optionCount: 5,
    optionValues: ["5", "4", "3", "2", "0"],
  });
  const result = checkRubricInteractive(facts);
  assert.equal(result.ok, false);
  assert.match(result.actual, /totality: 5 options/);
});

test("rubric-interactive fails when #rubric-total does not move", () => {
  const facts = rubricFactsFixture();
  facts.probe.totalAfter = { found: true, text: "0 / 30", value: 0 };
  const result = checkRubricInteractive(facts);
  assert.equal(result.ok, false);
  assert.match(result.actual, /#rubric-total went 0 -> 0, expected 3/);
});

test("rubric-interactive fails when the answer does not survive a reload", () => {
  const facts = rubricFactsFixture();
  facts.persisted = {
    cellFound: true,
    cellText: "Not answered",
    cellState: "unanswered",
    totalText: "0 / 30",
    totalValue: 0,
  };
  const result = checkRubricInteractive(facts);
  assert.equal(result.ok, false);
  assert.match(result.actual, /after reload data-state="unanswered"/);
});

test("rubric-interactive fails the current static build (no rubric sections)", () => {
  const result = checkRubricInteractive({
    present: false,
    sectionCount: 0,
    expectedCount: 5,
    dimensions: [],
    probe: null,
    persisted: null,
    compare: { foundButton: false, foundTable: false },
    empty: { cellCount: 0, emptyCells: [], dashCells: [], residualDashCount: 0 },
  });
  assert.equal(result.ok, false);
  assert.match(result.actual, /no section\.rubric-dimension/);
});

test("rubric-compare passes a hidden-by-default toggle that reveals five tracks", () => {
  const result = checkRubricCompare(rubricFactsFixture());
  assert.equal(result.ok, true);
  assert.match(result.actual, /hidden by default/);
  assert.match(result.actual, /rust,csharp,typescript,filemaker,truss/);
});

test("rubric-compare passes the pivoted grid: six track rows over five dimensions", () => {
  const result = checkRubricCompare(pivotFactsFixture());
  assert.equal(result.ok, true);
  assert.match(result.actual, /6 track rows × 5 dimensions/);
  assert.deepEqual(result.details.extraTracks, ["python"]);
});

test("rubric-compare fails a track row that is short a score cell", () => {
  const facts = pivotFactsFixture();
  facts.grid = rubricGridFixture({
    trackRows: ["rust", "csharp", "typescript", "filemaker", "truss", "python"].map(
      (track) => ({
        track,
        label: track,
        scores: track === "rust" ? ["1", "2", "3", "4"] : ["1", "2", "3", "4", "5"],
      }),
    ),
  });
  const result = checkRubricCompare(facts);
  assert.equal(result.ok, false);
  assert.match(result.actual, /rust row has 4 score cells, expected 5/);
});

test("rubric-compare fails a track row carrying the em-dash placeholder", () => {
  const facts = pivotFactsFixture();
  facts.grid = rubricGridFixture({
    trackRows: ["rust", "csharp", "typescript", "filemaker", "truss", "python"].map(
      (track) => ({
        track,
        label: track,
        scores:
          track === "typescript" ? ["2", "—", "2", "3", "2"] : ["1", "2", "3", "4", "5"],
      }),
    ),
  });
  const result = checkRubricCompare(facts);
  assert.equal(result.ok, false);
  assert.match(result.actual, /typescript row carries non-numeric score/);
});

test("rubric-interactive passes the pivoted your-system row", () => {
  const result = checkRubricInteractive(pivotFactsFixture());
  assert.equal(result.ok, true);
  assert.match(result.actual, /grid 5 your-system cells/);
});

test("rubric-interactive fails when the your-system row misses a dimension", () => {
  const facts = pivotFactsFixture();
  facts.grid = rubricGridFixture({
    yoursCells: RUBRIC_IDS.filter((id) => id !== "blast-radius").map((dimension) => ({
      dimension,
      found: true,
      text: "Not scored",
      state: "unanswered",
    })),
  });
  const result = checkRubricInteractive(facts);
  assert.equal(result.ok, false);
  assert.match(result.actual, /missing cell\(s\) for blast-radius/);
  assert.match(result.actual, /4 cells, expected 5/);
});

test("rubric-compare accepts a sixth Python column without dropping the five", () => {
  const facts = rubricFactsFixture();
  facts.compare = rubricCompareFixture({
    headerLabels: [
      "Dimension",
      "Your system",
      "Rust",
      "C#",
      "TypeScript",
      "FileMaker",
      "Truss",
      "Python",
    ],
    dataTracks: ["rust", "csharp", "typescript", "filemaker", "truss", "python"],
  });
  const result = checkRubricCompare(facts);
  assert.equal(result.ok, true);
  assert.deepEqual(result.details.extraTracks, ["python"]);
  assert.match(result.actual, /extra tracks accepted: python/);
});

test("rubric-compare accepts an unknown extra track and still requires the five", () => {
  const facts = rubricFactsFixture();
  facts.compare = rubricCompareFixture({
    dataTracks: ["rust", "csharp", "typescript", "filemaker", "truss", "go"],
  });
  const result = checkRubricCompare(facts);
  assert.equal(result.ok, true);
  assert.deepEqual(result.details.extraTracks, ["go"]);
});

test("rubric-compare fails when the table is not hidden by default", () => {
  const facts = rubricFactsFixture();
  facts.compare = rubricCompareFixture({
    before: { pressed: "false", hidden: false, visible: true },
  });
  const result = checkRubricCompare(facts);
  assert.equal(result.ok, false);
  assert.match(result.actual, /not hidden by default/);
});

test("rubric-compare fails when a track column is missing", () => {
  const facts = rubricFactsFixture();
  facts.compare = rubricCompareFixture({
    headerLabels: ["Dimension", "Your system", "Rust", "C#", "TypeScript", "Truss"],
    dataTracks: ["rust", "csharp", "typescript", "truss"],
  });
  const result = checkRubricCompare(facts);
  assert.equal(result.ok, false);
  assert.match(result.actual, /compare columns missing filemaker/);
});

test("no-empty-rubric-cells passes answered cells whose text carries an em dash", () => {
  const result = checkNoEmptyRubricCells(rubricFactsFixture());
  assert.equal(result.ok, true);
  assert.match(result.actual, /0 empty markers/);
});

test("no-empty-rubric-cells fails an unanswered em-dash cell", () => {
  const facts = rubricFactsFixture();
  facts.empty = {
    marker: "—",
    cellCount: 5,
    emptyCells: [{ index: 2, found: true, text: "—", state: "unanswered" }],
    dashCells: [],
    pageDashCount: 1,
    proseDashCount: 1,
    proseDashSample: "partial enforcement leaves durable debt — a prose dash",
  };
  const result = checkNoEmptyRubricCells(facts);
  assert.equal(result.ok, false);
  assert.match(result.actual, /1 rubric cell\(s\) render the empty marker/);
});

test("no-empty-rubric-cells fails a leftover all-dash cell element", () => {
  const facts = rubricFactsFixture();
  facts.empty = {
    marker: "—",
    cellCount: 5,
    emptyCells: [],
    dashCells: [{ tag: "td", className: "", text: "—" }],
    pageDashCount: 2,
    proseDashCount: 1,
    proseDashSample: "a prose dash — here",
  };
  const result = checkNoEmptyRubricCells(facts);
  assert.equal(result.ok, false);
  assert.match(result.actual, /1 element\(s\) still render — as their whole text/);
});

test("no-empty-rubric-cells ignores em dashes in prose", () => {
  const facts = rubricFactsFixture();
  facts.empty = {
    marker: "—",
    cellCount: 5,
    emptyCells: [],
    dashCells: [],
    pageDashCount: 7,
    proseDashCount: 7,
    proseDashSample: "partial enforcement leaves durable debt — a prose dash",
  };
  const result = checkNoEmptyRubricCells(facts);
  assert.equal(result.ok, true);
  assert.match(result.actual, /7 prose em dash\(es\) ignored/);
});

test("rubricTrackKey maps the header spellings to the five canonical tracks", () => {
  assert.equal(rubricTrackKey("C#"), "csharp");
  assert.equal(rubricTrackKey("Csharp"), "csharp");
  assert.equal(rubricTrackKey("FileMaker ADK"), "filemaker");
  assert.equal(rubricTrackKey("filemaker-adk"), "filemaker");
  assert.equal(rubricTrackKey("TypeScript"), "typescript");
  assert.equal(rubricTrackKey("Your system"), null);
});

// --- Foundations chart (issue #56) -----------------------------------------

const chartExpected = {
  dimensions: [
    "Totality",
    "Locality of failure",
    "Testability of intent",
    "Contract readability",
    "Blast radius",
  ],
  languages: [
    { key: "rust", label: "Rust" },
    { key: "csharp", label: "Csharp" },
    { key: "typescript", label: "Typescript" },
    { key: "filemaker", label: "Filemaker" },
    { key: "truss", label: "Truss" },
    { key: "python", label: "Python" },
  ],
};

const chartGridFacts = (overrides) => ({
  chart: {
    found: true,
    tables: [
      {
        headerLabels: [...chartExpected.dimensions],
        rows: chartExpected.languages.map((language) => ({
          label: language.label,
          cells: ["note", "note", "note", "note", "note"],
        })),
      },
    ],
  },
  ...overrides,
});

test("dimension-chart passes five dimension columns with one row per language", () => {
  const result = checkDimensionChart(chartGridFacts(), chartExpected);
  assert.equal(result.ok, true);
  assert.match(result.actual, /5 dimension columns/);
  assert.match(result.actual, /Python/);
});

test("dimension-chart fails the old orientation (dimensions as rows)", () => {
  const facts = {
    chart: {
      found: true,
      tables: [
        {
          headerLabels: ["Dimension", "Question", "Rust", "Csharp", "Typescript", "Filemaker", "Truss"],
          rows: chartExpected.dimensions.map((label) => ({
            label,
            cells: ["question", "note", "note", "note", "note", "note"],
          })),
        },
      ],
    },
  };
  const result = checkDimensionChart(facts, chartExpected);
  assert.equal(result.ok, false);
  assert.match(result.actual, /no chart with the five dimensions as ordered columns/);
});

test("dimension-chart fails a missing Python row", () => {
  const facts = chartGridFacts();
  facts.chart.tables[0].rows = facts.chart.tables[0].rows.filter(
    (row) => row.label !== "Python",
  );
  const result = checkDimensionChart(facts, chartExpected);
  assert.equal(result.ok, false);
  assert.match(result.actual, /no Python row/);
});

test("dimension-chart fails a row with an em-dash placeholder cell", () => {
  const facts = chartGridFacts();
  facts.chart.tables[0].rows[1].cells[2] = "—";
  const result = checkDimensionChart(facts, chartExpected);
  assert.equal(result.ok, false);
  assert.match(result.actual, /Csharp row has 1 empty or placeholder cell/);
});

// --- Rail scoreboard (issue #58) -------------------------------------------

const scoreboardTrack = (id, title, status, scores, extra = {}) => ({
  id,
  title,
  status,
  scores,
  ...extra,
});

const scoreboardExpected = {
  own: { id: "csharp", title: "C# Track", scores: [3, 3, 3, 4, 2] },
  tracks: [
    scoreboardTrack("rust", "Rust Track", "planned", [5, 5, 4, 2, 3]),
    scoreboardTrack("csharp", "C# Track", "live", [3, 3, 3, 4, 2]),
    scoreboardTrack("typescript", "TypeScript Track", "live", [2, 3, 2, 3, 2]),
    scoreboardTrack("filemaker-adk", "FileMaker ADK Track", "live", [1, 1, 1, 1, 1]),
    scoreboardTrack("truss", "Truss Track", "live", [4, 4, 5, 5, 3]),
    scoreboardTrack("python", "Python Track", "live", [1, 2, 3, 2, 2]),
  ],
};

const scoreboardFacts = (rows) => ({ scoreboard: { found: rows.length >= 3, rows } });

const scoreboardRow = (label, href, numbers, extra = {}) => ({
  label,
  href,
  numbers,
  planned: false,
  current: false,
  text: label,
  ...extra,
});

const scoreboardRows = () => [
  scoreboardRow("Csharp", "../csharp/", [3, 3, 3, 4, 2], { current: true }),
  scoreboardRow("Rust", null, [5, 5, 4, 2, 3], { planned: true }),
  scoreboardRow("Typescript", "../typescript/", [2, 3, 2, 3, 2]),
  scoreboardRow("FileMaker", "../filemaker-adk/", [1, 1, 1, 1, 1]),
  scoreboardRow("Truss", "../truss/", [4, 4, 5, 5, 3]),
  scoreboardRow("Python", "../python/", [1, 2, 3, 2, 2]),
];

test("rail-scoreboard passes own language first, fixed order, live links", () => {
  const result = checkRailScoreboard(scoreboardFacts(scoreboardRows()), scoreboardExpected);
  assert.equal(result.ok, true);
  assert.match(result.actual, /own=C# Track first/);
});

test("rail-scoreboard fails when the own language is not first", () => {
  const rows = scoreboardRows();
  rows.unshift(rows.splice(1, 1)[0]);
  const result = checkRailScoreboard(scoreboardFacts(rows), scoreboardExpected);
  assert.equal(result.ok, false);
  assert.match(result.actual, /expected the page's own language/);
});

test("rail-scoreboard fails when the own row is not highlighted", () => {
  const rows = scoreboardRows();
  rows[0].current = false;
  const result = checkRailScoreboard(scoreboardFacts(rows), scoreboardExpected);
  assert.equal(result.ok, false);
  assert.match(result.actual, /not marked as the current language/);
});

test("rail-scoreboard fails a planned row that links to its own page", () => {
  const rows = scoreboardRows();
  rows[1].href = "../rust/";
  const result = checkRailScoreboard(scoreboardFacts(rows), scoreboardExpected);
  assert.equal(result.ok, false);
  assert.match(result.actual, /Rust Track is planned but its row links to its own page/);
});

test("rail-scoreboard fails a live row without a link", () => {
  const rows = scoreboardRows();
  rows[4].href = null;
  const result = checkRailScoreboard(scoreboardFacts(rows), scoreboardExpected);
  assert.equal(result.ok, false);
  assert.match(result.actual, /Truss Track is live but its row is not a link/);
});

test("rail-scoreboard fails scores that drift from the manifest claims", () => {
  const rows = scoreboardRows();
  rows[2].numbers = [2, 2, 2, 2, 2];
  const result = checkRailScoreboard(scoreboardFacts(rows), scoreboardExpected);
  assert.equal(result.ok, false);
  assert.match(result.actual, /TypeScript Track row scores \[2,2,2,2,2\]/);
});

test("rail-scoreboard fails when the scoreboard is absent", () => {
  const result = checkRailScoreboard({ scoreboard: { found: false, rows: [] } }, scoreboardExpected);
  assert.equal(result.ok, false);
  assert.match(result.actual, /no rail scoreboard/);
});

// --- Phone layout (rail header band and transposed tables) ------------------

const PHONE_DIMENSION_LABELS = [
  "Totality",
  "Locality of failure",
  "Testability of intent",
  "Contract readability",
  "Blast radius",
];

const phoneRailFacts = ({ visible = false, labels = PHONE_DIMENSION_LABELS } = {}) => ({
  phoneLayout: {
    railHead: { found: true, visible, cells: [] },
    railValues: labels.map((label, index) => ({
      label,
      text: String((index % 5) + 1),
    })),
  },
});

test("rail-scoreboard-phone passes when the header band is hidden and values carry labels", () => {
  const result = checkRailScoreboardPhone(phoneRailFacts());
  assert.equal(result.ok, true);
  assert.match(result.actual, /5 score values labelled/);
});

test("rail-scoreboard-phone fails a visible six-column header band at phone width", () => {
  const result = checkRailScoreboardPhone(phoneRailFacts({ visible: true }));
  assert.equal(result.ok, false);
  assert.match(result.actual, /header band is still visible at phone width/);
});

test("rail-scoreboard-phone fails values with no dimension label", () => {
  const result = checkRailScoreboardPhone(
    phoneRailFacts({ labels: PHONE_DIMENSION_LABELS.map(() => null) }),
  );
  assert.equal(result.ok, false);
  assert.match(result.actual, /carry no data-label/);
});

const phoneTableFacts = (overrides = {}) => ({
  phoneLayout: {
    transposedTables: [
      {
        className: "dim-table dim-transposed",
        inMain: true,
        scrollWidth: 344,
        clientWidth: 344,
        wrapperScrollWidth: 344,
        wrapperClientWidth: 344,
        right: 370,
        viewportWidth: 390,
        ...overrides,
      },
    ],
  },
});

test("dimension-tables-phone passes a transposed table that fits 390px", () => {
  const result = checkDimensionTablesPhone(phoneTableFacts());
  assert.equal(result.ok, true);
  assert.match(result.actual, /1 transposed table\(s\) fit/);
});

test("dimension-tables-phone fails a transposed table that scrolls sideways", () => {
  const result = checkDimensionTablesPhone(
    phoneTableFacts({ scrollWidth: 880, clientWidth: 880, wrapperScrollWidth: 880 }),
  );
  assert.equal(result.ok, false);
  assert.match(result.actual, /is 880px wide inside a 390px viewport/);
  assert.match(result.actual, /overflows its wrapper/);
});

test("dimension-tables-phone fails a transposed table past the viewport edge", () => {
  const result = checkDimensionTablesPhone(phoneTableFacts({ right: 906 }));
  assert.equal(result.ok, false);
  assert.match(result.actual, /runs past the viewport edge/);
});

test("dimension-tables-phone passes a page with no transposed table", () => {
  const result = checkDimensionTablesPhone({ phoneLayout: { transposedTables: [] } });
  assert.equal(result.ok, true);
  assert.match(result.actual, /no transposed dimension table/);
});

// --- Course strip (issue #53) ----------------------------------------------

const stripSlot = (overrides = {}) => ({
  tag: "a",
  className: "course-strip-link",
  href: null,
  label: "",
  planned: false,
  empty: false,
  ...overrides,
});
const stripEmpty = () =>
  stripSlot({ tag: "span", className: "course-strip-empty", empty: true });
const stripHome = () =>
  stripSlot({ className: "course-strip-home", href: "../", label: "Course overview" });

const stripFacts = ({ prev, next, ...overrides }) => {
  const home = stripHome();
  const children = [prev, home, next];
  return {
    url: "/typescript/",
    strip: {
      found: true,
      count: 1,
      inMain: true,
      ariaLabel: "Course navigation",
      children,
      prev,
      home,
      next,
      ...overrides,
    },
  };
};

const stripExpected = {
  pagePath: "/typescript/",
  prev: { id: "csharp", title: "C# Track", status: "live" },
  next: { id: "agentic-architecture", title: "Agentic Architecture", status: "planned" },
};

const stripLivePrev = () =>
  stripSlot({ className: "course-strip-link prev", href: "../csharp/", label: "C# Track" });
const stripPlannedNext = () =>
  stripSlot({
    className: "course-strip-link next",
    href: "../#module-agentic-architecture",
    label: "Agentic Architecture",
    planned: true,
  });

test("course-strip passes live prev and planned next in build_order", () => {
  const result = checkCourseStrip(
    stripFacts({ prev: stripLivePrev(), next: stripPlannedNext() }),
    stripExpected,
  );
  assert.equal(result.ok, true);
  assert.match(result.actual, /prev=csharp/);
  assert.match(result.actual, /next=agentic-architecture \(planned\)/);
});

test("course-strip passes live neighbors on both sides", () => {
  const prev = stripSlot({
    className: "course-strip-link prev",
    href: "../scoring-rubric/",
    label: "The Scoring Rubric",
  });
  const next = stripSlot({
    className: "course-strip-link next",
    href: "../typescript/",
    label: "TypeScript Track",
  });
  const facts = stripFacts({ prev, next });
  const result = checkCourseStrip(facts, {
    pagePath: "/csharp/",
    prev: { id: "scoring-rubric", title: "The Scoring Rubric", status: "live" },
    next: { id: "typescript", title: "TypeScript Track", status: "live" },
  });
  assert.equal(result.ok, true);
  assert.match(result.actual, /prev=scoring-rubric; next=typescript/);
});

test("course-strip passes an empty placeholder at the start of build_order", () => {
  const next = stripSlot({
    className: "course-strip-link next",
    href: "../scoring-rubric/",
    label: "The Scoring Rubric",
  });
  const facts = stripFacts({ prev: stripEmpty(), next });
  const result = checkCourseStrip(facts, {
    pagePath: "/safe-agentic-foundations/",
    prev: null,
    next: { id: "scoring-rubric", title: "The Scoring Rubric", status: "live" },
  });
  assert.equal(result.ok, true);
});

test("course-strip fails when the first page links to a previous module", () => {
  const facts = stripFacts({ prev: stripLivePrev(), next: stripPlannedNext() });
  const result = checkCourseStrip(facts, {
    pagePath: "/safe-agentic-foundations/",
    prev: null,
    next: { id: "scoring-rubric", title: "The Scoring Rubric", status: "live" },
  });
  assert.equal(result.ok, false);
  assert.match(result.actual, /prev slot is "C# Track", expected an empty placeholder/);
});

test("course-strip fails a neighbor label that drifts from build_order", () => {
  const prev = stripLivePrev();
  prev.label = "Csharp Track";
  const result = checkCourseStrip(
    stripFacts({ prev, next: stripPlannedNext() }),
    stripExpected,
  );
  assert.equal(result.ok, false);
  assert.match(result.actual, /prev slot reads "Csharp Track", expected "C# Track"/);
});

test("course-strip fails a planned neighbor that links to a page", () => {
  const next = stripPlannedNext();
  next.href = "../agentic-architecture/";
  const result = checkCourseStrip(
    stripFacts({ prev: stripLivePrev(), next }),
    stripExpected,
  );
  assert.equal(result.ok, false);
  assert.match(
    result.actual,
    /next slot links to "\.\.\/agentic-architecture\/", expected the overview card #module-agentic-architecture/,
  );
});

test("course-strip fails a planned neighbor without its badge", () => {
  const next = stripPlannedNext();
  next.planned = false;
  const result = checkCourseStrip(
    stripFacts({ prev: stripLivePrev(), next }),
    stripExpected,
  );
  assert.equal(result.ok, false);
  assert.match(result.actual, /is planned but carries no Planned badge/);
});

test("course-strip fails a live neighbor with a planned badge", () => {
  const prev = stripLivePrev();
  prev.planned = true;
  const result = checkCourseStrip(
    stripFacts({ prev, next: stripPlannedNext() }),
    stripExpected,
  );
  assert.equal(result.ok, false);
  assert.match(result.actual, /is live but carries a Planned badge/);
});

test("course-strip fails a wrong live neighbor link", () => {
  const prev = stripLivePrev();
  prev.href = "../python/";
  const result = checkCourseStrip(
    stripFacts({ prev, next: stripPlannedNext() }),
    stripExpected,
  );
  assert.equal(result.ok, false);
  assert.match(result.actual, /prev slot links to "\.\.\/python\/", expected \/csharp\//);
});

test("course-strip fails a home slot that is not the overview", () => {
  const facts = stripFacts({ prev: stripLivePrev(), next: stripPlannedNext() });
  facts.strip.home = stripSlot({ className: "course-strip-home", href: "../csharp/", label: "Course overview" });
  facts.strip.children[1] = facts.strip.home;
  const result = checkCourseStrip(facts, stripExpected);
  assert.equal(result.ok, false);
  assert.match(result.actual, /home slot links to "\.\.\/csharp\/", expected the course overview/);
});

test("course-strip fails on the overview when a strip is present", () => {
  const facts = stripFacts({ prev: stripLivePrev(), next: stripPlannedNext() });
  const result = checkCourseStrip(facts, null);
  assert.equal(result.ok, false);
  assert.match(result.actual, /expected no course strip, found 1/);
});

test("course-strip passes on the overview when no strip is present", () => {
  const result = checkCourseStrip(
    { strip: { found: false, count: 0, children: [], prev: null, home: null, next: null } },
    null,
  );
  assert.equal(result.ok, true);
});

// --- Glossary tooltips -------------------------------------------------------
// The operator's correction scopes first-occurrence to each numbered capability
// box, so the fixtures are boxes: a term is wrapped once per box it appears in,
// never outside a box, and never twice inside one.

const GLOSSARY_ACCENT = "rgb(0, 4, 158)";
const GLOSSARY_DEFINITION =
  "Server-side request forgery: the server is tricked into requesting a destination the attacker chooses.";

const glossaryExpected = {
  terms: [{ term: "SSRF", definition: GLOSSARY_DEFINITION }],
  boxes: [
    { id: "capability-1", capability: "evidence", terms: [] },
    { id: "capability-2", capability: "unsafe-shape", terms: ["SSRF"] },
  ],
};

const glossaryTerm = (overrides = {}) => ({
  text: "SSRF",
  boxId: "capability-2",
  inBox: true,
  tipFound: true,
  tipId: "glossary-ssrf-2",
  tipRole: "tooltip",
  tipText: `SSRF ${GLOSSARY_DEFINITION}`,
  describedBy: "glossary-ssrf-2",
  tabindex: "0",
  inCode: false,
  inNavigation: false,
  underline: {
    borderStyle: "dotted",
    borderWidth: 1,
    decorationLine: "none",
    decorationStyle: "solid",
    color: GLOSSARY_ACCENT,
  },
  dotted: true,
  color: GLOSSARY_ACCENT,
  ...overrides,
});

const glossaryFacts = (terms, accent = GLOSSARY_ACCENT) => ({
  glossary: { found: terms.length > 0, accent, terms, boxes: [] },
});

test("glossary-terms passes one wrapped, dotted, aria-wired term per box", () => {
  const result = checkGlossary(glossaryFacts([glossaryTerm()]), glossaryExpected);
  assert.equal(result.ok, true);
  assert.match(result.actual, /1 wrap\(s\) across 1 box\(es\)/);
});

test("glossary-terms passes the same term wrapped once in each of two boxes", () => {
  const expected = {
    terms: [{ term: "SSRF", definition: GLOSSARY_DEFINITION }],
    boxes: [
      { id: "capability-2", capability: "unsafe-shape", terms: ["SSRF"] },
      { id: "capability-5", capability: "score", terms: ["SSRF"] },
    ],
  };
  const facts = glossaryFacts([
    glossaryTerm(),
    glossaryTerm({ boxId: "capability-5", tipId: "glossary-ssrf-5", describedBy: "glossary-ssrf-5" }),
  ]);
  const result = checkGlossary(facts, expected);
  assert.equal(result.ok, true);
  assert.match(result.actual, /2 wrap\(s\) across 2 box\(es\)/);
});

test("glossary-terms fails a term wrapped twice inside one box", () => {
  const result = checkGlossary(
    glossaryFacts([glossaryTerm(), glossaryTerm({ tipId: "glossary-ssrf-2b", describedBy: "glossary-ssrf-2b" })]),
    glossaryExpected,
  );
  assert.equal(result.ok, false);
  assert.match(result.actual, /is wrapped 2 times in capability-2/);
});

test("glossary-terms fails a term present in a box but not wrapped there", () => {
  const expected = {
    terms: [
      { term: "SSRF", definition: GLOSSARY_DEFINITION },
      { term: "SAST", definition: "Static application security testing." },
    ],
    boxes: [
      { id: "capability-2", capability: "unsafe-shape", terms: ["SSRF"] },
      { id: "capability-3", capability: "safe-definition", terms: ["SAST"] },
    ],
  };
  const facts = glossaryFacts([
    glossaryTerm({
      text: "SAST",
      boxId: "capability-3",
      tipId: "glossary-sast-3",
      describedBy: "glossary-sast-3",
      tipText: "SAST Static application security testing.",
    }),
  ]);
  const result = checkGlossary(facts, expected);
  assert.equal(result.ok, false);
  assert.match(result.actual, /capability-2 wraps no term; expected SSRF/);
});

test("glossary-terms fails a wrap outside a capability box", () => {
  const result = checkGlossary(
    glossaryFacts([glossaryTerm({ boxId: null, inBox: false })]),
    glossaryExpected,
  );
  assert.equal(result.ok, false);
  assert.match(result.actual, /wrapped outside a capability box/);
  assert.match(result.actual, /is not a declared capability box/);
});

test("glossary-terms fails a wrap in a box whose prose lacks the term", () => {
  const result = checkGlossary(
    glossaryFacts([glossaryTerm({ boxId: "capability-1", tipId: "glossary-ssrf-1", describedBy: "glossary-ssrf-1" })]),
    { terms: [{ term: "SSRF", definition: GLOSSARY_DEFINITION }], boxes: [
      { id: "capability-1", capability: "evidence", terms: [] },
    ] },
  );
  assert.equal(result.ok, false);
  assert.match(result.actual, /does not appear in that box's prose/);
});

test("glossary-terms fails a declared term that appears in no box", () => {
  const result = checkGlossary(glossaryFacts([]), {
    terms: [{ term: "SSRF", definition: GLOSSARY_DEFINITION }],
    boxes: [{ id: "capability-1", capability: "evidence", terms: [] }],
  });
  assert.equal(result.ok, false);
  assert.match(result.actual, /wrapped in no capability box/);
  assert.match(result.actual, /appears in no capability box's prose; swap it/);
});

test("glossary-terms fails when the module declares no glossary", () => {
  const result = checkGlossary(glossaryFacts([]), { terms: [], boxes: [] });
  assert.equal(result.ok, false);
  assert.match(result.actual, /declares no glossary/);
  assert.match(result.actual, /no \.gl-term element/);
});

test("glossary-terms fails two wraps sharing one tooltip id", () => {
  const expected = {
    terms: [{ term: "SSRF", definition: GLOSSARY_DEFINITION }],
    boxes: [
      { id: "capability-2", capability: "unsafe-shape", terms: ["SSRF"] },
      { id: "capability-5", capability: "score", terms: ["SSRF"] },
    ],
  };
  const facts = glossaryFacts([
    glossaryTerm(),
    glossaryTerm({ boxId: "capability-5" }),
  ]);
  const result = checkGlossary(facts, expected);
  assert.equal(result.ok, false);
  assert.match(result.actual, /tooltip id "glossary-ssrf-2" is used 2 times/);
});

test("glossary-terms fails an underline that is not dotted", () => {
  const result = checkGlossary(
    glossaryFacts([
      glossaryTerm({
        dotted: false,
        underline: {
          borderStyle: "solid",
          borderWidth: 1,
          decorationLine: "none",
          decorationStyle: "solid",
          color: GLOSSARY_ACCENT,
        },
      }),
    ]),
    glossaryExpected,
  );
  assert.equal(result.ok, false);
  assert.match(result.actual, /has no dotted underline/);
});

test("glossary-terms fails a term colored outside the link token", () => {
  const result = checkGlossary(
    glossaryFacts([glossaryTerm({ color: "rgb(0, 0, 0)" })]),
    glossaryExpected,
  );
  assert.equal(result.ok, false);
  assert.match(result.actual, /is not the page's link color/);
});

test("glossary-terms fails a term wrapped inside a code span", () => {
  const result = checkGlossary(
    glossaryFacts([glossaryTerm({ inCode: true })]),
    glossaryExpected,
  );
  assert.equal(result.ok, false);
  assert.match(result.actual, /inside a code span/);
});

test("glossary-terms fails when aria-describedby does not name the tooltip", () => {
  const result = checkGlossary(
    glossaryFacts([glossaryTerm({ describedBy: "glossary-other" })]),
    glossaryExpected,
  );
  assert.equal(result.ok, false);
  assert.match(result.actual, /its tooltip id is "glossary-ssrf-2"/);
});

test("glossary-terms fails a tooltip missing the definition", () => {
  const result = checkGlossary(
    glossaryFacts([glossaryTerm({ tipText: "SSRF" })]),
    glossaryExpected,
  );
  assert.equal(result.ok, false);
  assert.match(result.actual, /does not carry the declared definition/);
});

const glossarySection = (overrides = {}) => ({
  found: true,
  heading: "Glossary",
  rows: [
    {
      term: "SSRF",
      definition: GLOSSARY_DEFINITION,
      color: GLOSSARY_ACCENT,
      dotted: true,
    },
  ],
  insideCapability: false,
  afterLastBox: true,
  ...overrides,
});

const sectionFacts = (section, accent = GLOSSARY_ACCENT) => ({
  glossary: { found: true, accent, terms: [], boxes: [], section },
});

test("glossary-section passes one row per term after the last box", () => {
  const result = checkGlossarySection(
    sectionFacts(glossarySection()),
    glossaryExpected,
  );
  assert.equal(result.ok, true);
  assert.match(result.actual, /1 row\(s\) after capability-2/);
});

test("glossary-section fails a page with no visible glossary", () => {
  const result = checkGlossarySection(
    sectionFacts({ found: false, heading: null, rows: [], insideCapability: false, afterLastBox: false }),
    glossaryExpected,
  );
  assert.equal(result.ok, false);
  assert.match(result.actual, /no glossary section/);
});

test("glossary-section fails a section placed before the last capability box", () => {
  const result = checkGlossarySection(
    sectionFacts(glossarySection({ afterLastBox: false })),
    glossaryExpected,
  );
  assert.equal(result.ok, false);
  assert.match(result.actual, /does not follow the last capability box capability-2/);
});

test("glossary-section fails a row that does not carry the declared definition", () => {
  const result = checkGlossarySection(
    sectionFacts(
      glossarySection({
        rows: [
          {
            term: "SSRF",
            definition: "A request forgery.",
            color: GLOSSARY_ACCENT,
            dotted: true,
          },
        ],
      }),
    ),
    glossaryExpected,
  );
  assert.equal(result.ok, false);
  assert.match(result.actual, /expected the declared definition/);
});

test("glossary-section fails a padded or undeclared row", () => {
  const result = checkGlossarySection(
    sectionFacts(
      glossarySection({
        rows: [
          glossarySection().rows[0],
          { term: "LLM", definition: "A language model.", color: GLOSSARY_ACCENT, dotted: true },
        ],
      }),
    ),
    glossaryExpected,
  );
  assert.equal(result.ok, false);
  assert.match(result.actual, /2 glossary row\(s\) for 1 declared term\(s\)/);
  assert.match(result.actual, /lists "LLM", which the module does not declare/);
});

test("glossary-section fails a row term without the wrap styling", () => {
  const result = checkGlossarySection(
    sectionFacts(
      glossarySection({
        rows: [
          {
            term: "SSRF",
            definition: GLOSSARY_DEFINITION,
            color: "rgb(0, 0, 0)",
            dotted: false,
          },
        ],
      }),
    ),
    glossaryExpected,
  );
  assert.equal(result.ok, false);
  assert.match(result.actual, /is not the page's link color/);
  assert.match(result.actual, /has no dotted underline/);
});

test("glossary-section passes when the module declares no glossary", () => {
  const result = checkGlossarySection(
    sectionFacts({ found: false, heading: null, rows: [] }),
    { terms: [], boxes: [] },
  );
  assert.equal(result.ok, true);
  assert.match(result.actual, /no glossary section and no declared terms/);
});

const tipSnapshot = (overrides = {}) => ({
  found: true,
  term: "SSRF",
  tipFound: true,
  display: "block",
  visibility: "visible",
  visible: true,
  text: `SSRF ${GLOSSARY_DEFINITION}`,
  focused: false,
  withinViewportWidth: true,
  ...overrides,
});

test("glossary-tooltip passes hidden at rest, visible on hover and focus", () => {
  const result = checkGlossaryTooltip(
    {
      before: tipSnapshot({ visible: false, display: "none" }),
      hover: tipSnapshot({ term: "SSRF" }),
      focus: tipSnapshot({ focused: true }),
    },
    glossaryExpected,
  );
  assert.equal(result.ok, true);
});

test("glossary-tooltip fails a tooltip that is visible at rest", () => {
  const result = checkGlossaryTooltip(
    {
      before: tipSnapshot(),
      hover: tipSnapshot(),
      focus: tipSnapshot({ focused: true }),
    },
    glossaryExpected,
  );
  assert.equal(result.ok, false);
  assert.match(result.actual, /visible before any hover or focus/);
});

test("glossary-tooltip fails when the tooltip never appears on focus", () => {
  const result = checkGlossaryTooltip(
    {
      before: tipSnapshot({ visible: false, display: "none" }),
      hover: tipSnapshot(),
      focus: tipSnapshot({ visible: false, display: "none", focused: true }),
    },
    glossaryExpected,
  );
  assert.equal(result.ok, false);
  assert.match(result.actual, /did not appear on focus/);
});

test("glossary-tooltip fails a hover card without the definition", () => {
  const result = checkGlossaryTooltip(
    {
      before: tipSnapshot({ visible: false, display: "none" }),
      hover: tipSnapshot({ text: "SSRF" }),
      focus: tipSnapshot({ focused: true }),
    },
    glossaryExpected,
  );
  assert.equal(result.ok, false);
  assert.match(result.actual, /on hover the tooltip for "SSRF" lacks the declared definition/);
});

// --- Site header navigation -------------------------------------------------
// Two modules are enough to pin the contract: a course page and a track page.

const siteNavExpected = (currentId = null) => ({
  pagePath: currentId ? `/${currentId}/` : "/",
  currentId,
  ariaLabel: SITE_NAV_ARIA_LABEL,
  modules: [
    { id: "safe-agentic-foundations", title: "What 'Safe' Actually Means" },
    { id: "rust", title: "Rust Track" },
  ],
});

const siteNavFacts = (overrides = {}) => ({
  found: true,
  count: 1,
  inHeader: true,
  ariaLabel: SITE_NAV_ARIA_LABEL,
  groups: [
    { label: "Course", links: 2 },
    { label: "Language tracks", links: 1 },
  ],
  links: [
    { href: "../", label: "Course overview", current: null, visible: true },
    {
      href: "../safe-agentic-foundations/",
      label: "What 'Safe' Actually Means",
      current: null,
      visible: true,
    },
    { href: "../rust/", label: "Rust Track", current: "page", visible: true },
  ],
  toggle: { found: false, expanded: null, controls: null, visible: false, label: "" },
  panel: { found: true, visible: true, display: "flex" },
  sourceLink: {
    found: true,
    href: SITE_SOURCE_URL,
    label: "View source on GitHub",
  },
  width: {
    viewport: 1440,
    documentScroll: 1440,
    headerScroll: 1440,
    headerClient: 1440,
    navRight: 1410,
    headerRight: 1440,
  },
  ...overrides,
});

test("site-header passes a grouped nav with a link to every live module", () => {
  const result = checkSiteHeader(siteNavFacts(), siteNavExpected("rust"), {
    requireVisible: true,
  });
  assert.equal(result.ok, true);
  assert.match(result.actual, /3 nav links across 2 groups/);
});

test("site-header fails a module missing from the header", () => {
  const facts = siteNavFacts();
  facts.links = facts.links.filter((link) => link.href !== "../rust/");
  const result = checkSiteHeader(facts, siteNavExpected());
  assert.equal(result.ok, false);
  assert.match(result.actual, /no reachable header link to: \[rust/);
});

test("site-header fails a link that is hidden on desktop", () => {
  const facts = siteNavFacts();
  facts.links[2] = { ...facts.links[2], visible: false };
  const result = checkSiteHeader(facts, siteNavExpected("rust"), {
    requireVisible: true,
  });
  assert.equal(result.ok, false);
  assert.match(result.actual, /rust \(link is not visible\)/);
});

test("site-header fails a nav outside the page header", () => {
  const result = checkSiteHeader(
    siteNavFacts({ inHeader: false }),
    siteNavExpected(),
  );
  assert.equal(result.ok, false);
  assert.match(result.actual, /outside header\.page-header/);
});

test("site-header fails a current marker naming another page", () => {
  const facts = siteNavFacts();
  facts.links[1] = { ...facts.links[1], current: "page" };
  const result = checkSiteHeader(facts, siteNavExpected("rust"));
  assert.equal(result.ok, false);
  assert.match(result.actual, /expected one aria-current="page" link, found 2/);
});

test("source-link passes this repository", () => {
  const result = checkSourceLink(siteNavFacts());
  assert.equal(result.ok, true);
  assert.equal(result.actual, SITE_SOURCE_URL);
});

test("source-link fails the sister repository inherited from the TL shell", () => {
  const facts = siteNavFacts({
    sourceLink: {
      found: true,
      href: "https://github.com/cristoslc/safe-agentic-engineering",
      label: "View source on GitHub",
    },
  });
  const result = checkSourceLink(facts);
  assert.equal(result.ok, false);
  assert.match(result.actual, /expected "https:\/\/github\.com\/cristoslc\/safe-agentic-engineering-learning-plan"/);
});

const phoneNavFacts = ({
  closedOpen = false,
  openVisible = true,
  openDocumentScroll = 390,
} = {}) => {
  const closed = siteNavFacts();
  closed.toggle = {
    found: true,
    expanded: "false",
    controls: "site-nav-menu",
    visible: true,
    label: "Modules",
  };
  closed.panel = { found: true, visible: closedOpen, display: "none" };
  closed.width = {
    viewport: 390,
    documentScroll: 390,
    headerScroll: 390,
    headerClient: 390,
    navRight: 388,
    headerRight: 390,
  };
  const opened = siteNavFacts();
  opened.toggle = {
    found: true,
    expanded: "true",
    controls: "site-nav-menu",
    visible: true,
    label: "Modules",
  };
  opened.panel = { found: true, visible: true, display: "block" };
  opened.links = opened.links.map((link) => ({ ...link, visible: openVisible }));
  opened.width = {
    viewport: 390,
    documentScroll: openDocumentScroll,
    headerScroll: 390,
    headerClient: 390,
    navRight: 388,
    headerRight: 390,
  };
  return { closed, opened, probeError: null };
};

test("site-header-phone passes a closed disclosure that opens with every link visible", () => {
  const result = checkSiteHeaderPhone(phoneNavFacts(), siteNavExpected("rust"));
  assert.equal(result.ok, true);
  assert.match(result.actual, /panel closed then open/);
});

test("site-header-phone fails a panel that is open on load", () => {
  const result = checkSiteHeaderPhone(
    phoneNavFacts({ closedOpen: true }),
    siteNavExpected(),
  );
  assert.equal(result.ok, false);
  assert.match(result.actual, /already open on load/);
});

test("site-header-phone fails hidden links after opening", () => {
  const result = checkSiteHeaderPhone(
    phoneNavFacts({ openVisible: false }),
    siteNavExpected(),
  );
  assert.equal(result.ok, false);
  assert.match(result.actual, /not visible with the panel open: \[safe-agentic-foundations, rust\]/);
});

test("site-header-phone fails sideways scroll once the panel is open", () => {
  const result = checkSiteHeaderPhone(
    phoneNavFacts({ openDocumentScroll: 430 }),
    siteNavExpected(),
  );
  assert.equal(result.ok, false);
  assert.match(result.actual, /document scrolls sideways \(430px > 390px\)/);
});

test("site-header-phone fails a probe that never opened the panel", () => {
  const facts = phoneNavFacts();
  facts.opened = null;
  facts.probeError = "element is not visible";
  const result = checkSiteHeaderPhone(facts, siteNavExpected());
  assert.equal(result.ok, false);
  assert.match(result.actual, /could not open the site-nav panel/);
  assert.match(result.actual, /never opened/);
});
