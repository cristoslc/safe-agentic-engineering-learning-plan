// Language-track plumbing.
//
// A new language track is possible only when three places agree: the module
// schema accepts its per-dimension key, the renderer knows its id and display
// name, and the harness knows its label. Kotlin's key lands before its content
// and manifest entry, so these tests pin the agreement without adding a page.

import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { rubricTrackKey } from "../../scripts/uat/assertions.mjs";
import {
  CHART_LANGUAGE_LABELS,
  TRACK_ORDER,
} from "../../scripts/uat/discover.mjs";

const ROOT = fileURLToPath(new URL("../../", import.meta.url));
const PYTHON = join(ROOT, ".venv", "bin", "python");
const KEY = "kotlin";
const LABEL = "Kotlin";

const readJson = async (name) =>
  JSON.parse(await readFile(join(ROOT, name), "utf8"));

// The renderer has no test harness of its own, so read its registry by
// importing it. Importing is safe: render.py guards main() behind __main__.
const rendererRegistry = () => {
  const script = [
    "import json, sys",
    "sys.path.insert(0, 'scripts')",
    "import render",
    "print(json.dumps({'tracks': render.TRACKS, 'notes': render.NOTES_LANGS}))",
  ].join("\n");
  try {
    return JSON.parse(
      execFileSync(PYTHON, ["-c", script], { cwd: ROOT, encoding: "utf8" }),
    );
  } catch (error) {
    assert.fail(
      `cannot read the renderer's language registry; bootstrap the venv (README): ${error.message}`,
    );
  }
};

test("module schema declares kotlin as a per-dimension language key", async () => {
  const schema = await readJson("module.schema.json");
  // Both dimension copies are closed objects, so a language the schema does
  // not name is rejected data, not a silently ignored field.
  const places = {
    "properties.dimensions.items": schema.properties?.dimensions?.items,
    "$defs.dimensionList.items": schema.$defs?.dimensionList?.items,
  };
  for (const [where, node] of Object.entries(places)) {
    assert.equal(node?.additionalProperties, false, `${where} is not a closed object`);
    assert.ok(
      node?.properties?.[KEY],
      `${where} does not declare "${KEY}": a ${KEY} dimension note is invalid data`,
    );
  }
});

test("renderer knows kotlin in TRACKS and NOTES_LANGS", () => {
  const registry = rendererRegistry();
  assert.deepEqual(
    registry.tracks.find(([id]) => id === KEY),
    [KEY, KEY, LABEL],
    `TRACKS must carry ["${KEY}", "${KEY}", "${LABEL}"]`,
  );
  assert.deepEqual(
    registry.notes.find(([id]) => id === KEY),
    [KEY, LABEL],
    `NOTES_LANGS must carry ["${KEY}", "${LABEL}"]`,
  );
});

test("harness orders, labels and maps a kotlin track", () => {
  assert.ok(TRACK_ORDER.includes(KEY), `TRACK_ORDER does not include "${KEY}"`);
  assert.equal(CHART_LANGUAGE_LABELS[KEY], LABEL);
  assert.equal(rubricTrackKey(LABEL), KEY);
});
