// Page discovery and declared-label expectations.
//
// Pages come from course.json (the overview plus every live module) and the
// filesystem (every docs/**/index.html, used to catch orphans). Nothing is
// hardcoded: adding a live module to the manifest adds a page to the sweep.

import { readFile, readdir } from "node:fs/promises";
import { join, relative, sep } from "node:path";

import { SITE_NAV_ARIA_LABEL } from "./assertions.mjs";

/** Every index.html under docs/, as a served URL path ("/", "/rust/"). */
export async function walkIndexPages(docsDir) {
  const pages = [];
  const walk = async (dir) => {
    const entries = await readdir(dir, { withFileTypes: true });
    for (const entry of entries) {
      const full = join(dir, entry.name);
      if (entry.isDirectory()) {
        await walk(full);
      } else if (entry.isFile() && entry.name === "index.html") {
        const rel = relative(docsDir, full).split(sep).join("/");
        pages.push(rel === "index.html" ? "/" : `/${rel.slice(0, -"index.html".length)}`);
      }
    }
  };
  await walk(docsDir);
  return pages.sort();
}

const itemProperties = (schema, ...path) => {
  let node = schema;
  for (const key of path) node = node?.[key];
  return node ?? {};
};

/**
 * The declared label for a module (overview rail) or a capability (module-page
 * rail): a `short_label` when the schema actually declares that field,
 * otherwise the declared title. Reading a field the schema does not allow
 * would let an invalid manifest change expectations silently.
 */
export function declaredLabel(entry, { shortLabelDeclared }) {
  if (shortLabelDeclared && typeof entry?.short_label === "string" && entry.short_label) {
    return entry.short_label;
  }
  // Capabilities declare `title`; dimensions declare `name`.
  return entry?.title ?? entry?.name;
}

/**
 * The rail on a module page is generated from `graph.steps`. Each step names a
 * capability or a dimension, and the renderer prints that entity's declared
 * `short_label`. Resolve the same way the renderer does so a renamed entity or
 * a drifted step fails the harness instead of silently changing expectations.
 */
export function moduleRailLabels(module, { shortLabelDeclared }) {
  const capabilities = new Map((module.capabilities ?? []).map((c) => [c.id, c]));
  const dimensions = new Map(
    (module.dimensions ?? []).filter((d) => d.id).map((d) => [d.id, d]),
  );
  const steps = module.graph?.steps;
  if (!Array.isArray(steps) || steps.length === 0) {
    throw new Error(`module ${module.id}: graph.steps is missing or empty`);
  }
  return steps.map((step) => {
    const byKind = step.kind === "dimension" ? dimensions : capabilities;
    const entity = byKind.get(step.id);
    if (!entity) {
      throw new Error(
        `module ${module.id}: graph step ${step.kind}:${step.id} resolves to no declared entity`,
      );
    }
    const label = declaredLabel(entity, { shortLabelDeclared });
    if (!label) {
      throw new Error(
        `module ${module.id}: graph step ${step.kind}:${step.id} has no short_label or title`,
      );
    }
    return label;
  });
}

// The renderer's fixed track order and display names (scripts/render.py TRACKS).
// Unknown future tracks are appended so a new language adds a row instead of
// silently dropping out of the sweep.
export const TRACK_ORDER = [
  "rust",
  "csharp",
  "typescript",
  "filemaker-adk",
  "truss",
  "python",
  "ruby",
  "kotlin",
  "react",
  "svelte",
  "vue",
];
export const CHART_LANGUAGE_LABELS = {
  rust: "Rust",
  csharp: "Csharp",
  typescript: "Typescript",
  filemaker: "Filemaker",
  truss: "Truss",
  python: "Python",
  ruby: "Ruby",
  kotlin: "Kotlin",
  react: "React",
  svelte: "Svelte",
  vue: "Vue",
};
const SCORE_KEYS = ["totality", "locality", "testability", "readability", "blast_radius"];

const claimScores = (entry) => {
  if (!entry?.scores) return null;
  if (!SCORE_KEYS.every((key) => typeof entry.scores[key] === "number")) return null;
  return SCORE_KEYS.map((key) => entry.scores[key]);
};

