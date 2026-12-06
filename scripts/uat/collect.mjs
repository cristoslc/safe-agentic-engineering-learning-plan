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
    graphNodes,
    anchors,
    links,
    anchorColors,
    pressedControls,
    floorExcluded,
    themeTokens,
  };
}
