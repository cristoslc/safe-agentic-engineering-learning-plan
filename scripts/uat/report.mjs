// Shared markdown writer for the UAT sweeps.
//
// Both `npm run uat` (local build) and `npm run live-smoke` (deployed site)
// produce the same report shape: a summary line, a failures table, and the
// full assertion table. Keeping the writer here means the two commands cannot
// drift in how a failure is described.

export function truncate(value, max) {
  const text = String(value ?? "");
  return text.length <= max ? text : `${text.slice(0, max - 1)}…`;
}

export const mdCell = (value) =>
  truncate(value, 400).replace(/\|/g, "\\|").replace(/\r?\n/g, " ");

export function renderMarkdown(report, { title = "UAT report" } = {}) {
  const lines = [
    `# ${title}`,
    "",
    `_Generated ${report.generatedAt} by \`${report.command}\` against commit \`${report.commit}\`._`,
    "",
  ];
  if (report.target) {
    lines.push(`Target: \`${report.target}\`.`, "");
  }
  lines.push(
    `Pages: ${report.pages.length} (${report.pages
      .map((page) => `\`${page.id}\``)
      .join(", ")}) · viewports: ${report.viewports
      .map((viewport) => `\`${viewport}\``)
      .join(", ")} · assertions: ${report.summary.assertions} · failed: ${report.summary.failed}`,
    "",
    "Evidence paths are relative to the repository root. Each assertion's JSON file carries the",
    "full selector, expected value, actual value, and collected details.",
    "",
  );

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
