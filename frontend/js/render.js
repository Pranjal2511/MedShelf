/**
 * Safe DOM rendering helpers. All dynamic text uses textContent.
 */

import { getBookPdfUrl } from "./api.js";
import { formatBytes, formatDate } from "./hash.js";

function el(tag, props = {}, children = []) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (value === undefined || value === null) continue;
    if (key === "className") {
      node.className = value;
    } else if (key === "textContent") {
      node.textContent = value;
    } else if (key === "dataset") {
      for (const [dKey, dVal] of Object.entries(value)) {
        node.dataset[dKey] = dVal;
      }
    } else if (key.startsWith("aria-") || key === "role" || key === "title" || key === "href" || key === "target" || key === "rel" || key === "type" || key === "scope") {
      node.setAttribute(key, value);
    } else {
      node[key] = value;
    }
  }
  for (const child of children) {
    if (child !== null && child !== undefined) {
      node.appendChild(typeof child === "string" ? document.createTextNode(child) : child);
    }
  }
  return node;
}

function cleanDisplayTitle(filename) {
  return filename.replace(/\.pdf$/i, "").replace(/[_]+/g, " ").trim() || filename;
}

function coverThemeIndex(sha256) {
  if (!sha256) return 0;
  const code = parseInt(sha256.slice(0, 2), 16);
  return Number.isNaN(code) ? 0 : code % 4;
}

function createIcon(paths, size = 15) {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("width", String(size));
  svg.setAttribute("height", String(size));
  svg.setAttribute("fill", "none");
  svg.setAttribute("stroke", "currentColor");
  svg.setAttribute("stroke-width", "2");
  svg.setAttribute("stroke-linecap", "round");
  svg.setAttribute("stroke-linejoin", "round");
  svg.setAttribute("aria-hidden", "true");
  for (const d of paths) {
    const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
    path.setAttribute("d", d);
    svg.appendChild(path);
  }
  return svg;
}

const EYE_ICON = [
  "M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z",
  "M12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6z",
];
const EXTERNAL_ICON = [
  "M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6",
  "M15 3h6v6",
  "M10 14L21 3",
];
const TRASH_ICON = [
  "M3 6h18",
  "M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6",
  "M10 11v6",
  "M14 11v6",
  "M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2",
];

function displayOrDefault(value) {
  if (value === null || value === undefined || String(value).trim() === "") {
    return "Not provided";
  }
  return String(value);
}

const STATUS_META = {
  queued: { label: "Queued", badgeClass: "proc-badge proc-badge-queued", fillClass: "progress-fill", pulse: false },
  processing: { label: "Processing · OCR", badgeClass: "proc-badge proc-badge-processing", fillClass: "progress-fill", pulse: true },
  completed: { label: "Completed", badgeClass: "proc-badge proc-badge-completed", fillClass: "progress-fill is-completed", pulse: false },
  completed_with_errors: { label: "Failed pages", badgeClass: "proc-badge proc-badge-error", fillClass: "progress-fill is-error", pulse: false },
};

export function getStatusMeta(status) {
  return STATUS_META[status] || STATUS_META.queued;
}

function buildProcessingStrip(book, proc, handlers) {
  const wrap = el("div", { className: "proc-strip" });
  if (!proc) {
    wrap.appendChild(
      el("div", { className: "proc-strip-bottom" }, [
        el("span", { textContent: "Checking extraction status..." }),
      ])
    );
    return wrap;
  }

  const meta = getStatusMeta(proc.status);
  const pct = Math.max(0, Math.min(100, Math.round(proc.percentage ?? 0)));
  const failedCount = Array.isArray(proc.failed_pages) ? proc.failed_pages.length : 0;

  const badgeChildren = [];
  if (meta.pulse) {
    badgeChildren.push(el("span", { className: "pulse-dot", "aria-hidden": "true" }));
  }
  badgeChildren.push(el("span", { textContent: failedCount > 0 && proc.status === "completed_with_errors" ? `${failedCount} failed` : meta.label }));

  const fill = el("div", { className: meta.fillClass });
  fill.style.width = `${pct}%`;

  const track = el("div", {
    className: "progress-track",
    role: "progressbar",
    "aria-valuemin": "0",
    "aria-valuemax": "100",
    "aria-valuenow": String(pct),
    "aria-label": `Extraction progress for ${book.name}`,
  }, [fill]);

  const countsText = `${(proc.completed_pages ?? 0).toLocaleString()} / ${(proc.total_pages ?? book.page_count).toLocaleString()} extracted`;
  const detailsBtn = el("button", {
    type: "button",
    className: failedCount > 0 ? "proc-link-btn is-warn" : "proc-link-btn",
    textContent: failedCount > 0 ? "Retry / details" : "Details",
  });
  detailsBtn.addEventListener("click", () => handlers.onProcessingDetails(book, detailsBtn));

  wrap.append(
    el("div", { className: "proc-strip-top" }, [
      el("span", { className: meta.badgeClass }, badgeChildren),
      el("span", { className: "proc-percent", textContent: `${pct}%` }),
    ]),
    track,
    el("div", { className: "proc-strip-bottom" }, [
      el("span", { textContent: countsText }),
      detailsBtn,
    ])
  );
  return wrap;
}

