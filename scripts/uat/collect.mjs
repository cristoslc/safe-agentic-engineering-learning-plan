// Browser-side fact collection for the UAT harness.
//
// This function is passed to page.evaluate(), so it must be self-contained:
// no imports, no Node APIs. It only gathers facts; every pass/fail decision is
// made by the pure functions in assertions.mjs.
//
// `sitePrefix` is the deployed Pages URL without a trailing slash. Anchors that
// point at it (the renderer emits self-references) are resolved against the
// local build under review, not fetched from the public site.

export async function collectFacts({ moduleIds = [], sitePrefix = "" } = {}) {
  const normalize = (value) => String(value ?? "").replace(/\s+/g, " ").trim();

  const main = document.querySelector("main.content-pane");
  const capabilities = document.getElementById("capabilities");
  const aside = document.querySelector("aside.map-pane");
  const graph = document.getElementById("capability-graph");
  const svg = graph ? graph.querySelector("svg") : null;

  // --- Main column geometry -------------------------------------------------
  // The overview's #capabilities mount point is intentionally empty now: the
  // module cards moved into #module-list inside main.content-pane. Measure the
  // cards that actually render in main, not a mount point that may be a shell
  // for a future app.
  let contentHeight = null;
  let firstCardTop = null;
  let firstCardHeight = null;
  let firstCardText = null;
  let fold = null;
  let cardCount = 0;
  if (main) {
    const rect = main.getBoundingClientRect();
    const children = [...main.children];
    const bottom = children.length
      ? Math.max(...children.map((child) => child.getBoundingClientRect().bottom))
      : rect.top;
    contentHeight = Math.round(bottom - rect.top);
    fold = Math.round(rect.top + window.innerHeight);
    const cards = [...main.querySelectorAll(".capability")];
    cardCount = cards.length;
    const firstCard = cards[0] ?? null;
    if (firstCard) {
      const cardRect = firstCard.getBoundingClientRect();
      firstCardTop = Math.round(cardRect.top);
      firstCardHeight = Math.round(cardRect.height);
      firstCardText = normalize(firstCard.textContent).slice(0, 120);
    }
  }

  // --- Module cards: main column vs rail ------------------------------------
  const modules = moduleIds.map((id) => {
    const el = document.getElementById(`module-${id}`);
    return {
      id,
      inMain: Boolean(el && main && main.contains(el)),
      inAside: Boolean(el && aside && aside.contains(el)),
    };
  });

  // --- Course strip (module pages) -----------------------------------------
  // Issue #53: reading order from course.json build_order, rendered as a
  // three-slot row (previous | course overview | next). A missing neighbor is
  // an empty placeholder; a planned neighbor is an anchor to its overview card
  // carrying a Planned badge. Read the slots by position so the assertion can
  // compare them to build_order without trusting a class rename.
  const stripEls = [...document.querySelectorAll("nav.course-strip")];
  const stripEl = stripEls[0] ?? null;
  const stripChild = (el) => {
    if (!el) return null;
    const clone = el.cloneNode(true);
    for (const badge of clone.querySelectorAll(".planned-badge")) badge.remove();
    const anchor = el.matches("a[href]") ? el : null;
    return {
      tag: el.tagName.toLowerCase(),
      className: typeof el.className === "string" ? el.className : "",
      href: anchor?.getAttribute("href") ?? null,
      label: normalize(clone.textContent).replace(/[←→]/g, "").trim(),
      planned: Boolean(el.querySelector(".planned-badge")),
      empty: el.classList.contains("course-strip-empty"),
    };
  };
  const stripChildren = [...(stripEl?.children ?? [])].map(stripChild);
  const strip = {
    found: stripEls.length > 0,
    count: stripEls.length,
    inMain: Boolean(stripEl && main && main.contains(stripEl)),
    ariaLabel: stripEl?.getAttribute("aria-label") ?? null,
    children: stripChildren,
    prev: stripChildren[0] ?? null,
    home: stripChildren[1] ?? null,
    next: stripChildren[stripChildren.length - 1] ?? null,
  };

  // --- Graph ---------------------------------------------------------------
  const graphNodes = svg
    ? [...svg.querySelectorAll("g.node")].map((nodeEl) => ({
        text: normalize(nodeEl.textContent),
        classList: [...nodeEl.classList],
      }))
    : [];
  const graphLabels = graphNodes.map((node) => node.text);
  const diagram = {
    rendered: Boolean(svg),
    nodeCount: graphNodes.length,
    error: null,
  };

  // --- Dimension chart (foundations) ---------------------------------------
  // The chart is read structurally, not by class: headers, row labels, cells.
  // Issue #56 pivots it to dimensions-as-columns, languages-as-rows.
  const chartTables = [...document.querySelectorAll("main.content-pane table")]
    .map((table) => ({
      className: typeof table.className === "string" ? table.className : "",
      headerLabels: [...table.querySelectorAll("thead th")].map((cell) => {
        // The transposed chart nests the dimension question inside the header
        // cell; the label is the dimension name without that question.
        const clone = cell.cloneNode(true);
        for (const question of clone.querySelectorAll(".dim-q")) question.remove();
        return normalize(clone.textContent);
      }),
      rows: [...table.querySelectorAll("tbody tr")].map((row) => ({
        label: normalize(
          row.querySelector("th")?.textContent ??
            row.querySelector("td")?.textContent ??
            "",
        ),
        cells: [...row.querySelectorAll("td")].map((cell) =>
          normalize(cell.textContent),
        ),
      })),
    }))
    .filter((table) => table.headerLabels.length > 0 && table.rows.length > 0);
  const chart = { found: chartTables.length > 0, tables: chartTables };

  // --- Rail scoreboard (language pages) ------------------------------------
  // Issue #58 puts a compact scoreboard in the rail. Rows are read by shape
  // (five single-digit scores), so the assertion can accept anchors for live
  // tracks and inert rows for planned ones.
  const scoreRowSelector =
    "li, tr, [role='listitem'], .score-row, .track-row, .scoreboard-row";
  const scoreRowEls = new Set();
  if (aside) {
    for (const element of aside.querySelectorAll(scoreRowSelector)) {
      scoreRowEls.add(element);
    }
    for (const anchor of aside.querySelectorAll("a[href]")) {
      if ((normalize(anchor.innerText).match(/\b[0-5]\b/g) ?? []).length >= 5) {
        scoreRowEls.add(anchor.closest(scoreRowSelector) ?? anchor);
      }
    }
  }
  const scoreRows = [...scoreRowEls]
    .filter((row) => {
      const numbers = normalize(row.innerText).match(/\b[0-5]\b/g) ?? [];
      return numbers.length >= 5;
    })
    .filter(
      (row) =>
        ![...scoreRowEls].some(
          (other) => other !== row && row.contains(other),
        ),
    )
    .map((row) => {
      const anchor = row.matches("a[href]") ? row : row.querySelector("a[href]");
      const text = normalize(row.innerText || row.textContent);
      const numbers = (text.match(/\b[0-5]\b/g) ?? []).slice(0, 5).map(Number);
      const labelEl = row.querySelector(
        "th, .label, .score-label, .track-label, .rail-score-name, strong",
      );
      const labelClone = labelEl?.cloneNode(true) ?? null;
      for (const badge of labelClone?.querySelectorAll(".planned-badge") ?? []) {
        badge.remove();
      }
      return {
        label: normalize(labelClone?.textContent ?? anchor?.textContent ?? ""),
        href: anchor?.getAttribute("href") ?? null,
        numbers,
        planned:
          /planned/i.test(text) ||
          row.matches(".planned, [data-status='planned']") ||
          Boolean(
            row.querySelector(".planned, .status-badge, .badge-planned, [data-status='planned']"),
          ),
        current:
          anchor?.getAttribute("aria-current") === "page" ||
          row.getAttribute("aria-current") === "page" ||
          /current|active|own|self/.test(
            `${row.className ?? ""} ${anchor?.className ?? ""}`,
          ),
        text,
      };
    });
  const scoreboard = {
    found: scoreRows.length >= 3,
    asideFound: Boolean(aside),
    rows: scoreRows,
  };

  // --- Phone layout: rail header band and wide dimension tables -------------
  // Two defects reported from a phone screenshot: the rail scoreboard's
  // six-column header crowds at the right edge, and a capability's transposed
  // scorecard scrolls sideways. The facts below let assertions pin the phone
  // contract without touching desktop, where the same markup is correct.
  const railHeadEl = aside?.querySelector(".rail-scores-head") ?? null;
  const railHeadStyle = railHeadEl ? window.getComputedStyle(railHeadEl) : null;
  const railHead = {
    found: Boolean(railHeadEl),
    visible: Boolean(
      railHeadEl &&
        railHeadStyle.display !== "none" &&
        railHeadStyle.visibility !== "hidden" &&
        railHeadEl.getClientRects().length > 0,
    ),
    cells: [...(railHeadEl?.children ?? [])].map((cell) => ({
      text: normalize(cell.textContent),
      width: Math.round(cell.getBoundingClientRect().width),
      scrollWidth: cell.scrollWidth,
    })),
  };
  const railValues = [...(aside?.querySelectorAll(".rail-score-value") ?? [])].map(
    (value) => ({
      label: value.getAttribute("data-label"),
      text: normalize(value.textContent),
    }),
  );
  const viewportWidth = document.documentElement.clientWidth;
  const transposedTables = [
    ...document.querySelectorAll("table.dim-table.dim-transposed"),
  ].map((table) => {
    const wrapper = table.parentElement;
    const rect = table.getBoundingClientRect();
    return {
      className: typeof table.className === "string" ? table.className : "",
      inMain: Boolean(main && main.contains(table)),
      scrollWidth: table.scrollWidth,
      clientWidth: table.clientWidth,
      wrapperScrollWidth: wrapper?.scrollWidth ?? null,
      wrapperClientWidth: wrapper?.clientWidth ?? null,
      right: Math.round(rect.right),
      viewportWidth,
    };
  });
  const phoneLayout = { viewportWidth, railHead, railValues, transposedTables };

  // --- Rail labels: graph nodes and any declared legend titles --------------
  // A legend's "Status key:" heading is prose, not a rail entity, so it is not
  // collected. `.cap-title` entries are, because a leaked module rail renders
  // them there.
  const railLabels = [
    ...graphLabels.map((text) => ({ source: "graph", text })),
    ...(aside
      ? [...aside.querySelectorAll(".map-legend .cap-title")].map((el) => ({
          source: "legend",
          text: normalize(el.textContent),
        }))
      : []),
  ];

  // --- Display labels that must not carry underscores -----------------------
  const labelSelectors = [
    ".score-chip",
    ".cap-title",
    ".section-label",
    ".filters-label",
    ".book-list li",
  ];
  const labels = [];
  for (const selector of labelSelectors) {
    for (const el of document.querySelectorAll(selector)) {
      labels.push({ selector, text: normalize(el.textContent) });
    }
  }
  for (const text of graphLabels) {
    labels.push({ selector: "#capability-graph g.node", text });
  }

  // --- Format filters -------------------------------------------------------
  const filters = [...document.querySelectorAll(".filter-btn[data-filter]")].map((button) => ({
    filter: button.dataset.filter,
    count: document.querySelectorAll(`.resource[data-format="${button.dataset.filter}"]`)
      .length,
    hidden:
      button.getClientRects().length === 0 ||
      getComputedStyle(button).display === "none",
  }));

  // --- Hash anchors ---------------------------------------------------------
  // Same-page anchors resolve against the live DOM; cross-page anchors fetch
  // the target document from this same local server and parse it, so the check
  // tests the build under review. External http(s) citations are reported but
  // not followed.
  const anchors = [];
  const seen = new Set();
  const addAnchor = (entry) => {
    const key = `${entry.kind}|${entry.href}|${entry.hash}|${entry.found}`;
    if (seen.has(key)) return;
    seen.add(key);
    anchors.push(entry);
  };

  const targetHasId = async (path, hash) => {
    try {
      const response = await fetch(path, { cache: "no-store" });
      if (!response.ok) return false;
      const html = await response.text();
      const doc = new DOMParser().parseFromString(html, "text/html");
      return Boolean(doc.getElementById(hash));
    } catch {
      return false;
    }
  };

  const prefix = sitePrefix.replace(/\/$/, "");
  // Absolute self-links name the deployed base path. On the deployed site that
  // path is real; on a local copy served at /, map it back to the local root so
  // the check still tests the build under review instead of the public site.
  const deployedBase = prefix ? new URL(`${prefix}/`).pathname : "/";
  const onDeployedSite = window.location.pathname.startsWith(deployedBase);
  for (const link of document.querySelectorAll("a[href]")) {
    const href = link.getAttribute("href");
    if (!href || !href.includes("#")) continue;
    const hash = href.split("#")[1] ?? "";
    if (!hash) continue;

    if (href.startsWith("#")) {
      addAnchor({
        href,
        kind: "same",
        hash,
        found: Boolean(document.getElementById(hash)),
      });
    } else if (prefix && href.startsWith(prefix)) {
      const targetUrl = new URL(href);
      let path = targetUrl.pathname;
      if (!onDeployedSite && path.startsWith(deployedBase)) {
        path = `/${path.slice(deployedBase.length)}`;
      }
      addAnchor({
        href,
        kind: "cross",
        hash,
        path,
        found: await targetHasId(path, hash),
      });
    } else if (/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(href)) {
      addAnchor({ href, kind: "external", hash, found: false });
    } else {
      const target = new URL(href, window.location.href);
      addAnchor({
        href,
        kind: "cross",
        hash,
        path: target.pathname,
        found: await targetHasId(target.pathname, hash),
      });
    }
  }

  // --- Every href/src the page emits (retired-site reference check) ---------
  const links = [...document.querySelectorAll("[href], [src]")].map((el) => ({
    tag: el.tagName.toLowerCase(),
    attribute: el.hasAttribute("href") ? "href" : "src",
    value: el.getAttribute(el.hasAttribute("href") ? "href" : "src") ?? "",
  }));

  // --- Link and control colors, measured in both themes ---------------------
  // The contrast floor covers anchors (including the skip link) and pressed
  // controls (theme toggle and format filters). The link-token checks apply to
  // content anchors only; buttons are floored, not token-matched.
  //
  // Mermaid node labels are excluded by that exact selector. They are HTML
  // spans inside a foreignObject over a pastel SVG rect, so the nearest CSS
  // background walk finds the page surface (#1e1e1e) and reports a false
  // 1.2-2.3:1 while the real label-on-fill contrast is about 12:1.
  const FLOOR_EXCLUDED_SELECTOR = "g.node .nodeLabel";
  const parseRgb = (value) => {
    const match = String(value ?? "").match(
      /rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)(?:[,\s/]+([\d.]+))?\s*\)/i,
    );
    if (!match) return null;
    const [r, g, b] = [match[1], match[2], match[3]].map(Number);
    if ([r, g, b].some((n) => Number.isNaN(n))) return null;
    return { r, g, b, a: match[4] === undefined ? 1 : Number(match[4]) };
  };
  const formatRgb = ({ r, g, b }) => `rgb(${r}, ${g}, ${b})`;
  const nearestOpaqueBackground = (el) => {
    let node = el;
    while (node && node.nodeType === 1) {
      const parsed = parseRgb(getComputedStyle(node).backgroundColor);
      if (parsed && parsed.a >= 1) return formatRgb(parsed);
      node = node.parentElement;
    }
    // Nothing in the ancestor chain paints: the canvas is white.
    return "rgb(255, 255, 255)";
  };
  // A probe resolves `var(--token)` to the same rgb() string the element
  // reports, so the assertion compares apples to apples instead of parsing hex.
  const resolveToken = (name) => {
    const probe = document.createElement("span");
    probe.style.color = `var(${name})`;
    document.body.appendChild(probe);
    const value = getComputedStyle(probe).color;
    probe.remove();
    return value;
  };
  const measureTokens = (theme) => ({
    theme,
    accent: resolveToken("--accent"),
    text: resolveToken("--text"),
    textSecondary: resolveToken("--text-secondary"),
    onAccent: resolveToken("--on-accent"),
  });
  const anchorKind = (el) => (el.closest(".skip-link") ? "skip-link" : "anchor");
  const anchorSection = (el) => {
    if (el.closest(".skip-link")) return "skip-link";
    if (el.closest(".book-list")) return "book-list";
    if (el.closest(".related-modules")) return "related-modules";
    return "other";
  };
  const controlKind = (el) => {
    if (el.hasAttribute("data-theme-btn")) return "theme-toggle";
    if (el.hasAttribute("data-filter")) return "filter";
    return "control";
  };
  const measureElement = (el, { kind, section, control }, theme) => {
    const style = getComputedStyle(el);
    return {
      theme,
      kind,
      section,
      control: control ?? null,
      tag: el.tagName.toLowerCase(),
      href: el.getAttribute("href") ?? "",
      text: normalize(el.innerText || el.textContent).slice(0, 140),
      color: style.color,
      background: nearestOpaqueBackground(el),
      fontSize: style.fontSize,
      fontWeight: style.fontWeight,
      visible:
        el.getClientRects().length > 0 &&
        style.display !== "none" &&
        style.visibility !== "hidden",
      excluded: el.matches(FLOOR_EXCLUDED_SELECTOR),
    };
  };
  const measureAnchors = (theme) =>
    [...document.querySelectorAll("a")].map((el) =>
      measureElement(el, { kind: anchorKind(el), section: anchorSection(el) }, theme),
    );
  const measurePressedControls = (theme) =>
    [...document.querySelectorAll('button[aria-pressed="true"]')].map((el) =>
      measureElement(
        el,
        { kind: "pressed-control", section: "other", control: controlKind(el) },
        theme,
      ),
    );

  const floorExcluded = {
    selector: FLOOR_EXCLUDED_SELECTOR,
    count: document.querySelectorAll(FLOOR_EXCLUDED_SELECTOR).length,
  };

  const root = document.documentElement;
  const initialTheme = root.getAttribute("data-theme") || "light";
  const alternateTheme = initialTheme === "dark" ? "light" : "dark";
  const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  const themeTokens = [measureTokens(initialTheme)];
  const anchorColors = measureAnchors(initialTheme);
  const pressedControls = measurePressedControls(initialTheme);
  root.setAttribute("data-theme", alternateTheme);
  await wait(350); // past the 0.25s color transition
  themeTokens.push(measureTokens(alternateTheme));
  anchorColors.push(...measureAnchors(alternateTheme));
  pressedControls.push(...measurePressedControls(alternateTheme));
  // Restore before the caller screenshots the page.
  root.setAttribute("data-theme", initialTheme);
  await wait(350);

  return {
    url: window.location.pathname,
    title: document.title,
    innerText: document.body.innerText,
    main: {
      found: Boolean(main),
      contentHeight,
      capabilitiesChildren: capabilities ? capabilities.children.length : 0,
      cardCount,
      firstCardTop,
      firstCardHeight,
      firstCardText,
      fold,
    },
    modules,
    rail: { labels: railLabels },
    labels,
    filters,
    diagram,
    chart,
    scoreboard,
    phoneLayout,
    strip,
    graphNodes,
    anchors,
    links,
    anchorColors,
    pressedControls,
    floorExcluded,
    themeTokens,
  };
}

