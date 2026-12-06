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

import { execFileSync } from "node:child_process";
import { access, copyFile, mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";

import { chromium } from "playwright";
import pixelmatch from "pixelmatch";
import { PNG } from "pngjs";

import { startStaticServer } from "./server.mjs";
import { discoverSite } from "./discover.mjs";
import { collectFacts } from "./collect.mjs";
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
  checkRetiredSiteLinks,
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

function gitShortSha() {
  try {
    return execFileSync("git", ["rev-parse", "--short", "HEAD"], {
      cwd: ROOT,
      encoding: "utf8",
    }).trim();
  } catch {
    return "unknown";
  }
}

const shortError = (error) =>
  String(error?.message ?? error).split("\n")[0].slice(0, 240);

const truncate = (value, max) => {
  const text = String(value ?? "");
  return text.length <= max ? text : `${text.slice(0, max - 1)}…`;
};

const mdCell = (value) =>
  truncate(value, 400).replace(/\|/g, "\\|").replace(/\r?\n/g, " ");

async function main() {
  const sha = gitShortSha();
  const generatedAt = new Date().toISOString();
  const runDir = join(REPORTS, "artifacts", sha);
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

          const shotPath = join(runDir, viewport.name, `${pageDef.slug}.png`);
          await mkdir(dirname(shotPath), { recursive: true });
          await page.screenshot({
            path: shotPath,
            fullPage: true,
            animations: "disabled",
          });

          await addResult("no-literal-markup", checkLiteralMarkup(facts));
          await addResult(
            "no-retired-site-links",
            checkRetiredSiteLinks(facts, RETIRED_SITE_PREFIX),
          );
          await addResult("anchors-resolve", checkAnchors(facts));
          await addResult("no-underscore-labels", checkUnderscoreLabels(facts));
          await addResult("main-column-height", checkMainColumn(facts));
          await addResult(
            "rail-labels-match",
            checkRailLabels(facts, pageDef.expectedRailLabels),
          );
          await addResult("filters-live", checkFilters(facts));
          await addResult("diagram-rendered", checkDiagram(facts));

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

  await mkdir(REPORTS, { recursive: true });
  const markdown = renderMarkdown(report);
  const json = `${JSON.stringify(report, null, 2)}\n`;
  await writeFile(join(REPORTS, "uat-report.md"), markdown);
  await writeFile(join(REPORTS, "uat-report.json"), json);
  await writeFile(join(REPORTS, `uat-report-${sha}.md`), markdown);
  await writeFile(join(REPORTS, `uat-report-${sha}.json`), json);

  for (const failure of failures) {
    console.log(
      `FAIL ${failure.page} @ ${failure.viewport} · ${failure.id}: ${truncate(
        failure.actual,
        220,
      )}`,
    );
  }
  console.log(
    `\n${report.summary.assertions} assertions · ${report.summary.passed} passed · ${report.summary.failed} failed`,
  );
  console.log(`reports: reports/uat-report.md, reports/uat-report.json, reports/uat-report-${sha}.md`);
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
    if (!diagramRendered) {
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

function renderMarkdown(report) {
  const lines = [
    "# UAT report",
    "",
    `_Generated ${report.generatedAt} by \`${report.command}\` against commit \`${report.commit}\`._`,
    "",
    `Pages: ${report.pages.length} (${report.pages
      .map((page) => `\`${page.id}\``)
      .join(", ")}) · viewports: ${report.viewports
      .map((viewport) => `\`${viewport}\``)
      .join(", ")} · assertions: ${report.summary.assertions} · failed: ${report.summary.failed}`,
    "",
    "Evidence paths are relative to the repository root. Each assertion's JSON file carries the",
    "full selector, expected value, actual value, and collected details.",
    "",
  ];

  const header = [
    "| assertion | page | viewport | selector | expected | actual | evidence |",
    "| --- | --- | --- | --- | --- | --- | --- |",
  ];
  const row = (assertion) =>
    `| \`${assertion.id}\` | ${mdCell(assertion.page)} | ${mdCell(
      assertion.viewport,
    )} | \`${mdCell(assertion.selector)}\` | ${mdCell(assertion.expected)} | ${mdCell(
      assertion.actual,
    )} | \`${assertion.evidence}\` |`;

  const failures = report.assertions.filter((assertion) => !assertion.ok);
  lines.push("## Failures", "");
  if (failures.length === 0) {
    lines.push("None.", "");
  } else {
    lines.push(...header, ...failures.map(row), "");
  }

  lines.push("## Every assertion", "", ...header, ...report.assertions.map(row), "");
  return `${lines.join("\n")}\n`;
}

await main();
