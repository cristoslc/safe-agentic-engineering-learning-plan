// Documentation lists must track the manifest.
//
// README.md and AGENTS.md name the course's tracks by hand, so those lists drift
// whenever a track lands in course.json. These tests derive the expected set
// from the data (course.json) and the schema, then fail when a live track or a
// language key is missing from a list, instead of trusting the prose.

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("../../", import.meta.url));

const read = (name) => readFile(join(ROOT, name), "utf8");
const readJson = async (name) => JSON.parse(await read(name));

// Prose is not always the manifest title: the Ruby on Rails track reads "Ruby"
// in the README and FileMaker ADK reads "FileMaker/ADK". Every other track uses
// its title minus " Track". Slashes and case are normalized before comparing.
const DOC_LABELS = {
  "filemaker-adk": "FileMaker/ADK",
  ruby: "Ruby",
};

const normalize = (label) =>
  label.toLowerCase().replace(/\//g, " ").replace(/\s+/g, " ").trim();

const docLabel = (module) =>
  DOC_LABELS[module.id] ?? module.title.replace(/\s+Track$/, "").trim();

// The live language tracks, in build order, exactly as the manifest declares
// them. README and AGENTS are checked against this, never against each other.
const liveTracks = async () => {
  const course = await readJson("course.json");
  const byId = new Map(course.modules.map((module) => [module.id, module]));
  return course.build_order
    .map((id) => byId.get(id))
    .filter((module) => module?.kind === "language" && module.status === "live")
    .map(docLabel);
};

const setDiff = (expected, actual, label) => {
  const expectedSet = new Set(expected);
  const actualSet = new Set(actual);
  const missing = [...expectedSet].filter((item) => !actualSet.has(item));
  const extra = [...actualSet].filter((item) => !expectedSet.has(item));
  assert.deepEqual(
    { missing, extra },
    { missing: [], extra: [] },
    `${label} disagrees with course.json (missing: ${missing.join(", ") || "none"}; extra: ${extra.join(", ") || "none"})`,
  );
};

// A bulleted list introduced by a bold marker: `**Language tracks** — a, b, c`.
// Continuation lines of the same bullet are indented, so they are joined before
// the list is read.
const markedList = (text, marker) => {
  const lines = text.split("\n");
  const start = lines.findIndex((candidate) => candidate.includes(marker));
  assert.ok(start >= 0, `no line contains "${marker}"`);
  const block = [lines[start]];
  for (const line of lines.slice(start + 1)) {
    if (!line.startsWith("  ") || line.trim() === "") break;
    block.push(line.trim());
  }
  return block
    .join(" ")
    .replace(/\s+/g, " ")
    .split(marker)[1]
    .split(" — ")
    .map((segment) => segment.trim())
    .filter(Boolean)[0]
    .replace(/\.$/, "")
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean);
};

test("README language-track list names every live track", async () => {
  const readme = await read("README.md");
  const listed = markedList(readme, "**Language tracks**").map(normalize);
  const expected = (await liveTracks()).map(normalize);
  setDiff(expected, listed, "README.md **Language tracks**");
});

test("README build order names every live track in course order", async () => {
  const readme = await read("README.md");
  const section = readme.split("## Build order")[1]?.split("\n## ")[0];
  assert.ok(section, "README.md has no `## Build order` section");
  const chain = section
    .replace(/\s+/g, " ")
    .split("Per the course author:")[1]
    .split(".")[0]
    .split("→")
    .map((token) => token.trim())
    .filter(Boolean);
  const expected = (await liveTracks()).map(normalize);
  const expectedSet = new Set(expected);
  const listed = chain.map(normalize).filter((token) => expectedSet.has(token));
  assert.deepEqual(
    listed,
    expected,
    `README.md build order lists the live tracks as [${listed.join(", ")}]; course.json build_order says [${expected.join(", ")}]`,
  );
});

test("README and AGENTS per-language key lists match the schema", async () => {
  // The dimension object carries five shared fields; every other property is a
  // language key whose value is that language's note for the dimension.
  const shared = new Set([
    "id",
    "name",
    "short_label",
    "question",
    "responds_to",
    "scale",
  ]);
  const schema = await readJson("module.schema.json");
  const expected = Object.keys(schema.$defs.dimensionList.items.properties)
    .filter((key) => !shared.has(key))
    .sort();

  const readme = await read("README.md");
  const readmeKeys = readme
    .split("`$defs/dimensionList`:")[1]
    .split(".")[0]
    .replace(/\s+/g, " ")
    .split(",")
    .map((key) => key.trim())
    .filter(Boolean)
    .sort();

  const agents = await read("AGENTS.md");
  const agentsKeys = agents
    .split("per-language keys are fixed:")[1]
    .split("The same key set")[0]
    .replace(/\s+/g, " ")
    .trim()
    .replace(/\.$/, "")
    .split(",")
    .map((key) => key.trim())
    .filter(Boolean)
    .sort();

  assert.deepEqual(readmeKeys, expected, "README.md per-language key list");
  assert.deepEqual(agentsKeys, expected, "AGENTS.md per-language key list");
});
