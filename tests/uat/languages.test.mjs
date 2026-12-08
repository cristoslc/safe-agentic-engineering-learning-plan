// Language-track plumbing.
//
// A new language track is possible only when three places agree: the module
// schema accepts its per-dimension key, the renderer knows its id and display
// name, and the harness knows its label. These keys land before their content
// and manifest entries, so these tests pin the agreement without adding pages.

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

// Every language the plumbing must accept. The display name is the contract:
// the renderer and the chart label use it verbatim.
const LANGUAGES = [
  { key: "kotlin", label: "Kotlin" },
  { key: "react", label: "React" },
  { key: "cue", label: "CUE" },
  { key: "svelte", label: "Svelte" },
  { key: "vue", label: "Vue" },
];

const readJson = async (name) =>
  JSON.parse(await readFile(join(ROOT, name), "utf8"));

// The renderer has no test harness of its own, so read its registry by
// importing it. Importing is safe: render.py guards main() behind __main__.
let registryCache;
const rendererRegistry = () => {
  if (registryCache) return registryCache;
  const script = [
    "import json, sys",
    "sys.path.insert(0, 'scripts')",
    "import render",
    "print(json.dumps({'tracks': render.TRACKS, 'notes': render.NOTES_LANGS}))",
  ].join("\n");
  try {
    registryCache = JSON.parse(
      execFileSync(PYTHON, ["-c", script], { cwd: ROOT, encoding: "utf8" }),
    );
  } catch (error) {
    assert.fail(
      `cannot read the renderer's language registry; bootstrap the venv (README): ${error.message}`,
    );
  }
  return registryCache;
};

for (const { key, label } of LANGUAGES) {
  test(`module schema declares ${key} as a per-dimension language key`, async () => {    const schema = await readJson("module.schema.json");
    // Both dimension copies are closed objects, so a language the schema does
    // not name is rejected data, not a silently ignored field.
    const places = {
      "properties.dimensions.items": schema.properties?.dimensions?.items,
      "$defs.dimensionList.items": schema.$defs?.dimensionList?.items,
    };
    for (const [where, node] of Object.entries(places)) {
      assert.equal(node?.additionalProperties, false, `${where} is not a closed object`);
      assert.ok(
        node?.properties?.[key],
        `${where} does not declare "${key}": a ${key} dimension note is invalid data`,
      );
    }
  });

  test(`renderer knows ${key} in TRACKS and NOTES_LANGS`, () => {
    const registry = rendererRegistry();
    assert.deepEqual(
      registry.tracks.find(([id]) => id === key),
      [key, key, label],
      `TRACKS must carry ["${key}", "${key}", "${label}"]`,
    );
    assert.deepEqual(
      registry.notes.find(([id]) => id === key),
      [key, label],
      `NOTES_LANGS must carry ["${key}", "${label}"]`,
    );
  });

  test(`harness orders, labels and maps a ${key} track`, () => {
    assert.ok(TRACK_ORDER.includes(key), `TRACK_ORDER does not include "${key}"`);
    assert.equal(CHART_LANGUAGE_LABELS[key], label);
    assert.equal(rubricTrackKey(label), key);
  });
}

// The CUE track was removed from main (4999a13). Its schema key has to go the
// way it came: the closed dimension objects must reject a `cue` note again,
// while the Vue key that replaced it keeps validating. This is the red-first
// form for a removal: red on the tree that still accepts cue, green after.
test("module schema rejects a cue dimension note and still accepts vue", () => {
  const script = [
    "import json",
    "from jsonschema import Draft202012Validator",
    "schema = json.load(open('module.schema.json'))",
    "targets = {",
    "  'properties.dimensions.items': schema['properties']['dimensions']['items'],",
    "  '$defs.dimensionList.items': schema['$defs']['dimensionList']['items'],",
    "}",
    "notes = {",
    "  'cue': {'name': 'Totality', 'question': 'Does it hold?', 'cue': 'A CUE note.'},",
    "  'vue': {'name': 'Totality', 'question': 'Does it hold?', 'vue': 'A Vue note.'},",
    "}",
    "out = {}",
    "for kind, note in notes.items():",
    "    out[kind] = {}",
    "    for where, subschema in targets.items():",
    "        validator = Draft202012Validator(subschema)",
    "        out[kind][where] = [error.message for error in validator.iter_errors(note)]",
    "print(json.dumps(out))",
  ].join("\n");
  let result;
  try {
    result = JSON.parse(
      execFileSync(PYTHON, ["-c", script], { cwd: ROOT, encoding: "utf8" }),
    );
  } catch (error) {
    assert.fail(
      `cannot validate the module schema; bootstrap the venv (README): ${error.message}`,
    );
  }
  for (const where of [
    "properties.dimensions.items",
    "$defs.dimensionList.items",
  ]) {
    assert.ok(
      result.cue[where].length > 0,
      `${where} still accepts a cue dimension note; the CUE key must be removed`,
    );
    assert.equal(
      result.vue[where].length,
      0,
      `${where} must keep accepting a vue dimension note: ${result.vue[where].join("; ")}`,
    );
  }
});
