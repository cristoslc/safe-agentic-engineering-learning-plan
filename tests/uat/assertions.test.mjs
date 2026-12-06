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
  checkDiagram,
  checkFilters,
  checkGraphStatus,
  checkLinkColor,
  checkLiteralMarkup,
  checkLiveModuleResponses,
  checkMainColumn,
  checkModuleInMain,
  checkPages,
  checkRailLabels,
  checkRetiredSiteLinks,
  checkServesCurrentBuild,
  checkUnderscoreLabels,
  literalMarkupMatches,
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

test("rail-labels-match passes when labels equal the declared titles", () => {
  const result = checkRailLabels(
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
};
const DARK_TOKENS = {
  theme: "dark",
  accent: "rgb(107, 159, 255)",
  text: "rgb(224, 224, 224)",
  textSecondary: "rgb(160, 160, 160)",
};
const linkFixture = (overrides) => ({
  tag: "a",
  section: "other",
  href: "#module-rust",
  text: "Rust Track",
  fontSize: "13px",
  fontWeight: "400",
  visible: true,
  ...overrides,
});

test("link-color passes content accent, token text, and the documented ratios", () => {
  const result = checkLinkColor({
    themeTokens: [LIGHT_TOKENS, DARK_TOKENS],
    anchorColors: [
      linkFixture({
        theme: "light",
        section: "book-list",
        color: LIGHT_TOKENS.accent,
        background: "rgb(255, 255, 255)",
      }),
      linkFixture({
        theme: "dark",
        section: "book-list",
        color: DARK_TOKENS.accent,
        background: "rgb(30, 30, 30)",
      }),
      linkFixture({
        theme: "light",
        section: "related-modules",
        href: "../scoring-rubric/",
        color: LIGHT_TOKENS.accent,
        background: "rgb(244, 244, 244)",
      }),
      linkFixture({
        theme: "dark",
        section: "related-modules",
        href: "../scoring-rubric/",
        color: DARK_TOKENS.accent,
        background: "rgb(22, 22, 22)",
      }),
      linkFixture({
        theme: "light",
        text: "Resource title",
        color: LIGHT_TOKENS.text,
        background: "rgb(255, 255, 255)",
      }),
      linkFixture({
        theme: "dark",
        text: "Resource title",
        color: DARK_TOKENS.text,
        background: "rgb(30, 30, 30)",
      }),
      linkFixture({
        theme: "light",
        text: "",
        href: "https://github.com/example",
        color: LIGHT_TOKENS.textSecondary,
        background: "rgb(255, 255, 255)",
      }),
      linkFixture({
        theme: "dark",
        text: "",
        href: "https://github.com/example",
        color: DARK_TOKENS.textSecondary,
        background: "rgb(30, 30, 30)",
      }),
      linkFixture({
        theme: "light",
        text: "Skip to main content",
        href: "#main-content",
        color: "rgb(255, 255, 255)",
        background: LIGHT_TOKENS.accent,
      }),
      linkFixture({
        theme: "dark",
        text: "Skip to main content",
        href: "#main-content",
        color: "rgb(22, 22, 22)",
        background: DARK_TOKENS.accent,
      }),
    ],
  });
  assert.equal(result.ok, true);
  assert.match(result.actual, /none in 10 anchor measurements/);
  const ratio = (theme, section) =>
    result.details.measurements.find(
      (entry) => entry.theme === theme && entry.section === section,
    ).ratio;
  assert.equal(ratio("light", "book-list"), 13.9);
  assert.equal(ratio("dark", "book-list"), 6.37);
  assert.equal(ratio("dark", "related-modules"), 6.92);
});

test("link-color fails UA blue and counts UA and accent problems separately", () => {
  const result = checkLinkColor({
    themeTokens: [LIGHT_TOKENS, DARK_TOKENS],
    anchorColors: [
      linkFixture({
        theme: "light",
        section: "book-list",
        color: "rgb(0, 0, 238)",
        background: "rgb(255, 255, 255)",
      }),
      linkFixture({
        theme: "dark",
        section: "book-list",
        color: "rgb(0, 0, 238)",
        background: "rgb(30, 30, 30)",
      }),
    ],
  });
  assert.equal(result.ok, false);
  assert.equal(result.details.offenders.length, 1);
  assert.equal(result.details.offenders[0].themes.length, 2);
  assert.equal(result.details.counts.uaDefault, 1);
  assert.equal(result.details.counts.notAccent, 1);
  assert.equal(result.details.counts.contrastOnly, 0);
  assert.match(
    result.actual,
    /1 offenders \(1 UA default, 1 not accent, 0 contrast-only\)/,
  );
  assert.match(result.actual, /UA link blue/);
  assert.match(result.actual, /ua-default-color/);
  assert.match(result.actual, /content-link-not-accent/);
  assert.match(result.actual, /contrast-1\.77-below-4\.5/);
});

test("link-color fails UA visited purple", () => {
  const result = checkLinkColor({
    themeTokens: [LIGHT_TOKENS, DARK_TOKENS],
    anchorColors: [
      linkFixture({
        theme: "dark",
        section: "related-modules",
        href: "../safe-agentic-foundations/",
        text: "What 'Safe' Actually Means",
        color: "rgb(85, 26, 139)",
        background: "rgb(22, 22, 22)",
      }),
    ],
  });
  assert.equal(result.ok, false);
  assert.equal(result.details.offenders.length, 1);
  assert.equal(result.details.counts.uaDefault, 1);
  assert.equal(result.details.counts.notAccent, 1);
  assert.match(result.actual, /UA visited purple/);
});

test("link-color fails a content link using --text instead of the resolved --accent", () => {
  const result = checkLinkColor({
    themeTokens: [LIGHT_TOKENS, DARK_TOKENS],
    anchorColors: [
      linkFixture({
        theme: "light",
        section: "book-list",
        color: LIGHT_TOKENS.text,
        background: "rgb(255, 255, 255)",
      }),
      linkFixture({
        theme: "dark",
        section: "book-list",
        color: DARK_TOKENS.text,
        background: "rgb(30, 30, 30)",
      }),
    ],
  });
  assert.equal(result.ok, false);
  assert.equal(result.details.offenders.length, 1);
  assert.equal(result.details.counts.uaDefault, 0);
  assert.equal(result.details.counts.notAccent, 1);
  assert.equal(result.details.counts.contrastOnly, 0);
  assert.match(result.actual, /content-link-not-accent/);
  assert.doesNotMatch(result.actual, /ua-default-color/);
  assert.doesNotMatch(result.actual, /contrast-[\d.]+-below/);
});

test("link-color fails the resolved accent when it drops below 4.5:1", () => {
  const result = checkLinkColor({
    themeTokens: [LIGHT_TOKENS, DARK_TOKENS],
    anchorColors: [
      linkFixture({
        theme: "light",
        section: "book-list",
        color: LIGHT_TOKENS.accent,
        background: "rgb(40, 40, 40)",
      }),
    ],
  });
  assert.equal(result.ok, false);
  assert.equal(result.details.offenders.length, 1);
  assert.equal(result.details.counts.uaDefault, 0);
  assert.equal(result.details.counts.notAccent, 0);
  assert.equal(result.details.counts.contrastOnly, 1);
  assert.match(result.actual, /contrast-[\d.]+-below-4\.5/);
  assert.doesNotMatch(result.actual, /content-link-not-accent/);
  assert.doesNotMatch(result.actual, /ua-default-color/);
});

test("link-color fails loud when the resolved accent is missing", () => {
  const result = checkLinkColor({
    themeTokens: [],
    anchorColors: [
      linkFixture({
        theme: "light",
        section: "other",
        color: "rgb(0, 0, 0)",
        background: "rgb(255, 255, 255)",
      }),
    ],
  });
  assert.equal(result.ok, false);
  assert.match(result.actual, /no-accent-context/);
});

test("link-color fails the dark skip link as contrast-only (#31)", () => {
  const result = checkLinkColor({
    themeTokens: [LIGHT_TOKENS, DARK_TOKENS],
    anchorColors: [
      linkFixture({
        theme: "dark",
        section: "other",
        text: "Skip to main content",
        href: "#main-content",
        color: "rgb(255, 255, 255)",
        background: DARK_TOKENS.accent,
      }),
    ],
  });
  assert.equal(result.ok, false);
  assert.equal(result.details.counts.uaDefault, 0);
  assert.equal(result.details.counts.notAccent, 0);
  assert.equal(result.details.counts.contrastOnly, 1);
  assert.match(result.actual, /contrast-2\.62-below-4\.5/);
});

test("link-color fails loud when no anchor colors were collected", () => {
  const result = checkLinkColor({ anchorColors: [] });
  assert.equal(result.ok, false);
  assert.match(result.actual, /no anchor color measurements collected/);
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