// --- Interactive rubric -----------------------------------------------------
// Issue #36 turns the scoring-rubric page into a self-assessment grid: rows are
// entities (Your system first, then the track rows behind the compare toggle),
// columns are the five dimensions. These two collectors drive it:
// `collectRubric` clicks a rung and the compare toggle and records before/after
// facts; `readRubricPersisted` runs after a reload to prove the answer survived.
// Both are passed to page.evaluate(), so they must stay self-contained.

export async function collectRubric({ expected = [] } = {}) {
  const emptyMarker = "—";
  const normalizeText = (value) => String(value ?? "").replace(/\s+/g, " ").trim();
  const nextFrame = () =>
    new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  const rubricCellFor = (allCells, allSections, id, index) => {
    const byAttribute = allCells.find(
      (cell) =>
        cell.getAttribute("data-dimension") === id ||
        cell.getAttribute("data-rubric-dimension") === id,
    );
    if (byAttribute) return byAttribute;
    const byRow = document.querySelector(
      `tr[data-dimension="${id}"] td.rubric-yours-cell`,
    );
    if (byRow) return byRow;
    const byId = document.getElementById(`rubric-yours-${id}`);
    if (byId) return byId;
    if (allSections[index]) {
      const withinSection = allSections[index].querySelector("td.rubric-yours-cell");
      if (withinSection) return withinSection;
    }
    return allCells[index] ?? null;
  };
  const cellSnapshot = (cell) => ({
    found: Boolean(cell),
    text: cell ? normalizeText(cell.innerText || cell.textContent) : null,
    state: cell ? cell.getAttribute("data-state") : null,
  });
  const sections = [...document.querySelectorAll("section.rubric-dimension")];
  const cells = [...document.querySelectorAll("td.rubric-yours-cell")];
  const totalEl = document.getElementById("rubric-total");
  const gridTable =
    document.getElementById("rubric-yours-table") ?? cells[0]?.closest("table") ?? null;
  // The pivoted page is a grid: column headers are dimensions, track rows are
  // entities, and the Your-system row holds one data-dimension cell per column.
  const grid = {
    found: Boolean(gridTable),
    tableId: gridTable?.id ?? null,
    columnLabels: gridTable
      ? [...gridTable.querySelectorAll("thead th")].map((cell) => normalizeText(cell.textContent))
      : [],
    yoursCells: cells.map((cell) => ({
      dimension:
        cell.getAttribute("data-dimension") ?? cell.getAttribute("data-rubric-dimension"),
      ...cellSnapshot(cell),
    })),
    trackRows: [],
  };

  const readTotal = () => {
    const text = totalEl ? normalizeText(totalEl.innerText || totalEl.textContent) : null;
    const match = text ? text.match(/-?\d+(?:\.\d+)?/) : null;
    return { found: Boolean(totalEl), text, value: match ? Number(match[0]) : null };
  };

  const dimensions = sections.map((section, index) => {
    const id =
      section.getAttribute("data-dimension") ||
      section.getAttribute("data-rubric-dimension") ||
      (section.id || "").replace(/^dimension-/, "") ||
      `index-${index}`;
    const radios = [...section.querySelectorAll('input[type="radio"]')];
    const declared = expected.find((entry) => entry.id === id) ?? expected[index] ?? null;
    const heading = section.querySelector("legend, h2, h3, .section-label");
    return {
      id,
      name:
        section.getAttribute("data-name") ||
        declared?.name ||
        normalizeText(heading?.textContent ?? id),
      declaredId: declared?.id ?? null,
      expectedRungs: declared?.rungs ?? [],
      optionCount: radios.length,
      optionValues: radios.map((radio) => radio.value),
      groupNames: [...new Set(radios.map((radio) => radio.name).filter(Boolean))],
      cell: cellSnapshot(rubricCellFor(cells, sections, id, index)),
    };
  });

  let probe = null;
  const targetIndex = dimensions.findIndex((dimension) => dimension.optionCount > 0);
  if (targetIndex !== -1) {
    const target = dimensions[targetIndex];
    const section = sections[targetIndex];
    const radios = [...section.querySelectorAll('input[type="radio"]')];
    const preferred = target.expectedRungs.includes("3")
      ? "3"
      : radios[Math.floor(radios.length / 2)].value;
    const radio = radios.find((candidate) => candidate.value === preferred) ?? radios[0];
    const labelEl = radio.id ? document.querySelector(`label[for="${radio.id}"]`) : null;
    const optionEl =
      labelEl ?? radio.closest("label") ?? radio.closest(".rubric-option") ?? radio.parentElement;
    // The option label sits in its own span; the sibling example text is not
    // part of "score — label". Prefer that span, fall back to the whole option.
    const textEl = optionEl?.querySelector(".rubric-option-text, .rubric-option-label") ?? optionEl;
    const optionText = normalizeText(textEl?.innerText || "");
    const scorePrefix = new RegExp(
      `^\\s*${String(radio.value).replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\s*[—–-]?\\s*`,
    );
    const cellBefore = cellSnapshot(rubricCellFor(cells, sections, target.id, targetIndex));
    const totalBefore = readTotal();
    radio.click();
    await nextFrame();
    probe = {
      dimensionId: target.id,
      value: radio.value,
      checked: radio.checked,
      optionText,
      labelText: normalizeText(optionText.replace(scorePrefix, "")),
      cellBefore,
      cellAfter: cellSnapshot(rubricCellFor(cells, sections, target.id, targetIndex)),
      totalBefore,
      totalAfter: readTotal(),
    };
  }

  const compareButton = document.getElementById("rubric-compare");
  const compareTable = document.getElementById("rubric-compare-table");
  const snapshotCompare = () => ({
    pressed: compareButton ? compareButton.getAttribute("aria-pressed") : null,
    hidden: compareTable ? compareTable.hasAttribute("hidden") : null,
    visible: compareTable
      ? compareTable.getClientRects().length > 0 &&
        getComputedStyle(compareTable).display !== "none" &&
        getComputedStyle(compareTable).visibility !== "hidden"
      : null,
  });
  const compare = {
    foundButton: Boolean(compareButton),
    foundTable: Boolean(compareTable),
    before: snapshotCompare(),
    after: null,
    restored: null,
    headerLabels: [],
    dataTracks: [],
    rowCount: 0,
  };
  if (compareButton && compareTable) {
    compareButton.click();
    await nextFrame();
    compare.after = snapshotCompare();
    // #rubric-compare-table is a tbody in the pivoted grid, so the headers live
    // on the owning table and the track names live on row headers. Fall back to
    // the old flat-table shape when the id sits on a <table>.
    const compareOwner = compareTable.closest("table") ?? compareTable;
    const headerCells = [...compareOwner.querySelectorAll("thead th")];
    const headerRow = headerCells.length
      ? headerCells
      : [...compareOwner.querySelectorAll("tr:first-child th, tr:first-child td")];
    compare.headerLabels = headerRow.map((cell) => normalizeText(cell.textContent));
    const trackRowEls = [...compareTable.querySelectorAll("tr[data-track]")];
    compare.trackLabels = trackRowEls.map((row) =>
      normalizeText(row.querySelector("th")?.textContent ?? ""),
    );
    compare.dataTracks = [
      ...new Set(trackRowEls.map((row) => String(row.getAttribute("data-track")).toLowerCase())),
    ];
    compare.rowCount = compareTable.querySelectorAll("tr").length;
    grid.trackRows = trackRowEls.map((row) => ({
      track: String(row.getAttribute("data-track")).toLowerCase(),
      label: normalizeText(row.querySelector("th")?.textContent ?? ""),
      scores: [...row.querySelectorAll("td")].map((cell) => normalizeText(cell.textContent)),
    }));
    compareButton.click();
    await nextFrame();
    compare.restored = snapshotCompare();
  }

  // The em-dash placeholder is a defect when it stands in for an answer: a
  // your-system cell rendered as just `—`, or any element whose whole text is
  // `—` (the old all-dash language table). Prose em dashes are legitimate
  // typography, so the page-wide count stays as evidence, not as a failure.
  const answeredCells = cells.filter(
    (cell) => cell.getAttribute("data-state") === "answered",
  );
  const compareYourCells = [...document.querySelectorAll(".rubric-compare-yours")];
  const bodyText = normalizeText(document.body.innerText || "");
  let residualText = bodyText;
  for (const cell of [...answeredCells, ...compareYourCells]) {
    if (cell.getAttribute("data-state") !== "answered") continue;
    const text = normalizeText(cell.innerText || cell.textContent);
    if (text) residualText = residualText.split(text).join(" ");
  }
  const dashPattern = new RegExp(emptyMarker, "g");
  const residualDashes = residualText.match(dashPattern) ?? [];
  const dashCells = [...document.querySelectorAll("main.content-pane *")]
    .filter(
      (element) =>
        element.children.length === 0 &&
        normalizeText(element.textContent) === emptyMarker,
    )
    .slice(0, 25)
    .map((element) => ({
      tag: element.tagName.toLowerCase(),
      className: typeof element.className === "string" ? element.className : "",
      text: emptyMarker,
    }));

  return {
    present: sections.length > 0,
    sectionCount: sections.length,
    expectedCount: expected.length,
    dimensions,
    probe,
    compare,
    grid,
    empty: {
      marker: emptyMarker,
      cellCount: cells.length,
      emptyCells: [...cells, ...compareYourCells]
        .map((cell, index) => ({ index, ...cellSnapshot(cell) }))
        .filter((cell) => cell.text === "" || cell.text === emptyMarker),
      dashCells,
      pageDashCount: (bodyText.match(dashPattern) ?? []).length,
      proseDashCount: residualDashes.length,
      proseDashSample: normalizeText(
        residualDashes.length
          ? residualText.slice(
              Math.max(0, residualText.indexOf(emptyMarker) - 60),
              residualText.indexOf(emptyMarker) + 60,
            )
          : "",
      ),
    },
    storageKeys: Object.keys(localStorage),
  };
}