/** Issue #56: dimensions are columns, one row per language that has notes. */
export function chartExpectation(module) {
  const languageKeys = (capability) => {
    const keys = new Set();
    for (const dimension of capability.dimensions) {
      for (const [key, value] of Object.entries(dimension)) {
        if (key === "id" || key === "name" || key === "question") continue;
        if (typeof value === "string" && value.trim()) keys.add(key);
      }
    }
    return [...keys];
  };
  // A single-language dimension table (a track's scorecard) stays a track
  // table. Only the multi-language chart pivots to dimensions-as-columns.
  const capability = (module.capabilities ?? []).find(
    (candidate) =>
      Array.isArray(candidate.dimensions) &&
      candidate.dimensions.length > 0 &&
      languageKeys(candidate).length >= 2,
  );
  if (!capability) return null;
  const dimensions = capability.dimensions.map((dimension) => dimension.name);
  const languages = languageKeys(capability);
  return {
    dimensions,
    languages: [...languages].map((key) => ({
      key,
      label: CHART_LANGUAGE_LABELS[key] ?? key,
    })),
  };
}

/** Issue #58: fixed track order, statuses, and claim scores for the rail. */export function scoreboardExpectation(course, modules, ownEntry) {
  const trackEntries = course.modules.filter(
    (entry) => modules[entry.id]?.kind === "language",
  );
  const known = TRACK_ORDER.map((id) => trackEntries.find((entry) => entry.id === id)).filter(
    Boolean,
  );
  const rest = trackEntries.filter((entry) => !TRACK_ORDER.includes(entry.id));
  const ordered = [...known, ...rest];
  const tracks = ordered.map((entry) => ({
    id: entry.id,
    title: entry.title,
    status: entry.status,
    scores: claimScores(entry),
  }));
  return {
    own: {
      id: ownEntry.id,
      title: ownEntry.title,
      scores: claimScores(ownEntry),
    },
    tracks,
  };
}

/**
 * The glossary a module page must render, resolved per capability box.
 *
 * The operator's correction scopes "first occurrence" to each numbered box on
 * the page, so the expectation is the set of (box, term) pairs whose term
 * appears in that box's prose. The field list mirrors the box prose the
 * renderer weaves: situation, changes, agentic, ready, practice. A term that
 * appears in none of the boxes is a data defect the renderer already fails on,
 * and the harness reports it as an unwrapped declaration.
 */
export const GLOSSARY_BOX_FIELDS = ["situation", "changes", "agentic", "ready", "practice"];

/** Whole-word, case-sensitive, the same rule the renderer matches with. */
export function glossaryTermMatches(text, term) {
  const escaped = String(term ?? "").replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  if (!escaped) return false;
  return new RegExp(`(?<![A-Za-z0-9_])${escaped}(?![A-Za-z0-9_])`).test(String(text ?? ""));
}

export function glossaryExpectation(module) {
  const entries = Array.isArray(module.glossary) ? module.glossary : [];
  const terms = entries.map((entry) => ({
    term: entry.term,
    definition: entry.definition,
  }));
  const boxes = (module.capabilities ?? []).map((capability, index) => {
    const text = GLOSSARY_BOX_FIELDS.map((key) => capability[key] ?? "").join("\n");
    return {
      id: `capability-${index + 1}`,
      capability: capability.id,
      terms: terms
        .filter((entry) => glossaryTermMatches(text, entry.term))
        .map((entry) => entry.term),
    };
  });
  return { terms, boxes };
}

/**
 * Issue #53: the course strip is reading order from build_order, not an edge
 * list. A planned neighbor points at its overview card and carries a badge; it
 * never points at a page that does not exist.
 */
export function stripExpectation(course, module) {
  const order = course.build_order ?? [];
  if (!order.includes(module.id)) return null;
  const manifest = new Map(course.modules.map((entry) => [entry.id, entry]));
  const neighbor = (index) => {
    const id = order[index];
    if (!id) return null;
    const entry = manifest.get(id);
    if (!entry) {
      throw new Error(`build_order names ${id}, which is not a declared module`);
    }
    return { id, title: entry.title, status: entry.status };
  };
  const position = order.indexOf(module.id);
  return {
    pagePath: `/${module.id}/`,
    prev: neighbor(position - 1),
    next: neighbor(position + 1),
  };
}

/**
 * The site header contract: every live module must be one link away from every
 * page. The expected set comes from course.json, ordered by build_order, so a
 * track added to the manifest reaches the header without a harness edit.
 */
