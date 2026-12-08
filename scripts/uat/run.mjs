#!/usr/bin/env node
/**
 * Automated UAT for the generated static course site.
 *
 *   npm run uat                         # assert + screenshot-diff the build in docs/
 *   npm run uat -- --update-baseline    # accept the current pixels as the new baseline
 *
 * The harness serves docs/ on an ephemeral local port, visits the overview and
 * every live module at 1440x900 and 390x844, collects facts from the rendered
 * DOM, and runs the pure assertions in assertions.mjs. A full-page screenshot
 * per page per viewport is compared with pixelmatch against a committed
 * baseline. Every assertion, pass or fail, lands in reports/uat-report.md and
 * .json with its selector, expected value, actual value, and evidence path.
 *
 * Exit code is non-zero when any assertion fails. The first run against main is
 * expected to be red: the assertions exist to see the site's rendered-output
 * defects, and this harness fixes none of them.
 */

import { access, copyFile, mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";

import { chromium } from "playwright";
import pixelmatch from "pixelmatch";
import { PNG } from "pngjs";

import { startStaticServer } from "./server.mjs";
import { discoverSite } from "./discover.mjs";
import { collectFacts, collectGlossary, collectRubric, collectSiteNav, readGlossaryTip, readRubricPersisted } from "./collect.mjs";
import { gitShortSha } from "./git.mjs";
import { renderMarkdown, truncate } from "./report.mjs";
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
  checkSiteHeader,
  checkSiteHeaderPhone,
  checkSourceLink,
  checkUnderscoreLabels,
} from "./assertions.mjs";

const ROOT = fileURLToPath(new URL("../..", import.meta.url));
const DOCS = join(ROOT, "docs");
const REPORTS = join(ROOT, "reports");
const SITE_PREFIX =
  "https://cristoslc.github.io/safe-agentic-engineering-learning-plan";
// The deployed path before the rename. Issue #21: any link still on it 404s.
const RETIRED_SITE_PREFIX = "https://cristoslc.github.io/safe-agentic-engineering";

const VIEWPORTS = [
  { name: "desktop", width: 1440, height: 900 },
  { name: "phone", width: 390, height: 844 },
];

const DIAGRAM_TIMEOUT_MS = 8_000;
const PIXEL_THRESHOLD = 0.1;
const MAX_DIFF_RATIO = 0.0005; // 0.05% of pixels

const args = process.argv.slice(2);
if (args.includes("--help")) {
  console.log("Usage: npm run uat [-- --update-baseline]");
  process.exit(0);
}
const unknownArgs = args.filter((arg) => arg !== "--update-baseline");
if (unknownArgs.length > 0) {
  console.error(`unknown argument(s): ${unknownArgs.join(" ")}`);
  console.error("Usage: npm run uat [-- --update-baseline]");
  process.exit(2);
}
const updateBaseline = args.includes("--update-baseline");

const shortError = (error) =>
  String(error?.message ?? error).split("\n")[0].slice(0, 240);

