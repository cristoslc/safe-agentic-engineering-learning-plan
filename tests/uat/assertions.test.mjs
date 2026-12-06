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
  checkLiteralMarkup,
  checkMainColumn,
  checkModuleInMain,
  checkPages,
  checkRailLabels,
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

test("main-column-height passes a populated main column", () => {
  const result = checkMainColumn({
    main: {
      found: true,
      contentHeight: 4200,
      capabilitiesChildren: 4,
      firstCardTop: 473,
      firstCardText: "Know the Evidence",
      fold: 900,
    },
  });
  assert.equal(result.ok, true);
});

test("main-column-height fails the empty overview column", () => {
  const result = checkMainColumn({
    main: {
      found: true,
      contentHeight: 48,
      capabilitiesChildren: 0,
      firstCardTop: null,
      firstCardText: null,
      fold: 900,
    },
  });
  assert.equal(result.ok, false);
  assert.match(result.actual, /contentHeight=48/);
  assert.match(result.actual, /capabilitiesChildren=0/);
});

test("rail-labels-match passes when labels equal the declared titles", () => {
  const result = checkRailLabels(
    { rail: { labels: [{ source: "graph", text: "Rust Track" }, { source: "legend", text: "C# Track" }] } },
    ["Rust Track", "C# Track"],
  );
  assert.equal(result.ok, true);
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
  assert.match(result.actual, /1\. Smell-Test Claims/);
  assert.match(result.actual, /missing=.*What 'Safe' Actually Means/);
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