/**
 * Render Grid View book cover cards.
 */
export function renderBooksGrid(container, books, processingById, handlers) {
  container.replaceChildren();
  const fragment = document.createDocumentFragment();

  for (const book of books) {
    const themeIdx = coverThemeIndex(book.sha256);
    const pdfUrl = getBookPdfUrl(book.id);
    const shortHash = book.sha256 ? book.sha256.slice(0, 12) : "—";
    const pagesLabel = book.page_count === 1 ? "1 page" : `${book.page_count.toLocaleString()} pages`;
    const proc = processingById?.[book.id] || null;

    const cover = el("div", { className: `book-cover book-cover-theme-${themeIdx}` }, [
      el("div", { className: "book-cover-top" }, [
        el("span", { className: "cover-badge", textContent: "PDF" }),
        el("span", { className: "cover-pages", textContent: pagesLabel }),
      ]),
      el("h3", {
        className: "book-cover-title",
        textContent: cleanDisplayTitle(book.name),
        title: book.name,
      }),
    ]);

    const metaGrid = el("dl", { className: "book-meta-grid" }, [
      el("div", {}, [
        el("dt", { textContent: "Edition" }),
        el("dd", { textContent: displayOrDefault(book.edition), title: displayOrDefault(book.edition) }),
      ]),
      el("div", {}, [
        el("dt", { textContent: "Year" }),
        el("dd", { textContent: displayOrDefault(book.year) }),
      ]),
      el("div", {}, [
        el("dt", { textContent: "File Size" }),
        el("dd", { textContent: formatBytes(book.size_bytes) }),
      ]),
      el("div", {}, [
        el("dt", { textContent: "Added" }),
        el("dd", { textContent: formatDate(book.added_at) }),
      ]),
    ]);

    const body = el("div", { className: "book-body" }, [
      el("p", { className: "book-filename", textContent: book.name, title: book.name }),
      buildProcessingStrip(book, proc, handlers),
      metaGrid,
      el("p", { className: "book-hash", textContent: `SHA-256: ${shortHash}...`, title: book.sha256 || "" }),
    ]);

    const previewBtn = el(
      "button",
      {
        type: "button",
        className: "btn btn-sm btn-primary btn-preview",
        "aria-label": `Preview ${book.name}`,
      },
      [createIcon(EYE_ICON, 14), el("span", { textContent: "Preview" })]
    );
    previewBtn.addEventListener("click", () => handlers.onPreview(book, previewBtn));

    const openLink = el(
      "a",
      {
        href: pdfUrl,
        target: "_blank",
        rel: "noopener noreferrer",
        className: "icon-btn",
        title: "Open PDF in new tab",
        "aria-label": `Open ${book.name} in new tab`,
      },
      [createIcon(EXTERNAL_ICON, 15)]
    );

    const deleteBtn = el(
      "button",
      {
        type: "button",
        className: "icon-btn btn-danger-outline",
        title: "Remove book",
        "aria-label": `Remove ${book.name}`,
      },
      [createIcon(TRASH_ICON, 15)]
    );
    deleteBtn.addEventListener("click", () => handlers.onDelete(book, deleteBtn));

    const actions = el("div", { className: "book-actions" }, [previewBtn, openLink, deleteBtn]);

    const card = el("article", { className: "book-card" }, [cover, body, actions]);
    fragment.appendChild(card);
  }

  container.appendChild(fragment);
}

/**
 * Render List View table rows.
 */