async function main() {
  const sha = gitShortSha(ROOT);
  const generatedAt = new Date().toISOString();
  // Every run artifact lives under reports/runs/<sha>/, which is gitignored.
  // A passing run must leave the working tree clean; only --update-baseline
  // writes a tracked file (reports/baselines/).
  const runDir = join(REPORTS, "runs", sha);
  await mkdir(runDir, { recursive: true });

  const site = await discoverSite(ROOT);
  const assertions = [];

  const writeEvidence = async ({ pageDef, viewport, id, check, shotRel }) => {
    const file = join(runDir, viewport.name, `${pageDef.slug}.${id}.json`);
    await mkdir(dirname(file), { recursive: true });
    const evidenceRel = relative(ROOT, file);
    await writeFile(
      file,
      `${JSON.stringify(
        {
          assertion: id,
          page: pageDef.id,
          viewport: viewport.name,
          ok: check.ok,
          selector: check.selector,
          expected: check.expected,
          actual: check.actual,
          screenshot: shotRel,
          details: check.details ?? null,
          generatedAt,
          commit: sha,
        },
        null,
        2,
      )}\n`,
    );
    return evidenceRel;
  };

  const server = await startStaticServer(DOCS);
  const browser = await chromium.launch();
  console.log(`UAT: commit ${sha} · ${site.pages.length} pages × ${VIEWPORTS.length} viewports`);
  console.log(`serving ${relative(ROOT, DOCS)}/ at ${server.base}`);

  try {
    for (const pageDef of site.pages) {
      for (const viewport of VIEWPORTS) {
        const label = `${pageDef.id} @ ${viewport.width}x${viewport.height}`;
        console.log(`  ${label}`);
        const context = await browser.newContext({
          viewport: { width: viewport.width, height: viewport.height },
          deviceScaleFactor: 1,
          colorScheme: "light",
          locale: "en-US",
        });

        const addResult = async (id, check, evidenceOverride) => {
          const evidence =
            evidenceOverride ??
            (await writeEvidence({
              pageDef,
              viewport,
              id,
              check,
              shotRel: evidenceOverride ? null : shotRel,
            }));
          assertions.push({
            id,
            page: pageDef.id,
            viewport: viewport.name,
            selector: check.selector,
            expected: check.expected,
            actual: check.actual,
            ok: check.ok,
            evidence,
            details: check.details ?? null,
          });
        };

        let shotRel = relative(
          ROOT,
          join(runDir, viewport.name, `${pageDef.slug}.png`),
        );

        try {
          const page = await context.newPage();
          await page.goto(server.base + pageDef.url, {
            waitUntil: "domcontentloaded",
            timeout: 30_000,
          });

          let diagramError = null;
          // Issue #52: rubric-kind pages have no map pane, so there is no graph
          // to wait for. Waiting would burn the timeout on every sweep.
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
          const siteNavFacts = await page.evaluate(collectSiteNav);

          const shotPath = join(runDir, viewport.name, `${pageDef.slug}.png`);
          await mkdir(dirname(shotPath), { recursive: true });
          await page.screenshot({
            path: shotPath,
            fullPage: true,
            animations: "disabled",
          });

          // Phone-only: open the site nav disclosure with one click and prove
          // the whole manifest is visible without sideways scroll. Runs after
          // the screenshot so the interaction cannot move the pixels.
          if (viewport.name === "phone") {
            let opened = null;
            let probeError = null;
            try {
              await page.locator("[data-site-nav-toggle]").click({ timeout: 3_000 });
              await page.waitForTimeout(60);
              opened = await page.evaluate(collectSiteNav);
            } catch (error) {
              probeError = shortError(error);
            }
            await addResult(
              "site-header-phone",
              checkSiteHeaderPhone(
                { closed: siteNavFacts, opened, probeError },
                pageDef.siteNavExpectation,
              ),
            );
          }

          // Issue #36: the rubric interactions are exercised after the
          // screenshot, so clicking a rung or toggling compare cannot move the
          // pixels under review. The reload proves the answer persisted.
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
                // The read below records what the reload produced; the
                // assertion reports a missing or unanswered cell.
              }
              persisted = await page.evaluate(readRubricPersisted, {
                dimensionId: rubricFacts.probe.dimensionId,
              });
            }
            await addResult(
              "rubric-interactive",
              checkRubricInteractive({ ...rubricFacts, persisted }),
            );
            await addResult("rubric-compare", checkRubricCompare(rubricFacts));
            await addResult("no-empty-rubric-cells", checkNoEmptyRubricCells(rubricFacts));
          }

          await addResult("no-literal-markup", checkLiteralMarkup(facts));          await addResult(
            "no-retired-site-links",
            checkRetiredSiteLinks(facts, RETIRED_SITE_PREFIX),
          );
          await addResult("link-color", checkLinkColor(facts));
          await addResult("anchors-resolve", checkAnchors(facts));
          await addResult("no-underscore-labels", checkUnderscoreLabels(facts));
          await addResult("main-column-height", checkMainColumn(facts));
          await addResult(
            "rail-labels-match",
            checkRailLabels(facts, pageDef.expectedRailLabels),
          );
          await addResult("filters-live", checkFilters(facts));
          await addResult(
            "diagram-rendered",
            checkDiagram(facts, { expectRendered: pageDef.expectDiagram !== false }),
          );
          // Issue #53: every module page carries the build_order strip; the
          // overview must not. The expectation is null on the overview.
          await addResult(
            "course-strip",
            checkCourseStrip(facts, pageDef.courseStripExpectation),
          );
          // Site header: one grouped nav built from the manifest, and a source
          // link that names this repository rather than the TL shell's.
          await addResult(
            "site-header",
            checkSiteHeader(siteNavFacts, pageDef.siteNavExpectation, {
              requireVisible: viewport.name === "desktop",
            }),
          );
          await addResult("source-link", checkSourceLink(siteNavFacts));
          // Issue #56: only pages carrying the per-language chart declare it.
          if (pageDef.chartExpectation) {
            await addResult(
              "dimension-chart",
              checkDimensionChart(facts, pageDef.chartExpectation),
            );
          }
          // Issue #58: only kind=language pages carry the rail scoreboard.
          if (pageDef.scoreboardExpectation) {
            await addResult(
              "rail-scoreboard",
              checkRailScoreboard(facts, pageDef.scoreboardExpectation),
            );
          }

          // Phone-only layout contract: the rail header band and transposed
          // scorecard are correct on desktop and overflow at 390px.
          if (viewport.name === "phone") {
            await addResult(
              "dimension-tables-phone",
              checkDimensionTablesPhone(facts),
            );
            if (pageDef.scoreboardExpectation) {
              await addResult(
                "rail-scoreboard-phone",
                checkRailScoreboardPhone(facts),
              );
            }
          }

          // Glossary: the term wrapping is a static fact; the tooltip is probed
          // with real hover and focus, after the screenshot so the interaction
          // cannot move the pixels under review.
          if (pageDef.glossaryExpectation) {
            const glossaryFacts = await page.evaluate(collectGlossary);
            await addResult(
              "glossary-terms",
              checkGlossary(glossaryFacts, pageDef.glossaryExpectation),
            );
            await addResult(
              "glossary-section",
              checkGlossarySection(glossaryFacts, pageDef.glossaryExpectation),
            );

            const before = await page.evaluate(readGlossaryTip);
            let hover = null;
            let focus = null;
            let probeError = null;
            try {
              const firstTerm = page.locator(".gl-term").first();
              await firstTerm.hover({ timeout: 5_000 });
              hover = await page.evaluate(readGlossaryTip);
              await page.mouse.move(2, 2);
              await firstTerm.focus({ timeout: 5_000 });
              focus = await page.evaluate(readGlossaryTip);
            } catch (error) {
              probeError = shortError(error);
            }
            await addResult(
              "glossary-tooltip",
              checkGlossaryTooltip(
                { before, hover, focus, probeError },
                pageDef.glossaryExpectation,
              ),
            );
          }

          if (pageDef.kind === "overview") {
            await addResult(
              "module-in-main-column",
              checkModuleInMain(facts, pageDef.moduleIds),
            );
            await addResult(
              "graph-status-matches-manifest",
              checkGraphStatus(facts, pageDef.graphStatus),
            );
          }

          const shotCheck = await compareBaseline({
            pageDef,
            viewport,
            shotPath,
            diagramRendered: facts.diagram.rendered,
            diagramError: facts.diagram.error,
          });
          await addResult(
            "screenshot-baseline",
            shotCheck,
            shotCheck.details?.diff ??
              shotCheck.details?.current ??
              shotRel,
          );
        } catch (error) {
          shotRel = null;
          await addResult("page-loads", {
            ok: false,
            selector: pageDef.url,
            expected: "page loads and facts can be collected",
            actual: shortError(error),
            details: { error: String(error?.stack ?? error) },
          });
        } finally {
          await context.close();
        }
      }
    }
  } finally {
    await browser.close();
    await server.close();
  }

  // Site-scope assertion: the manifest and docs/ must agree about which pages
  // exist. It has no viewport because it reads the filesystem, not a page.
  const pagesCheck = checkPages({
    filesystemPages: site.filesystemPages,
    liveModuleIds: site.liveModuleIds,
    manifestModuleIds: site.course.modules.map((module) => module.id),
  });
  const siteEvidenceFile = join(runDir, "site.every-live-module-has-a-page.json");
  await mkdir(dirname(siteEvidenceFile), { recursive: true });
  await writeFile(
    siteEvidenceFile,
    `${JSON.stringify(
      {
        assertion: "every-live-module-has-a-page",
        page: "(site)",
        viewport: "(site)",
        ok: pagesCheck.ok,
        selector: pagesCheck.selector,
        expected: pagesCheck.expected,
        actual: pagesCheck.actual,
        details: pagesCheck.details ?? null,
        generatedAt,
        commit: sha,
      },
      null,
      2,
    )}\n`,
  );
  assertions.push({
    id: "every-live-module-has-a-page",
    page: "(site)",
    viewport: "(site)",
    selector: pagesCheck.selector,
    expected: pagesCheck.expected,
    actual: pagesCheck.actual,
    ok: pagesCheck.ok,
    evidence: relative(ROOT, siteEvidenceFile),
    details: pagesCheck.details ?? null,
  });

  const failures = assertions.filter((assertion) => !assertion.ok);
  const report = {
    generatedAt,
    commit: sha,
    command: updateBaseline ? "npm run uat -- --update-baseline" : "npm run uat",
    pages: site.pages.map((page) => ({ id: page.id, url: page.url })),
    viewports: VIEWPORTS.map((viewport) => `${viewport.width}x${viewport.height}`),
    summary: {
      assertions: assertions.length,
      passed: assertions.length - failures.length,
      failed: failures.length,
    },
    assertions,
  };

  const markdown = renderMarkdown(report);
  const json = `${JSON.stringify(report, null, 2)}\n`;
  await writeFile(join(runDir, "uat-report.md"), markdown);
  await writeFile(join(runDir, "uat-report.json"), json);

  for (const failure of failures) {
    console.log(
      `FAIL ${failure.page} @ ${failure.viewport} · ${failure.id}: ${truncate(
        failure.actual,
        220,
      )}`,
    );
  }
  const reportRel = relative(ROOT, runDir);
  console.log(
    `\n${report.summary.assertions} assertions · ${report.summary.passed} passed · ${report.summary.failed} failed`,
  );
  console.log(`reports: ${reportRel}/uat-report.md, ${reportRel}/uat-report.json`);
  if (failures.length > 0) process.exitCode = 1;
}

