#!/usr/bin/env node
/**
 * Live smoke for the deployed static site.
 *
 *   npm run live-smoke
 *   npm run live-smoke -- --url http://127.0.0.1:8080/
 *
 * The default target is the GitHub Pages URL. The smoke reuses the local
 * harness's fact collector and content assertions, adds a byte-for-byte
 * `serves-current-build` check against docs/, and verifies every live module
 * path answers 200. It does not compare pixels: remote rendering depends on
 * CDN latency and cache, so pixel diffs there are noise.
 *
 * Output lands under reports/runs/<sha>/live-smoke/, which is gitignored.
 */

import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";

import { chromium } from "playwright";

import { discoverSite } from "./discover.mjs";
import { collectFacts, collectGlossary, collectRubric, readRubricPersisted } from "./collect.mjs";
import { gitShortSha } from "./git.mjs";
import { renderMarkdown, truncate } from "./report.mjs";
import {
  checkAnchors,
  checkCourseStrip,
  checkDiagram,
  checkDimensionChart,
  checkFilters,
  checkGlossary,
  checkGlossarySection,
  checkGraphStatus,
  checkLiteralMarkup,
  checkLiveModuleResponses,
  checkLinkColor,
  checkMainColumn,
  checkModuleInMain,
  checkNoEmptyRubricCells,
  checkRailLabels,
  checkRailScoreboard,
  checkRetiredSiteLinks,
  checkRubricCompare,
  checkRubricInteractive,
  checkServesCurrentBuild,
  checkUnderscoreLabels,
} from "./assertions.mjs";

const ROOT = fileURLToPath(new URL("../..", import.meta.url));
const REPORTS = join(ROOT, "reports");
const DEFAULT_URL =
  "https://cristoslc.github.io/safe-agentic-engineering-learning-plan/";
// The deployed prefix used to resolve the pages' absolute self-links. It stays
// fixed even when --url points at a local copy, because the links in the page
// are the deployed ones.
const SITE_PREFIX =
  "https://cristoslc.github.io/safe-agentic-engineering-learning-plan";
const RETIRED_SITE_PREFIX =
  "https://cristoslc.github.io/safe-agentic-engineering";

const VIEWPORTS = [
  { name: "desktop", width: 1440, height: 900 },
  { name: "phone", width: 390, height: 844 },
];
const DIAGRAM_TIMEOUT_MS = 8_000;

const args = process.argv.slice(2);
if (args.includes("--help")) {
  console.log("Usage: npm run live-smoke [-- --url <target>]");
  process.exit(0);
}

let target = DEFAULT_URL;
const unknown = [];
for (let i = 0; i < args.length; i += 1) {
  if (args[i] === "--url") {
    const value = args[i + 1];
    if (!value || value.startsWith("--")) {
      console.error("--url needs a value");
      process.exit(2);
    }
    target = value;
    i += 1;
  } else {
    unknown.push(args[i]);
  }
}
if (unknown.length > 0) {
  console.error(`unknown argument(s): ${unknown.join(" ")}`);
  console.error("Usage: npm run live-smoke [-- --url <target>]");
  process.exit(2);
}
if (!/^https?:\/\//.test(target)) {
  console.error(`target must be an http(s) URL: ${target}`);
  process.exit(2);
}
if (!target.endsWith("/")) target += "/";

const sha256 = (buffer) => createHash("sha256").update(buffer).digest("hex");
const shortError = (error) =>
  String(error?.message ?? error).split("\n")[0].slice(0, 240);