export function renderBooksList(tbody, books, processingById, handlers) {
  tbody.replaceChildren();
  const fragment = document.createDocumentFragment();

  for (const book of books) {
    const pdfUrl = getBookPdfUrl(book.id);
    const shortHash = book.sha256 ? book.sha256.slice(0, 12) : "—";
    const proc = processingById?.[book.id] || null;

    const procCell = el("div", { className: "table-proc-cell" });
    if (!proc) {
      procCell.appendChild(el("span", { className: "book-hash", textContent: "Checking..." }));
    } else {
      const meta = getStatusMeta(proc.status);
      const pct = Math.max(0, Math.min(100, Math.round(proc.percentage ?? 0)));
      const failedCount = Array.isArray(proc.failed_pages) ? proc.failed_pages.length : 0;
      const badgeChildren = [];
      if (meta.pulse) badgeChildren.push(el("span", { className: "pulse-dot", "aria-hidden": "true" }));
      badgeChildren.push(
        el("span", {
          textContent: failedCount > 0 && proc.status === "completed_with_errors" ? `${failedCount} failed` : meta.label,
        })
      );
      const fill = el("div", { className: meta.fillClass });
      fill.style.width = `${pct}%`;
      const detailsBtn = el("button", {
        type: "button",
        className: failedCount > 0 ? "proc-link-btn is-warn" : "proc-link-btn",
        textContent: `${proc.completed_pages}/${proc.total_pages} · ${failedCount > 0 ? "Retry" : "Details"}`,
      });
      detailsBtn.addEventListener("click", () => handlers.onProcessingDetails(book, detailsBtn));
      procCell.append(
        el("div", { className: "proc-strip-top" }, [
          el("span", { className: meta.badgeClass }, badgeChildren),
          el("span", { className: "proc-percent", textContent: `${pct}%` }),
        ]),
        el("div", { className: "progress-track" }, [fill]),
        detailsBtn
      );
    }

    const previewBtn = el(
      "button",
      {
        type: "button",
        className: "btn btn-sm btn-secondary",
        "aria-label": `Preview ${book.name}`,
      },
      [createIcon(EYE_ICON, 14), el("span", { textContent: "Preview" })]
    );
    previewBtn.addEventListener("click", () => handlers.onPreview(book, previewBtn));

    const openLink = el(
      "a",
      {
        href: pdfUrl,
        target: "_blank",
        rel: "noopener noreferrer",
        className: "icon-btn",
        title: "Open PDF in new tab",
        "aria-label": `Open ${book.name} in new tab`,
      },
      [createIcon(EXTERNAL_ICON, 15)]
    );

    const deleteBtn = el(
      "button",
      {
        type: "button",
        className: "icon-btn btn-danger-outline",
        title: "Remove book",
        "aria-label": `Remove ${book.name}`,
      },
      [createIcon(TRASH_ICON, 15)]
    );
    deleteBtn.addEventListener("click", () => handlers.onDelete(book, deleteBtn));

    const row = el("tr", {}, [
      el("td", {}, [
        el("div", { className: "table-book-cell" }, [
          el("span", { className: "table-book-name", textContent: book.name, title: book.name }),
          el("span", { className: "book-hash", textContent: `SHA-256: ${shortHash}...`, title: book.sha256 || "" }),
        ]),
      ]),
      el("td", {}, [procCell]),
      el("td", { textContent: displayOrDefault(book.edition) }),
      el("td", { textContent: displayOrDefault(book.year) }),
      el("td", { textContent: book.page_count.toLocaleString() }),
      el("td", { textContent: formatBytes(book.size_bytes) }),
      el("td", { textContent: formatDate(book.added_at) }),
      el("td", { className: "col-actions" }, [
        el("div", { className: "table-actions" }, [previewBtn, openLink, deleteBtn]),
      ]),
    ]);

    fragment.appendChild(row);
  }

  tbody.appendChild(fragment);
}

/**
 * Safely build a highlighted snippet using text nodes and <mark> elements.
 */
function buildHighlightedSnippet(text, query) {
  const container = el("p", { className: "search-snippet" });
  const raw = String(text || "");
  const needle = String(query || "").trim();
  if (!needle) {
    container.textContent = raw;
    return container;
  }

  const lowerRaw = raw.toLowerCase();
  const lowerNeedle = needle.toLowerCase();
  let cursor = 0;
  let matchIdx = lowerRaw.indexOf(lowerNeedle, cursor);

  while (matchIdx !== -1) {
    if (matchIdx > cursor) {
      container.appendChild(document.createTextNode(raw.slice(cursor, matchIdx)));
    }
    container.appendChild(el("mark", { textContent: raw.slice(matchIdx, matchIdx + needle.length) }));
    cursor = matchIdx + needle.length;
    matchIdx = lowerRaw.indexOf(lowerNeedle, cursor);
  }

  if (cursor < raw.length) {
    container.appendChild(document.createTextNode(raw.slice(cursor)));
  }
  return container;
}

/**
 * Render keyword search results from GET /api/search.
 */