/** Read the answered cell and running total after a reload. */export async function readRubricPersisted({ dimensionId } = {}) {
  const normalizeText = (value) => String(value ?? "").replace(/\s+/g, " ").trim();
  const sections = [...document.querySelectorAll("section.rubric-dimension")];
  const cells = [...document.querySelectorAll("td.rubric-yours-cell")];
  const index = sections.findIndex(
    (section) =>
      section.getAttribute("data-dimension") === dimensionId ||
      section.getAttribute("data-rubric-dimension") === dimensionId ||
      (section.id || "") === `dimension-${dimensionId}`,
  );
  const cell =
    cells.find(
      (candidate) =>
        candidate.getAttribute("data-dimension") === dimensionId ||
        candidate.getAttribute("data-rubric-dimension") === dimensionId,
    ) ??
    document.getElementById(`rubric-yours-${dimensionId}`) ??
    (sections[index] ? sections[index].querySelector("td.rubric-yours-cell") : null) ??
    cells[index] ??
    null;
  const totalEl = document.getElementById("rubric-total");
  const totalText = totalEl ? normalizeText(totalEl.innerText || totalEl.textContent) : null;
  const match = totalText ? totalText.match(/-?\d+(?:\.\d+)?/) : null;
  return {
    cellFound: Boolean(cell),
    cellText: cell ? normalizeText(cell.innerText || cell.textContent) : null,
    cellState: cell ? cell.getAttribute("data-state") : null,
    totalText,
    totalValue: match ? Number(match[0]) : null,
  };
}