async function main() {
  const sha = gitShortSha(ROOT);
  const generatedAt = new Date().toISOString();
  const runDir = join(REPORTS, "runs", sha);
  const evidenceDir = join(runDir, "live-smoke");
  await mkdir(evidenceDir, { recursive: true });

  const site = await discoverSite(ROOT);
  const assertions = [];

  const writeEvidence = async ({ pathParts, payload }) => {
    const file = join(evidenceDir, ...pathParts);
    await mkdir(dirname(file), { recursive: true });
    await writeFile(file, `${JSON.stringify(payload, null, 2)}\n`);
    return relative(ROOT, file);
  };

  const addResult = async ({ id, pageDef, viewport, check }) => {
    const file = await writeEvidence({
      pathParts: [
        viewport === "(page)" ? "pages" : viewport,
        `${pageDef.slug}.${id}.json`,
      ],
      payload: {
        assertion: id,
        page: pageDef.id,
        viewport,
        ok: check.ok,
        selector: check.selector,
        expected: check.expected,
        actual: check.actual,
        details: check.details ?? null,
        generatedAt,
        commit: sha,
        target,
      },
    });
    assertions.push({
      id,
      page: pageDef.id,
      viewport,
      selector: check.selector,
      expected: check.expected,
      actual: check.actual,
      ok: check.ok,
      evidence: file,
      details: check.details ?? null,
    });
  };

  const addSiteResult = async ({ id, check, name }) => {
    const file = await writeEvidence({
      pathParts: ["site", `${name}.${id}.json`],
      payload: {
        assertion: id,
        page: "(site)",
        viewport: "(site)",
        ok: check.ok,
        selector: check.selector,
        expected: check.expected,
        actual: check.actual,
        details: check.details ?? null,
        generatedAt,
        commit: sha,
        target,
      },
    });
    assertions.push({
      id,
      page: "(site)",
      viewport: "(site)",
      selector: check.selector,
      expected: check.expected,
      actual: check.actual,
      ok: check.ok,
      evidence: file,
      details: check.details ?? null,
    });
  };

  const browser = await chromium.launch();
  console.log(`Live smoke: commit ${sha} · target ${target}`);
  try {
    for (const pageDef of site.pages) {
      const liveUrl = new URL(pageDef.url.replace(/^\//, ""), target).href;
      const localSha256 = sha256(await readFile(pageDef.file));

      let liveSha256 = null;
      let response = null;
      let loadError = null;
      try {
        response = await fetch(liveUrl, { redirect: "follow" });
        if (response.ok) {
          liveSha256 = sha256(Buffer.from(await response.arrayBuffer()));
        } else {
          loadError = `HTTP ${response.status}`;
        }
      } catch (error) {
        loadError = shortError(error);
      }

      console.log(`  ${pageDef.id} @ ${liveUrl}`);
      await addResult({
        id: "serves-current-build",
        pageDef,
        viewport: "(page)",
        check: checkServesCurrentBuild({
          page: pageDef.url,
          localSha256,
          liveSha256,
          url: liveUrl,
        }),
      });

      if (loadError !== null) {
        await addResult({
          id: "page-loads",
          pageDef,
          viewport: "(page)",
          check: {
            ok: false,
            selector: liveUrl,
            expected: "the deployed page loads",
            actual: loadError,
            details: { error: loadError },
          },
        });
        continue;
      }

      for (const viewport of VIEWPORTS) {
        const context = await browser.newContext({
          viewport: { width: viewport.width, height: viewport.height },
          deviceScaleFactor: 1,
          colorScheme: "light",
          locale: "en-US",
        });
        try {
          const page = await context.newPage();
          await page.goto(liveUrl, {
            waitUntil: "domcontentloaded",
            timeout: 30_000,
          });

          let diagramError = null;
          // Issue #52: no map pane on rubric-kind pages, so no graph to wait for.
          if (pageDef.expectDiagram !== false) {
            try {
              await page.waitForSelector("#capability-graph svg", {
                timeout: DIAGRAM_TIMEOUT_MS,
              });
              await page.waitForFunction(
                () => {
                  const svg = document.querySelector("#capability-graph svg");
                  return Boolean(svg && svg.querySelectorAll("g.node").length > 0);
                },
                null,
                { timeout: 5_000 },
              );
            } catch (error) {
              diagramError = `not rendered within ${DIAGRAM_TIMEOUT_MS}ms: ${shortError(error)}`;
            }
          }

          await page.addStyleTag({
            content:
              "*,*::before,*::after{animation:none!important;transition:none!important;caret-color:transparent!important}",
          });
          await page.waitForTimeout(150);

          const facts = await page.evaluate(collectFacts, {
            moduleIds: pageDef.moduleIds,
            sitePrefix: SITE_PREFIX,
          });
          if (diagramError !== null) {
            facts.diagram = { rendered: false, nodeCount: 0, error: diagramError };
          }

          const contentChecks = [
            ["no-literal-markup", checkLiteralMarkup(facts)],
            [
              "no-retired-site-links",
              checkRetiredSiteLinks(facts, RETIRED_SITE_PREFIX),
            ],
            ["link-color", checkLinkColor(facts)],
            ["anchors-resolve", checkAnchors(facts)],
            ["no-underscore-labels", checkUnderscoreLabels(facts)],
            ["main-column-height", checkMainColumn(facts)],
            [
              "rail-labels-match",
              checkRailLabels(facts, pageDef.expectedRailLabels),
            ],
            ["filters-live", checkFilters(facts)],
            ["course-strip", checkCourseStrip(facts, pageDef.courseStripExpectation)],
            [
              "diagram-rendered",
              checkDiagram(facts, { expectRendered: pageDef.expectDiagram !== false }),
            ],
          ];
          if (pageDef.chartExpectation) {
            contentChecks.push([
              "dimension-chart",
              checkDimensionChart(facts, pageDef.chartExpectation),
            ]);
          }
          if (pageDef.scoreboardExpectation) {
            contentChecks.push([
              "rail-scoreboard",
              checkRailScoreboard(facts, pageDef.scoreboardExpectation),
            ]);
          }
          // Glossary: content-only here (the terms, their styling and their
          // tooltip text are in the DOM); the local harness also drives hover
          // and focus. Live-smoke records the count, the definitions, and the
          // readable glossary section.
          if (pageDef.glossaryExpectation) {
            const glossaryFacts = await page.evaluate(collectGlossary);
            contentChecks.push(
              ["glossary-terms", checkGlossary(glossaryFacts, pageDef.glossaryExpectation)],
              [
                "glossary-section",
                checkGlossarySection(glossaryFacts, pageDef.glossaryExpectation),
              ],
            );
          }
          if (pageDef.kind === "overview") {
            contentChecks.push(
              ["module-in-main-column", checkModuleInMain(facts, pageDef.moduleIds)],
              [
                "graph-status-matches-manifest",
                checkGraphStatus(facts, pageDef.graphStatus),
              ],
            );
          }

          for (const [id, check] of contentChecks) {
            await addResult({ id, pageDef, viewport: viewport.name, check });
          }

          // Issue #36: same interaction sweep as the local harness, against the
          // deployed page. The reload proves localStorage persistence live.
          if (pageDef.rubric) {
            const rubricFacts = await page.evaluate(collectRubric, {
              expected: pageDef.rubricExpectation,
            });
            let persisted = null;
            if (rubricFacts.probe) {
              await page.reload({ waitUntil: "domcontentloaded" });
              try {
                await page.waitForFunction(
                  ({ dimensionId }) => {
                    const cell = document.querySelector(
                      `td.rubric-yours-cell[data-dimension="${dimensionId}"]`,
                    );
                    return Boolean(cell && cell.getAttribute("data-state") === "answered");
                  },
                  { dimensionId: rubricFacts.probe.dimensionId },
                  { timeout: 3_000 },
                );
              } catch {
                // Recorded below; a missing or unanswered cell fails the check.
              }
              persisted = await page.evaluate(readRubricPersisted, {
                dimensionId: rubricFacts.probe.dimensionId,
              });
            }
            for (const [id, check] of [
              ["rubric-interactive", checkRubricInteractive({ ...rubricFacts, persisted })],
              ["rubric-compare", checkRubricCompare(rubricFacts)],
              ["no-empty-rubric-cells", checkNoEmptyRubricCells(rubricFacts)],
            ]) {
              await addResult({ id, pageDef, viewport: viewport.name, check });
            }
          }
        } catch (error) {
          await addResult({
            id: "page-loads",
            pageDef,
            viewport: viewport.name,
            check: {
              ok: false,
              selector: liveUrl,
              expected: "the deployed page loads and facts can be collected",
              actual: shortError(error),
              details: { error: String(error?.stack ?? error) },
            },
          });
        } finally {
          await context.close();
        }
      }
    }

    const responses = [];
    for (const id of site.liveModuleIds) {
      const url = new URL(`${id}/`, target).href;
      try {
        const result = await fetch(url, { redirect: "follow" });
        responses.push({ id, url, status: result.status });
      } catch (error) {
        responses.push({ id, url, status: null, error: shortError(error) });
      }
    }
    await addSiteResult({
      id: "live-modules-respond-200",
      name: "modules",
      check: checkLiveModuleResponses(responses),
    });
  } finally {
    await browser.close();
  }

  const failures = assertions.filter((assertion) => !assertion.ok);
  const report = {
    generatedAt,
    commit: sha,
    command:
      target === DEFAULT_URL
        ? "npm run live-smoke"
        : `npm run live-smoke -- --url ${target}`,
    target,
    pages: site.pages.map((page) => ({ id: page.id, url: page.url })),
    viewports: VIEWPORTS.map((viewport) => `${viewport.width}x${viewport.height}`),
    summary: {
      assertions: assertions.length,
      passed: assertions.length - failures.length,
      failed: failures.length,
    },
    assertions,
  };

  const markdown = renderMarkdown(report, { title: "Live smoke report" });
  const json = `${JSON.stringify(report, null, 2)}\n`;
  await writeFile(join(runDir, "live-smoke-report.md"), markdown);
  await writeFile(join(runDir, "live-smoke-report.json"), json);

  for (const failure of failures) {
    console.log(
      `FAIL ${failure.page} @ ${failure.viewport} · ${failure.id}: ${truncate(
        failure.actual,
        240,
      )}`,
    );
  }
  const reportRel = relative(ROOT, runDir);
  console.log(
    `\n${report.summary.assertions} assertions · ${report.summary.passed} passed · ${report.summary.failed} failed`,
  );
  console.log(
    `reports: ${reportRel}/live-smoke-report.md, ${reportRel}/live-smoke-report.json`,
  );
  if (failures.length > 0) process.exitCode = 1;
}

await main();