export function siteNavExpectation(course, currentId = null) {
  const live = course.modules.filter((entry) => entry.status === "live");
  const byId = new Map(live.map((entry) => [entry.id, entry]));
  const ordered = (course.build_order ?? []).filter((id) => byId.has(id));
  const rest = live.map((entry) => entry.id).filter((id) => !ordered.includes(id));
  return {
    pagePath: currentId ? `/${currentId}/` : "/",
    currentId,
    ariaLabel: SITE_NAV_ARIA_LABEL,
    modules: [...ordered, ...rest].map((id) => ({
      id,
      title: byId.get(id).title,
    })),
  };
}

export async function discoverSite(root) {
  const course = JSON.parse(await readFile(join(root, "course.json"), "utf8"));
  const courseSchema = JSON.parse(await readFile(join(root, "course.schema.json"), "utf8"));
  const moduleSchema = JSON.parse(await readFile(join(root, "module.schema.json"), "utf8"));

  const docsDir = join(root, "docs");
  const filesystemPages = await walkIndexPages(docsDir);

  const live = course.modules.filter((module) => module.status === "live");
  const modules = {};
  for (const entry of live) {
    const file = join(root, "modules", `${entry.id}.json`);
    modules[entry.id] = JSON.parse(await readFile(file, "utf8"));
  }

  const courseShortLabelDeclared = Boolean(
    itemProperties(courseSchema, "properties", "modules", "items", "properties").short_label,
  );
  const moduleShortLabelDeclared = Boolean(
    itemProperties(moduleSchema, "properties", "capabilities", "items", "properties")
      .short_label,
  );

  const overviewLabels = course.modules.map((entry) =>
    declaredLabel(entry, { shortLabelDeclared: courseShortLabelDeclared }),
  );

  const pages = [
    {
      id: "overview",
      slug: "overview",
      kind: "overview",
      url: "/",
      file: join(docsDir, "index.html"),
      title: course.title,
      expectedRailLabels: overviewLabels,
      graphStatus: course.modules.map((entry, index) => ({
        label: overviewLabels[index],
        status: entry.status,
      })),
      moduleIds: course.modules.map((entry) => entry.id),
      rubric: false,
      rubricExpectation: [],
      chartExpectation: null,
      scoreboardExpectation: null,
      glossaryExpectation: null,
      courseStripExpectation: null,
      siteNavExpectation: siteNavExpectation(course, null),
      expectDiagram: true,
      expectRail: true,
    },
    ...live.map((entry) => {
      const module = modules[entry.id];
      // Only the rubric-kind module renders the interactive self-assessment.
      // Language tracks carry abridged scales (the rungs that language
      // occupies), so a scale-bearing language page is not a quiz and must not
      // be asserted as one.
      const scaledDimensions = (module.dimensions ?? []).filter(
        (dimension) => Array.isArray(dimension.scale) && dimension.scale.length > 0,
      );
      const isRubric = module.kind === "rubric" && scaledDimensions.length > 0;
      return {
        id: entry.id,
        slug: entry.id,
        kind: "module",
        url: `/${entry.id}/`,
        file: join(docsDir, entry.id, "index.html"),
        title: module.title,
        // Issue #52: rubric-kind pages drop the map pane, so they carry
        // neither a capability graph nor rail labels. Every other page keeps
        // both. This mirrors the rubric sweep's kind gate.
        expectedRailLabels: isRubric
          ? []
          : moduleRailLabels(module, {
              shortLabelDeclared: moduleShortLabelDeclared,
            }),
        graphStatus: [],
        moduleIds: [],
        moduleKind: module.kind,
        expectDiagram: !isRubric,
        expectRail: !isRubric,
        chartExpectation: chartExpectation(module),
        scoreboardExpectation:
          module.kind === "language"
            ? scoreboardExpectation(course, modules, entry)
            : null,
        glossaryExpectation: glossaryExpectation(module),
        courseStripExpectation: stripExpectation(course, module),
        siteNavExpectation: siteNavExpectation(course, entry.id),
        rubric: isRubric,
        rubricExpectation: scaledDimensions.map((dimension) => ({
          id: dimension.id,
          name: dimension.name,
          rungs: dimension.scale.map((rung) => String(rung.score)),
          labels: Object.fromEntries(
            dimension.scale.map((rung) => [String(rung.score), rung.label]),
          ),
        })),
      };
    }),
  ];

  return {
    course,
    modules,
    pages,
    filesystemPages,
    liveModuleIds: live.map((entry) => entry.id),
  };
}