// --- Glossary tooltips -------------------------------------------------------
// Every module page defines a handful of terms on the spot: the first
// occurrence of each term is a `.gl-term` span carrying a `.gl-tip` card.
// `collectGlossary` reads every wrapped term as rendered (text, tooltip id and
// text, computed underline and color, whether it sits in code or navigation);
// `readGlossaryTip` is the probe run before, during, and after hover and focus
// so the tooltip's visibility can be asserted from real interaction, not from
// the selector alone. Both are passed to page.evaluate(), so they stay
// self-contained.

export async function collectGlossary() {
  const normalize = (value) => String(value ?? "").replace(/\s+/g, " ").trim();
  const resolveToken = (name) => {
    const probe = document.createElement("span");
    probe.style.color = `var(${name})`;
    document.body.appendChild(probe);
    const value = getComputedStyle(probe).color;
    probe.remove();
    return value;
  };

  const termFacts = (term) => {
    const tip = term.querySelector(".gl-tip");
    const clone = term.cloneNode(true);
    for (const inner of clone.querySelectorAll(".gl-tip")) inner.remove();
    const style = getComputedStyle(term);
    const borderStyle = style.borderBottomStyle;
    const borderWidth = Number.parseFloat(style.borderBottomWidth) || 0;
    const decorationLine = style.textDecorationLine || "";
    const decorationStyle = style.textDecorationStyle || "";
    const box = term.closest(".capability");
    return {
      text: normalize(clone.textContent),
      boxId: box?.id ?? null,
      inBox: Boolean(box),
      tipFound: Boolean(tip),
      tipId: tip?.getAttribute("id") ?? null,
      tipRole: tip?.getAttribute("role") ?? null,
      tipText: normalize(tip?.innerText || tip?.textContent || ""),
      describedBy: term.getAttribute("aria-describedby"),
      tabindex: term.getAttribute("tabindex"),
      inCode: Boolean(term.closest("code, pre, kbd, samp")),
      inNavigation: Boolean(term.closest("nav, aside, .course-strip, .rail-scores")),
      underline: {
        borderStyle,
        borderWidth,
        decorationLine,
        decorationStyle,
        color: style.borderBottomColor,
      },
      dotted:
        (borderStyle === "dotted" && borderWidth > 0) ||
        (decorationLine.includes("underline") && decorationStyle === "dotted"),
      color: style.color,
    };
  };

  const terms = [...document.querySelectorAll(".gl-term")].map(termFacts);
  const boxes = [...document.querySelectorAll(".capability")].map((box) => ({
    id: box.id,
    termTexts: [...box.querySelectorAll(".gl-term")].map((term) => {
      const clone = term.cloneNode(true);
      for (const inner of clone.querySelectorAll(".gl-tip")) inner.remove();
      return normalize(clone.textContent);
    }),
  }));

  // The readable glossary: a definition list after the last capability box.
  // The section term class is deliberately not `.gl-term`, so a defined row
  // never counts as a wrapped occurrence and cannot steal a tooltip probe.
  const section = document.querySelector("#glossary");
  const lastBox = boxes.length ? document.getElementById(boxes[boxes.length - 1].id) : null;
  const sectionFacts = {
    found: Boolean(section),
    heading: normalize(section?.querySelector(".section-label")?.textContent),
    rows: section
      ? [...section.querySelectorAll(".glossary-row")].map((row) => {
          const term = row.querySelector(".glossary-term");
          const definition = row.querySelector(".glossary-def");
          const style = term ? getComputedStyle(term) : null;
          const borderStyle = style?.borderBottomStyle ?? "";
          const borderWidth = Number.parseFloat(style?.borderBottomWidth ?? "0") || 0;
          const decorationLine = style?.textDecorationLine ?? "";
          const decorationStyle = style?.textDecorationStyle ?? "";
          return {
            term: normalize(term?.textContent),
            definition: normalize(definition?.textContent),
            color: style?.color ?? null,
            dotted:
              (borderStyle === "dotted" && borderWidth > 0) ||
              (decorationLine.includes("underline") && decorationStyle === "dotted"),
          };
        })
      : [],
    insideCapability: Boolean(section?.closest(".capability")),
    afterLastBox: Boolean(
      section &&
        lastBox &&
        !section.contains(lastBox) &&
        (lastBox.compareDocumentPosition(section) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0,
    ),
  };

  return {
    glossary: {
      found: terms.length > 0,
      accent: resolveToken("--accent"),
      terms,
      boxes,
      section: sectionFacts,
    },
  };
}

export async function readGlossaryTip() {
  const normalize = (value) => String(value ?? "").replace(/\s+/g, " ").trim();
  const term = document.querySelector(".gl-term");
  if (!term) return { found: false };
  const tip = term.querySelector(".gl-tip");
  const clone = term.cloneNode(true);
  for (const inner of clone.querySelectorAll(".gl-tip")) inner.remove();
  const style = tip ? getComputedStyle(tip) : null;
  const rect = tip ? tip.getBoundingClientRect() : null;
  return {
    found: true,
    term: normalize(clone.textContent),
    tipFound: Boolean(tip),
    display: style?.display ?? null,
    visibility: style?.visibility ?? null,
    visible: Boolean(
      style &&
        style.display !== "none" &&
        style.visibility !== "hidden" &&
        rect &&
        rect.width > 0 &&
        rect.height > 0,
    ),
    text: normalize(tip?.innerText || tip?.textContent || ""),
    focused: document.activeElement === term,
    withinViewportWidth: rect
      ? rect.left >= -1 && rect.right <= window.innerWidth + 1
      : null,
  };
}

// --- Site header navigation -------------------------------------------------
// Every page carries one site nav in the page header, built from the manifest:
// the course group (foundations, rubric, architecture) and the language tracks.
// At phone width the panel is a disclosure, so the harness reads it closed
// (after load) and open (after clicking the toggle) and compares the two.
export async function collectSiteNav() {
  const normalize = (value) => String(value ?? "").replace(/\s+/g, " ").trim();
  const isVisible = (el) => {
    if (!el) return false;
    const style = getComputedStyle(el);
    return (
      style.display !== "none" &&
      style.visibility !== "hidden" &&
      el.getClientRects().length > 0
    );
  };

  const headerEl = document.querySelector("header.page-header");
  const navEls = [...document.querySelectorAll("header.page-header nav.site-nav")];
  const navEl = navEls[0] ?? null;
  const bar = navEl?.closest("[data-site-nav]") ?? navEl;
  const toggle = bar?.querySelector("[data-site-nav-toggle]") ?? null;
  const panel = toggle
    ? document.getElementById(toggle.getAttribute("aria-controls"))
    : null;

  const links = [...(navEl?.querySelectorAll("a[href]") ?? [])].map((link) => ({
    href: link.getAttribute("href"),
    label: normalize(link.textContent),
    current: link.getAttribute("aria-current"),
    visible: isVisible(link),
  }));
  const groups = [...(navEl?.querySelectorAll(".site-nav-group") ?? [])].map(
    (group) => ({
      label: normalize(group.querySelector(".site-nav-group-label")?.textContent),
      links: group.querySelectorAll("a[href]").length,
    }),
  );

  const sourceLink = document.querySelector("header.page-header h1 a.github-link");
  const navRect = navEl ? navEl.getBoundingClientRect() : null;
  const headerRect = headerEl ? headerEl.getBoundingClientRect() : null;
  const viewportWidth = document.documentElement.clientWidth;

  return {
    found: navEls.length > 0,
    count: navEls.length,
    inHeader: Boolean(navEl && headerEl && headerEl.contains(navEl)),
    ariaLabel: navEl?.getAttribute("aria-label") ?? null,
    groups,
    links,
    toggle: {
      found: Boolean(toggle),
      expanded: toggle?.getAttribute("aria-expanded") ?? null,
      controls: toggle?.getAttribute("aria-controls") ?? null,
      visible: isVisible(toggle),
      label: normalize(toggle?.textContent),
    },
    panel: {
      found: Boolean(panel),
      visible: isVisible(panel),
      display: panel ? getComputedStyle(panel).display : null,
    },
    sourceLink: {
      found: Boolean(sourceLink),
      href: sourceLink?.getAttribute("href") ?? null,
      label: sourceLink?.getAttribute("aria-label") ?? null,
    },
    width: {
      viewport: viewportWidth,
      documentScroll: document.documentElement.scrollWidth,
      headerScroll: headerEl?.scrollWidth ?? null,
      headerClient: headerEl?.clientWidth ?? null,
      navRight: navRect ? Math.round(navRect.right) : null,
      headerRight: headerRect ? Math.round(headerRect.right) : null,
    },
  };
}