export function renderSearchResults(listEl, results, query, onPreviewPage) {
  listEl.replaceChildren();
  const fragment = document.createDocumentFragment();

  for (const hit of results) {
    const pageUrl = `${getBookPdfUrl(hit.book_id)}#page=${encodeURIComponent(String(hit.page_number))}`;

    const previewBtn = el(
      "button",
      {
        type: "button",
        className: "btn btn-sm btn-secondary",
        "aria-label": `Preview ${hit.book_name} page ${hit.page_number}`,
      },
      [createIcon(EYE_ICON, 14), el("span", { textContent: `Open p. ${hit.page_number}` })]
    );
    previewBtn.addEventListener("click", () => onPreviewPage(hit, previewBtn));

    const openLink = el(
      "a",
      {
        href: pageUrl,
        target: "_blank",
        rel: "noopener noreferrer",
        className: "icon-btn",
        title: `Open ${hit.book_name} at page ${hit.page_number} in new tab`,
        "aria-label": `Open ${hit.book_name} at page ${hit.page_number} in new tab`,
      },
      [createIcon(EXTERNAL_ICON, 15)]
    );

    const card = el("li", { className: "search-result-card" }, [
      el("div", { className: "search-result-header" }, [
        el("div", { className: "search-result-title" }, [
          el("span", { className: "search-result-book", textContent: hit.book_name }),
          el("span", { className: "page-ref-badge", textContent: `Page ${hit.page_number}` }),
        ]),
        el("div", { className: "search-result-actions" }, [previewBtn, openLink]),
      ]),
      buildHighlightedSnippet(hit.snippet, query),
    ]);

    fragment.appendChild(card);
  }

  listEl.appendChild(fragment);
}

/**
 * Render failed pages list inside the Processing Details modal.
 */
export function renderFailedPages(listEl, failedPages, disabled, onRetryOne) {
  listEl.replaceChildren();
  const fragment = document.createDocumentFragment();

  for (const fp of failedPages) {
    const retryBtn = el("button", {
      type: "button",
      className: "btn btn-sm btn-secondary",
      textContent: `Retry p. ${fp.number}`,
      disabled,
    });
    retryBtn.addEventListener("click", () => onRetryOne(fp.number));

    fragment.appendChild(
      el("li", { className: "failed-page-item" }, [
        el("div", { className: "failed-page-info" }, [
          el("p", { className: "failed-page-title", textContent: `Page ${fp.number}` }),
          el("p", { className: "failed-page-error", textContent: fp.error || "Extraction failed." }),
        ]),
        retryBtn,
      ])
    );
  }

  listEl.appendChild(fragment);
}

/**
 * Render the upload queue list with validation and duplicate warnings.
 */
export function renderUploadQueue(listEl, queue, onRemove, disabled) {
  listEl.replaceChildren();
  const fragment = document.createDocumentFragment();

  for (const item of queue) {
    const messages = [];
    if (item.hashing) messages.push("Checking SHA-256...");
    for (const err of item.errors) messages.push(err);
    for (const warn of item.warnings) messages.push(warn);

    let itemClass = "queue-item";
    let pillClass = "status-pill status-pill-ok";
    let pillText = "Ready";

    if (item.errors.length > 0) {
      itemClass += " is-error";
      pillClass = "status-pill status-pill-error";
      pillText = "Invalid";
    } else if (item.isDuplicate) {
      itemClass += " is-warning";
      pillClass = "status-pill status-pill-warn";
      pillText = "Duplicate";
    } else if (item.warnings.length > 0) {
      itemClass += " is-warning";
      pillClass = "status-pill status-pill-warn";
      pillText = "Warning";
    } else if (item.hashing) {
      pillClass = "status-pill";
      pillText = "Checking";
    }

    const metaChildren = [el("span", { textContent: formatBytes(item.file.size) })];
    if (messages.length > 0) {
      metaChildren.push(el("span", { textContent: messages.join(" · ") }));
    }

    const removeBtn = el(
      "button",
      {
        type: "button",
        className: "icon-btn",
        title: "Remove from queue",
        "aria-label": `Remove ${item.file.name} from upload queue`,
        disabled,
      },
      [createIcon(["M18 6L6 18", "M6 6l12 12"], 15)]
    );
    removeBtn.addEventListener("click", () => onRemove(item.id));

    const li = el("li", { className: itemClass }, [
      el("div", { className: "queue-item-info" }, [
        el("p", { className: "queue-item-name", textContent: item.file.name, title: item.file.name }),
        el("div", { className: "queue-item-meta" }, metaChildren),
      ]),
      el("span", { className: pillClass, textContent: pillText }),
      removeBtn,
    ]);

    fragment.appendChild(li);
  }

  listEl.appendChild(fragment);
}