async function compareBaseline({
  pageDef,
  viewport,
  shotPath,
  diagramRendered,
  diagramError,
}) {
  const baselineRel = `reports/baselines/${viewport.name}/${pageDef.slug}.png`;
  const baselinePath = join(ROOT, baselineRel);
  const currentRel = relative(ROOT, shotPath);
  const selector = "full-page screenshot";
  const expected = `pixel-identical to committed baseline ${baselineRel}`;

  if (updateBaseline) {
    // Issue #52: a rubric-kind page drops the map pane, so there is no diagram
    // to wait for. The guard below exists to stop a baseline being captured
    // mid-render; it must not fire on pages that never render one.
    if (!diagramRendered && pageDef.expectDiagram !== false) {
      return {
        ok: false,
        selector,
        expected: `baseline written to ${baselineRel}`,
        actual: `baseline not updated: diagram did not render (${diagramError ?? "unknown"})`,
        details: { baseline: baselineRel, current: currentRel },
      };
    }
    await mkdir(dirname(baselinePath), { recursive: true });
    await copyFile(shotPath, baselinePath);
    return {
      ok: true,
      selector,
      expected: `baseline written to ${baselineRel}`,
      actual: `baseline updated from ${currentRel}`,
      details: { baseline: baselineRel, current: currentRel },
    };
  }

  try {
    await access(baselinePath);
  } catch {
    return {
      ok: false,
      selector,
      expected,
      actual: `baseline missing: ${baselineRel}; run: npm run uat -- --update-baseline`,
      details: { baseline: baselineRel, current: currentRel },
    };
  }

  const baseline = PNG.sync.read(await readFile(baselinePath));
  const current = PNG.sync.read(await readFile(shotPath));
  if (baseline.width !== current.width || baseline.height !== current.height) {
    return {
      ok: false,
      selector,
      expected,
      actual: `image size changed: baseline ${baseline.width}x${baseline.height}, current ${current.width}x${current.height}`,
      details: {
        baseline: baselineRel,
        current: currentRel,
        baselineSize: { width: baseline.width, height: baseline.height },
        currentSize: { width: current.width, height: current.height },
      },
    };
  }

  const diff = new PNG({ width: baseline.width, height: baseline.height });
  const diffPixels = pixelmatch(
    baseline.data,
    current.data,
    diff.data,
    baseline.width,
    baseline.height,
    { threshold: PIXEL_THRESHOLD },
  );
  const ratio = diffPixels / (baseline.width * baseline.height);
  const ok = ratio <= MAX_DIFF_RATIO;
  let diffRel = null;
  if (!ok) {
    diffRel = join(dirname(currentRel), `${pageDef.slug}.diff.png`);
    await writeFile(join(ROOT, diffRel), PNG.sync.write(diff));
  }
  return {
    ok,
    selector,
    expected,
    actual: `diffPixels=${diffPixels} ratio=${(ratio * 100).toFixed(4)}% (allowed ${(
      MAX_DIFF_RATIO * 100
    ).toFixed(3)}%)`,
    details: {
      baseline: baselineRel,
      current: currentRel,
      diff: diffRel,
      diffPixels,
      ratio,
      pixelThreshold: PIXEL_THRESHOLD,
      maxDiffRatio: MAX_DIFF_RATIO,
    },
  };
}

await main();
