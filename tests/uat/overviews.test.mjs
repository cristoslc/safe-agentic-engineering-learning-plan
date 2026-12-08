// A module overview must open with a complete sentence.
//
// Thirteen module overviews opened with the verbless fragment "This module
// inside the course." No humanizer rule covers a sentence without a verb, so
// the fragment survived eight prose passes. This test names the fragment per
// module, so a copy-paste opener cannot return unnoticed.

import { test } from "node:test";
import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("../../", import.meta.url));

const FRAGMENT = "This module inside the course.";

// Every module file, not only the live ones: a planned track carries an
// overview too and must not reopen with the fragment either.
const overviews = async () => {
  const files = (await readdir(join(ROOT, "modules"))).filter(
    (name) => name.endsWith(".json") && !name.endsWith(".schema.json"),
  );
  const entries = await Promise.all(
    files.map(async (name) => {
      const module = JSON.parse(await readFile(join(ROOT, "modules", name), "utf8"));
      return { id: module.id, overview: String(module.overview ?? "") };
    }),
  );
  return entries.sort((a, b) => a.id.localeCompare(b.id));
};

test("no module overview opens with the verbless 'This module inside the course.' fragment", async () => {
  const offenders = (await overviews())
    .filter((module) => module.overview.startsWith(FRAGMENT))
    .map((module) => module.id);

  assert.deepEqual(
    offenders,
    [],
    `${offenders.length} module overview(s) still open with the fragment: ${offenders.join(", ")}`,
  );
});
