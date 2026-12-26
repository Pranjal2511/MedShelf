/**
 * MedShelf Phase 1 — Main Application Controller
 */

import {
  deleteBook,
  getBookPdfUrl,
  getBookProcessing,
  listBooks,
  retryBookPages,
  searchExtractedText,
  uploadBooks,
} from "./api.js";
import { computeSha256, evaluateQueue, formatBytes } from "./hash.js";
import {
  getStatusMeta,
  renderBooksGrid,
  renderBooksList,
  renderFailedPages,
  renderSearchResults,
  renderUploadQueue,
} from "./render.js";
import {
  getFilteredBooks,
  saveSidebarCollapsed,
  saveTheme,
  saveViewMode,
  state,
} from "./state.js";

const dom = {
  appShell: document.getElementById("app-shell"),
  sidebar: document.getElementById("sidebar"),
  sidebarBackdrop: document.getElementById("sidebar-backdrop"),
  sidebarCollapseBtn: document.getElementById("sidebar-collapse-btn"),
  mobileMenuBtn: document.getElementById("mobile-menu-btn"),
  sidebarBookCount: document.getElementById("sidebar-book-count"),
  themeToggleSidebar: document.getElementById("theme-toggle-sidebar"),
  themeToggleTopbar: document.getElementById("theme-toggle-topbar"),
  themeToggleLabel: document.getElementById("theme-toggle-label"),

  refreshBtn: document.getElementById("refresh-btn"),
  headerUploadBtn: document.getElementById("header-upload-btn"),
  emptyUploadBtn: document.getElementById("empty-upload-btn"),
  navUpload: document.getElementById("nav-upload"),

  globalError: document.getElementById("global-error"),
  globalErrorTitle: document.getElementById("global-error-title"),
  globalErrorMessage: document.getElementById("global-error-message"),
  globalRetryBtn: document.getElementById("global-retry-btn"),

  statBooks: document.getElementById("stat-books"),
  statPages: document.getElementById("stat-pages"),
  statSize: document.getElementById("stat-size"),
  statExtracted: document.getElementById("stat-extracted"),
  livePollingPill: document.getElementById("live-polling-pill"),
  navTextSearch: document.getElementById("nav-text-search"),

  textSearchForm: document.getElementById("text-search-form"),
  textSearchInput: document.getElementById("text-search-input"),
  textSearchSubmitBtn: document.getElementById("text-search-submit-btn"),
  textSearchSubmitLabel: document.getElementById("text-search-submit-label"),
  textSearchClearBtn: document.getElementById("text-search-clear-btn"),
  textSearchError: document.getElementById("text-search-error"),
  textSearchErrorMessage: document.getElementById("text-search-error-message"),
  textSearchMeta: document.getElementById("text-search-meta"),
  textSearchResults: document.getElementById("text-search-results"),
  textSearchFooter: document.getElementById("text-search-footer"),
  textSearchMoreBtn: document.getElementById("text-search-more-btn"),

  processingModal: document.getElementById("processing-modal"),
  processingModalTitle: document.getElementById("processing-modal-title"),
  processingModalMeta: document.getElementById("processing-modal-meta"),
  processingCloseBtn: document.getElementById("processing-close-btn"),
  processingDoneBtn: document.getElementById("processing-done-btn"),
  processingRefreshBtn: document.getElementById("processing-refresh-btn"),
  processingModalBadge: document.getElementById("processing-modal-badge"),
  processingModalPercent: document.getElementById("processing-modal-percent"),
  processingModalProgressTrack: document.getElementById("processing-modal-progress-track"),
  processingModalProgressFill: document.getElementById("processing-modal-progress-fill"),
  processingModalCounts: document.getElementById("processing-modal-counts"),
  processingOcrNote: document.getElementById("processing-ocr-note"),
  processingOcrNoteText: document.getElementById("processing-ocr-note-text"),
  processingModalError: document.getElementById("processing-modal-error"),
  processingModalErrorMessage: document.getElementById("processing-modal-error-message"),
  failedPagesSection: document.getElementById("failed-pages-section"),
  retryAllPagesBtn: document.getElementById("retry-all-pages-btn"),
  failedPagesList: document.getElementById("failed-pages-list"),

  uploadSection: document.getElementById("upload-section"),
  dropzone: document.getElementById("dropzone"),
  fileInput: document.getElementById("file-input"),
  uploadQueue: document.getElementById("upload-queue"),
  queueSummary: document.getElementById("queue-summary"),
  queueWarning: document.getElementById("queue-warning"),
  queueWarningText: document.getElementById("queue-warning-text"),
  uploadError: document.getElementById("upload-error"),
  uploadErrorTitle: document.getElementById("upload-error-title"),
  uploadErrorMessage: document.getElementById("upload-error-message"),
  queueList: document.getElementById("queue-list"),
  clearQueueBtn: document.getElementById("clear-queue-btn"),
  uploadSubmitBtn: document.getElementById("upload-submit-btn"),
  uploadSubmitLabel: document.getElementById("upload-submit-label"),

  searchInput: document.getElementById("search-input"),
  sortSelect: document.getElementById("sort-select"),
  resultCount: document.getElementById("result-count"),
  viewGridBtn: document.getElementById("view-grid-btn"),
  viewListBtn: document.getElementById("view-list-btn"),

  loadingState: document.getElementById("loading-state"),
  emptyState: document.getElementById("empty-state"),
  noResultsState: document.getElementById("no-results-state"),
  noResultsMessage: document.getElementById("no-results-message"),
  clearSearchBtn: document.getElementById("clear-search-btn"),
  booksGrid: document.getElementById("books-grid"),
  booksListWrap: document.getElementById("books-list-wrap"),
  booksListBody: document.getElementById("books-list-body"),

  previewModal: document.getElementById("preview-modal"),
  previewTitle: document.getElementById("preview-modal-title"),
  previewMeta: document.getElementById("preview-modal-meta"),
  previewOpenTab: document.getElementById("preview-open-tab"),
  previewCloseBtn: document.getElementById("preview-close-btn"),
  previewIframe: document.getElementById("preview-iframe"),

  deleteModal: document.getElementById("delete-modal"),
  deleteBookName: document.getElementById("delete-book-name"),
  deleteBookMeta: document.getElementById("delete-book-meta"),
  deleteError: document.getElementById("delete-error"),
  deleteErrorMessage: document.getElementById("delete-error-message"),
  deleteCancelBtn: document.getElementById("delete-cancel-btn"),
  deleteConfirmBtn: document.getElementById("delete-confirm-btn"),
  deleteConfirmLabel: document.getElementById("delete-confirm-label"),

  toastRegion: document.getElementById("toast-region"),
  srAnnouncer: document.getElementById("sr-announcer"),
};

let queueItemCounter = 0;
let pollTimerId = null;
const POLL_INTERVAL_MS = 2500;

function announce(message) {
  dom.srAnnouncer.textContent = "";
  window.setTimeout(() => {
    dom.srAnnouncer.textContent = message;
  }, 40);
}

function showToast(message, type = "success") {
  const toast = document.createElement("div");
  toast.className = `toast toast-${type}`;
  toast.setAttribute("role", type === "error" ? "alert" : "status");

  const text = document.createElement("span");
  text.className = "toast-message";
  text.textContent = message;

  const close = document.createElement("button");
  close.type = "button";
  close.className = "toast-close";
  close.setAttribute("aria-label", "Dismiss notification");
  close.textContent = "×";
  close.addEventListener("click", () => toast.remove());

  toast.append(text, close);
  dom.toastRegion.appendChild(toast);

  window.setTimeout(() => {
    toast.remove();
  }, 5500);
}

/* Theme */
function applyTheme(theme) {
  document.documentElement.setAttribute("data-theme", theme);
  saveTheme(theme);
  const nextLabel = theme === "dark" ? "Switch to light mode" : "Switch to dark mode";
  dom.themeToggleSidebar.setAttribute("aria-label", nextLabel);
  dom.themeToggleTopbar.setAttribute("aria-label", nextLabel);
  dom.themeToggleLabel.textContent = theme === "dark" ? "Light Mode" : "Dark Mode";
}

/* Sidebar */
function applySidebarState() {
  dom.appShell.classList.toggle("is-sidebar-collapsed", state.sidebarCollapsed);
  dom.sidebarCollapseBtn.setAttribute("aria-expanded", String(!state.sidebarCollapsed));
  const label = state.sidebarCollapsed ? "Expand sidebar" : "Collapse sidebar";
  dom.sidebarCollapseBtn.setAttribute("aria-label", label);
  dom.sidebarCollapseBtn.setAttribute("title", label);
}

function setMobileMenu(open) {
  dom.appShell.classList.toggle("is-mobile-menu-open", open);
  dom.mobileMenuBtn.setAttribute("aria-expanded", String(open));
}

/* View Mode */
function applyViewMode() {
  const isGrid = state.viewMode === "grid";
  dom.viewGridBtn.classList.toggle("is-active", isGrid);
  dom.viewGridBtn.setAttribute("aria-pressed", String(isGrid));
  dom.viewListBtn.classList.toggle("is-active", !isGrid);
  dom.viewListBtn.setAttribute("aria-pressed", String(!isGrid));
  renderLibrary();
}

/* Stats */
function renderStats() {
  if (state.loading && state.books.length === 0) {
    dom.statBooks.textContent = "—";
    dom.statPages.textContent = "—";
    dom.statSize.textContent = "—";
    dom.statExtracted.textContent = "—";
    return;
  }
  const totalBooks = state.books.length;
  const totalPages = state.books.reduce((sum, b) => sum + (b.page_count || 0), 0);
  const totalBytes = state.books.reduce((sum, b) => sum + (b.size_bytes || 0), 0);

  let extractedPages = 0;
  let hasProcessingData = false;
  for (const book of state.books) {
    const proc = state.processingById[book.id];
    if (proc) {
      hasProcessingData = true;
      extractedPages += proc.completed_pages || 0;
    }
  }

  dom.statBooks.textContent = totalBooks.toLocaleString();
  dom.statPages.textContent = totalPages.toLocaleString();
  dom.statSize.textContent = formatBytes(totalBytes);
  dom.statExtracted.textContent =
    totalBooks === 0
      ? "0"
      : hasProcessingData
        ? `${extractedPages.toLocaleString()} / ${totalPages.toLocaleString()}`
        : "—";
  dom.sidebarBookCount.textContent = String(totalBooks);
}

/* Library Rendering */
function renderLibrary() {
  renderStats();

  dom.globalError.hidden = !state.loadError;
  if (state.loadError) {
    dom.globalErrorTitle.textContent =
      state.loadError.status === 503 ? "Storage unavailable" : "Unable to load library";
    dom.globalErrorMessage.textContent = state.loadError.message;
  }

  dom.loadingState.hidden = !state.loading;
  if (state.loading) {
    dom.emptyState.hidden = true;
    dom.noResultsState.hidden = true;
    dom.booksGrid.hidden = true;
    dom.booksListWrap.hidden = true;
    dom.resultCount.textContent = "";
    return;
  }

  if (state.books.length === 0) {
    dom.emptyState.hidden = Boolean(state.loadError);
    dom.noResultsState.hidden = true;
    dom.booksGrid.hidden = true;
    dom.booksListWrap.hidden = true;
    dom.resultCount.textContent = "0 books";
    return;
  }

  const filtered = getFilteredBooks();
  dom.emptyState.hidden = true;
  dom.resultCount.textContent =
    filtered.length === state.books.length
      ? `${state.books.length} ${state.books.length === 1 ? "book" : "books"}`
      : `Showing ${filtered.length} of ${state.books.length}`;

  if (filtered.length === 0) {
    dom.noResultsState.hidden = false;
    dom.noResultsMessage.textContent = `No books matched "${state.searchQuery.trim()}".`;
    dom.booksGrid.hidden = true;
    dom.booksListWrap.hidden = true;
    return;
  }

  dom.noResultsState.hidden = true;
  const handlers = {
    onPreview: openPreviewModal,
    onDelete: openDeleteModal,
    onProcessingDetails: openProcessingModal,
  };

  if (state.viewMode === "grid") {
    dom.booksGrid.hidden = false;
    dom.booksListWrap.hidden = true;
    renderBooksGrid(dom.booksGrid, filtered, state.processingById, handlers);
  } else {
    dom.booksGrid.hidden = true;
    dom.booksListWrap.hidden = false;
    renderBooksList(dom.booksListBody, filtered, state.processingById, handlers);
  }
}

/* Phase 2: Processing Status Polling */
function hasActiveProcessing() {
  return state.books.some((book) => {
    const proc = state.processingById[book.id];
    return !proc || proc.status === "queued" || proc.status === "processing";
  });
}

function stopPolling() {
  if (pollTimerId !== null) {
    window.clearTimeout(pollTimerId);
    pollTimerId = null;
  }
  dom.livePollingPill.hidden = true;
}

function scheduleNextPoll() {
  stopPolling();
  if (state.books.length === 0 || !hasActiveProcessing()) {
    return;
  }
  dom.livePollingPill.hidden = false;
  pollTimerId = window.setTimeout(() => {
    refreshAllProcessing();
  }, POLL_INTERVAL_MS);
}

async function refreshAllProcessing() {
  if (state.books.length === 0) {
    stopPolling();
    return;
  }

  let catalogChanged = false;
  const currentIds = new Set(state.books.map((b) => b.id));
  for (const existingId of Object.keys(state.processingById)) {
    if (!currentIds.has(existingId)) {
      delete state.processingById[existingId];
    }
  }

  await Promise.all(
    state.books.map(async (book) => {
      try {
        const proc = await getBookProcessing(book.id);
        state.processingById[book.id] = proc;
      } catch (err) {
        if (err.status === 404) {
          catalogChanged = true;
        }
      }
    })
  );

  if (catalogChanged) {
    await loadBooks({ silent: true });
    return;
  }

  renderLibrary();
  if (state.activeProcessingBook && !dom.processingModal.hidden) {
    renderProcessingModal();
  }
  scheduleNextPoll();
}

/* API: Load Books */
async function loadBooks({ silent = false } = {}) {
  state.loading = !silent || state.books.length === 0;
  state.loadError = null;
  dom.refreshBtn.disabled = true;
  renderLibrary();

  try {
    state.books = await listBooks();
    if (state.queue.length > 0) {
      updateQueueUI();
    }
  } catch (err) {
    state.loadError = err;
    announce(`Error loading library: ${err.message}`);
  } finally {
    state.loading = false;
    dom.refreshBtn.disabled = false;
    renderLibrary();
  }

  if (!state.loadError) {
    await refreshAllProcessing();
  } else {
    stopPolling();
  }
}

/* Upload Queue */
function updateQueueUI() {
  if (state.queue.length === 0) {
    dom.uploadQueue.hidden = true;
    state.uploadError = null;
    dom.uploadError.hidden = true;
    return;
  }

  dom.uploadQueue.hidden = false;
  const evalResult = evaluateQueue(state.queue, state.books);

  dom.queueSummary.textContent = `${state.queue.length} ${
    state.queue.length === 1 ? "file" : "files"
  } selected (${formatBytes(evalResult.totalBytes)})`;

  const warningMessages = [];
  if (evalResult.hasDuplicate) {
    warningMessages.push(
      "Duplicate PDF detected. Uploads are atomic — remove duplicate files before uploading."
    );
  }
  for (const bErr of evalResult.batchErrors) {
    warningMessages.push(bErr);
  }

  if (warningMessages.length > 0) {
    dom.queueWarning.hidden = false;
    dom.queueWarningText.textContent = warningMessages.join(" ");
  } else {
    dom.queueWarning.hidden = true;
  }

  dom.uploadError.hidden = !state.uploadError;
  if (state.uploadError) {
    dom.uploadErrorTitle.textContent =
      state.uploadError.status === 409
        ? "Duplicate PDF rejected"
        : state.uploadError.status === 413
          ? "Upload too large"
          : "Upload rejected";
    dom.uploadErrorMessage.textContent = state.uploadError.message;
  }

  const spinner = dom.uploadSubmitBtn.querySelector(".btn-spinner");
  spinner.hidden = !state.uploading;
  dom.uploadSubmitLabel.textContent = state.uploading
    ? "Uploading..."
    : evalResult.isHashing
      ? "Checking files..."
      : `Upload ${state.queue.length} ${state.queue.length === 1 ? "PDF" : "PDFs"}`;
  dom.uploadSubmitBtn.disabled = state.uploading || !evalResult.canUpload;
  dom.clearQueueBtn.disabled = state.uploading;

  renderUploadQueue(dom.queueList, state.queue, removeQueueItem, state.uploading);
}

function removeQueueItem(id) {
  state.queue = state.queue.filter((item) => item.id !== id);
  state.uploadError = null;
  updateQueueUI();
}

function enqueueFiles(fileList) {
  const files = Array.from(fileList || []);
  if (files.length === 0) return;

  state.uploadError = null;
  const added = [];
  for (const file of files) {
    queueItemCounter += 1;
    const item = {
      id: queueItemCounter,
      file,
      sha256: null,
      hashing: true,
      errors: [],
      warnings: [],
      isDuplicate: false,
      status: "checking",
    };
    state.queue.push(item);
    added.push(item);
  }

  updateQueueUI();

  // Compute SHA-256 asynchronously for pre-flight duplicate warnings.
  for (const item of added) {
    computeSha256(item.file).then((hash) => {
      if (!state.queue.includes(item)) return;
      item.sha256 = hash;
      item.hashing = false;
      updateQueueUI();
    });
  }

  dom.uploadSection.scrollIntoView({ behavior: "smooth", block: "nearest" });
}

async function handleUploadSubmit() {
  const evalResult = evaluateQueue(state.queue, state.books);
  if (!evalResult.canUpload || state.uploading) return;

  state.uploading = true;
  state.uploadError = null;
  updateQueueUI();

  try {
    const addedBooks = await uploadBooks(state.queue.map((item) => item.file));
    const count = Array.isArray(addedBooks) ? addedBooks.length : state.queue.length;
    state.queue = [];
    updateQueueUI();
    showToast(`Added ${count} ${count === 1 ? "book" : "books"} to your library.`, "success");
    announce(`Added ${count} ${count === 1 ? "book" : "books"} to library.`);
    await loadBooks({ silent: true });
  } catch (err) {
    state.uploadError = err;
    updateQueueUI();
    showToast(err.message, "error");
    if (err.status === 409 || err.status === 503) {
      await loadBooks({ silent: true });
    }
  } finally {
    state.uploading = false;
    updateQueueUI();
  }
}

/* Preview Modal */
function openPreviewModal(book, triggerEl, pageNumber = null) {
  state.lastFocusedElement = triggerEl || document.activeElement;
  const baseUrl = getBookPdfUrl(book.id);
  const pdfUrl = pageNumber ? `${baseUrl}#page=${encodeURIComponent(String(pageNumber))}` : baseUrl;

  dom.previewTitle.textContent = pageNumber ? `${book.name} — Page ${pageNumber}` : book.name;
  dom.previewMeta.textContent = `${book.page_count ? book.page_count.toLocaleString() + " pages · " : ""}${
    book.size_bytes ? formatBytes(book.size_bytes) + " · " : ""
  }Edition: ${book.edition || "Not provided"} · Year: ${
    book.year !== null && book.year !== undefined ? book.year : "Not provided"
  }`;
  dom.previewOpenTab.setAttribute("href", pdfUrl);
  dom.previewIframe.setAttribute("src", pdfUrl);
  dom.previewModal.hidden = false;
  dom.previewCloseBtn.focus();
  document.body.style.overflow = "hidden";
}

function openPreviewFromSearchHit(hit, triggerEl) {
  const matchedBook = state.books.find((b) => b.id === hit.book_id) || {
    id: hit.book_id,
    name: hit.book_name,
    page_count: 0,
    size_bytes: 0,
    edition: null,
    year: null,
  };
  openPreviewModal(matchedBook, triggerEl, hit.page_number);
}

/* Processing Details & Retry Modal (Phase 2) */
function renderProcessingModal() {
  const book = state.activeProcessingBook;
  if (!book) return;
  const proc = state.processingById[book.id];

  dom.processingModalTitle.textContent = book.name;
  dom.processingModalMeta.textContent = `${book.page_count.toLocaleString()} total pages · ${formatBytes(book.size_bytes)}`;

  if (!proc) {
    dom.processingModalBadge.className = "proc-badge proc-badge-queued";
    dom.processingModalBadge.textContent = "Loading...";
    dom.processingModalPercent.textContent = "—";
    dom.processingModalProgressFill.style.width = "0%";
    dom.processingModalCounts.textContent = "Fetching current extraction status...";
    dom.processingOcrNote.hidden = true;
    dom.failedPagesSection.hidden = true;
    return;
  }

  const meta = getStatusMeta(proc.status);
  const pct = Math.max(0, Math.min(100, Math.round(proc.percentage ?? 0)));
  const failedPages = Array.isArray(proc.failed_pages) ? proc.failed_pages : [];

  dom.processingModalBadge.className = meta.badgeClass;
  dom.processingModalBadge.textContent = meta.label;
  dom.processingModalPercent.textContent = `${pct}%`;
  dom.processingModalProgressTrack.setAttribute("aria-valuenow", String(pct));
  dom.processingModalProgressFill.className = meta.fillClass;
  dom.processingModalProgressFill.style.width = `${pct}%`;
  dom.processingModalCounts.textContent = `${(proc.completed_pages ?? 0).toLocaleString()} extracted · ${failedPages.length} failed · ${(proc.total_pages ?? book.page_count).toLocaleString()} total pages`;

  if (proc.status === "processing") {
    dom.processingOcrNote.hidden = false;
    dom.processingOcrNoteText.textContent =
      "Background worker is extracting native text and running English OCR on scanned pages. Status refreshes automatically.";
  } else if (proc.status === "queued") {
    dom.processingOcrNote.hidden = false;
    dom.processingOcrNoteText.textContent =
      "This book is queued for background text extraction and OCR. Status refreshes automatically.";
  } else {
    dom.processingOcrNote.hidden = true;
  }

  dom.failedPagesSection.hidden = failedPages.length === 0;
  dom.retryAllPagesBtn.disabled = state.retrying;
  if (failedPages.length > 0) {
    renderFailedPages(dom.failedPagesList, failedPages, state.retrying, (pageNumber) => {
      handleRetryPages(book.id, pageNumber);
    });
  }
}

async function openProcessingModal(book, triggerEl) {
  state.lastFocusedElement = triggerEl || document.activeElement;
  state.activeProcessingBook = book;
  dom.processingModalError.hidden = true;
  dom.processingModal.hidden = false;
  renderProcessingModal();
  dom.processingCloseBtn.focus();
  document.body.style.overflow = "hidden";

  try {
    state.processingById[book.id] = await getBookProcessing(book.id);
    renderProcessingModal();
    renderLibrary();
  } catch (err) {
    dom.processingModalError.hidden = false;
    dom.processingModalErrorMessage.textContent = err.message;
  }
}

function closeProcessingModal() {
  if (dom.processingModal.hidden) return;
  dom.processingModal.hidden = true;
  state.activeProcessingBook = null;
  document.body.style.overflow = "";
  state.lastFocusedElement?.focus?.();
  state.lastFocusedElement = null;
}

async function handleRetryPages(bookId, pageNumber = null) {
  if (state.retrying) return;
  state.retrying = true;
  dom.processingModalError.hidden = true;
  renderProcessingModal();

  try {
    const result = await retryBookPages(bookId, pageNumber);
    const queued = result?.queued_pages ?? 0;
    if (queued > 0) {
      showToast(
        pageNumber !== null
          ? `Queued page ${pageNumber} for retry.`
          : `Queued ${queued} failed ${queued === 1 ? "page" : "pages"} for retry.`,
        "success"
      );
    } else {
      showToast("No matching failed pages were queued for retry.", "warning");
    }
    state.processingById[bookId] = await getBookProcessing(bookId);
    renderLibrary();
    scheduleNextPoll();
  } catch (err) {
    dom.processingModalError.hidden = false;
    dom.processingModalErrorMessage.textContent = err.message;
  } finally {
    state.retrying = false;
    renderProcessingModal();
  }
}

/* Keyword Search Across Extracted Pages (Phase 2) */
function renderTextSearchUI() {
  const s = state.search;
  const spinner = dom.textSearchSubmitBtn.querySelector(".btn-spinner");
  spinner.hidden = !s.loading;
  dom.textSearchSubmitBtn.disabled = s.loading;
  dom.textSearchSubmitLabel.textContent = s.loading ? "Searching..." : "Search Text";
  dom.textSearchClearBtn.hidden = !s.hasSearched && !dom.textSearchInput.value.trim();

  dom.textSearchError.hidden = !s.error;
  if (s.error) {
    dom.textSearchErrorMessage.textContent = s.error.message;
  }

  if (!s.hasSearched) {
    dom.textSearchMeta.hidden = true;
    dom.textSearchResults.hidden = true;
    dom.textSearchFooter.hidden = true;
    return;
  }

  dom.textSearchMeta.hidden = false;
  if (s.results.length === 0) {
    dom.textSearchMeta.textContent = `No extracted pages matched "${s.query}". Only completed pages are searchable.`;
    dom.textSearchResults.hidden = true;
    dom.textSearchFooter.hidden = true;
    return;
  }

  dom.textSearchMeta.textContent = `Showing ${s.results.length} matching ${
    s.results.length === 1 ? "page" : "pages"
  } for "${s.query}".`;
  dom.textSearchResults.hidden = false;
  renderSearchResults(dom.textSearchResults, s.results, s.query, openPreviewFromSearchHit);
  dom.textSearchFooter.hidden = !s.hasMore;
  dom.textSearchMoreBtn.disabled = s.loading;
}

async function runTextSearch({ append = false } = {}) {
  const query = append ? state.search.query : dom.textSearchInput.value.trim();
  if (!query) {
    state.search.error = { message: "Enter 1–200 characters to search extracted text." };
    renderTextSearchUI();
    dom.textSearchInput.focus();
    return;
  }
  if (query.length > 200) {
    state.search.error = { message: "Search query cannot exceed 200 characters." };
    renderTextSearchUI();
    return;
  }

  const nextOffset = append ? state.search.offset + state.search.limit : 0;
  state.search.loading = true;
  state.search.error = null;
  state.search.query = query;
  renderTextSearchUI();

  try {
    const batch = await searchExtractedText(query, {
      limit: state.search.limit,
      offset: nextOffset,
    });
    state.search.results = append ? [...state.search.results, ...batch] : batch;
    state.search.offset = nextOffset;
    state.search.hasMore = batch.length === state.search.limit;
    state.search.hasSearched = true;
    announce(`Found ${state.search.results.length} matching pages.`);
  } catch (err) {
    state.search.error = err;
  } finally {
    state.search.loading = false;
    renderTextSearchUI();
  }
}

function clearTextSearch() {
  state.search.query = "";
  state.search.results = [];
  state.search.error = null;
  state.search.hasSearched = false;
  state.search.offset = 0;
  state.search.hasMore = false;
  dom.textSearchInput.value = "";
  renderTextSearchUI();
  dom.textSearchInput.focus();
}

function closePreviewModal() {
  if (dom.previewModal.hidden) return;
  dom.previewModal.hidden = true;
  dom.previewIframe.setAttribute("src", "about:blank");
  document.body.style.overflow = "";
  state.lastFocusedElement?.focus?.();
  state.lastFocusedElement = null;
}

/* Delete Modal */
function openDeleteModal(book, triggerEl) {
  state.lastFocusedElement = triggerEl || document.activeElement;
  state.pendingDeleteBook = book;
  state.deleting = false;

  dom.deleteBookName.textContent = book.name;
  dom.deleteBookMeta.textContent = `${book.page_count.toLocaleString()} pages · ${formatBytes(
    book.size_bytes
  )}`;
  dom.deleteError.hidden = true;
  dom.deleteConfirmBtn.disabled = false;
  dom.deleteCancelBtn.disabled = false;
  dom.deleteConfirmBtn.querySelector(".btn-spinner").hidden = true;
  dom.deleteConfirmLabel.textContent = "Remove Book";

  dom.deleteModal.hidden = false;
  dom.deleteCancelBtn.focus();
  document.body.style.overflow = "hidden";
}

function closeDeleteModal() {
  if (dom.deleteModal.hidden || state.deleting) return;
  dom.deleteModal.hidden = true;
  state.pendingDeleteBook = null;
  document.body.style.overflow = "";
  state.lastFocusedElement?.focus?.();
  state.lastFocusedElement = null;
}

async function handleConfirmDelete() {
  const book = state.pendingDeleteBook;
  if (!book || state.deleting) return;

  state.deleting = true;
  dom.deleteError.hidden = true;
  dom.deleteConfirmBtn.disabled = true;
  dom.deleteCancelBtn.disabled = true;
  dom.deleteConfirmBtn.querySelector(".btn-spinner").hidden = false;
  dom.deleteConfirmLabel.textContent = "Removing...";

  try {
    await deleteBook(book.id);
    const removedName = book.name;
    state.deleting = false;
    closeDeleteModal();
    showToast(`Removed "${removedName}" from library.`, "success");
    announce(`Removed ${removedName}.`);
    await loadBooks({ silent: true });
  } catch (err) {
    dom.deleteError.hidden = false;
    dom.deleteErrorMessage.textContent = err.message;
    if (err.status === 404 || err.status === 503) {
      await loadBooks({ silent: true });
    }
  } finally {
    state.deleting = false;
    dom.deleteConfirmBtn.disabled = false;
    dom.deleteCancelBtn.disabled = false;
    dom.deleteConfirmBtn.querySelector(".btn-spinner").hidden = true;
    dom.deleteConfirmLabel.textContent = "Remove Book";
  }
}

/* Event Wiring */
function bindEvents() {
  // Theme toggles
  const toggleTheme = () => applyTheme(state.theme === "dark" ? "light" : "dark");
  dom.themeToggleSidebar.addEventListener("click", toggleTheme);
  dom.themeToggleTopbar.addEventListener("click", toggleTheme);

  // Sidebar collapse & mobile drawer
  dom.sidebarCollapseBtn.addEventListener("click", () => {
    saveSidebarCollapsed(!state.sidebarCollapsed);
    applySidebarState();
  });
  dom.mobileMenuBtn.addEventListener("click", () => {
    const open = !dom.appShell.classList.contains("is-mobile-menu-open");
    setMobileMenu(open);
  });
  dom.sidebarBackdrop.addEventListener("click", () => setMobileMenu(false));
  dom.navUpload.addEventListener("click", () => setMobileMenu(false));
  dom.navTextSearch.addEventListener("click", () => setMobileMenu(false));
  document.getElementById("nav-library").addEventListener("click", () => setMobileMenu(false));

  // Keyword Search (Phase 2)
  dom.textSearchForm.addEventListener("submit", (event) => {
    event.preventDefault();
    runTextSearch({ append: false });
  });
  dom.textSearchClearBtn.addEventListener("click", clearTextSearch);
  dom.textSearchMoreBtn.addEventListener("click", () => runTextSearch({ append: true }));
  dom.textSearchInput.addEventListener("input", () => {
    if (!state.search.hasSearched) {
      dom.textSearchClearBtn.hidden = !dom.textSearchInput.value.trim();
    }
  });

  // Processing Modal (Phase 2)
  dom.processingCloseBtn.addEventListener("click", closeProcessingModal);
  dom.processingDoneBtn.addEventListener("click", closeProcessingModal);
  dom.processingModal.addEventListener("click", (event) => {
    if (event.target === dom.processingModal) closeProcessingModal();
  });
  dom.processingRefreshBtn.addEventListener("click", async () => {
    if (!state.activeProcessingBook) return;
    dom.processingRefreshBtn.disabled = true;
    try {
      state.processingById[state.activeProcessingBook.id] = await getBookProcessing(
        state.activeProcessingBook.id
      );
      renderProcessingModal();
      renderLibrary();
      scheduleNextPoll();
    } catch (err) {
      dom.processingModalError.hidden = false;
      dom.processingModalErrorMessage.textContent = err.message;
    } finally {
      dom.processingRefreshBtn.disabled = false;
    }
  });
  dom.retryAllPagesBtn.addEventListener("click", () => {
    if (state.activeProcessingBook) {
      handleRetryPages(state.activeProcessingBook.id, null);
    }
  });

  // Header & Empty Actions
  dom.refreshBtn.addEventListener("click", () => loadBooks());
  dom.globalRetryBtn.addEventListener("click", () => loadBooks());
  dom.headerUploadBtn.addEventListener("click", () => dom.fileInput.click());
  dom.emptyUploadBtn.addEventListener("click", () => dom.fileInput.click());

  // Dropzone & File Input
  dom.dropzone.addEventListener("click", () => dom.fileInput.click());
  dom.dropzone.addEventListener("keydown", (event) => {
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      dom.fileInput.click();
    }
  });
  dom.fileInput.addEventListener("change", (event) => {
    enqueueFiles(event.target.files);
    dom.fileInput.value = "";
  });

  ["dragenter", "dragover"].forEach((eventName) => {
    dom.dropzone.addEventListener(eventName, (event) => {
      event.preventDefault();
      dom.dropzone.classList.add("is-dragover");
    });
  });
  ["dragleave", "drop"].forEach((eventName) => {
    dom.dropzone.addEventListener(eventName, (event) => {
      event.preventDefault();
      dom.dropzone.classList.remove("is-dragover");
    });
  });
  dom.dropzone.addEventListener("drop", (event) => {
    enqueueFiles(event.dataTransfer?.files);
  });

  // Upload Queue Actions
  dom.clearQueueBtn.addEventListener("click", () => {
    state.queue = [];
    state.uploadError = null;
    updateQueueUI();
  });
  dom.uploadSubmitBtn.addEventListener("click", handleUploadSubmit);

  // Search, Sort, View
  dom.searchInput.addEventListener("input", (event) => {
    state.searchQuery = event.target.value;
    renderLibrary();
  });
  dom.clearSearchBtn.addEventListener("click", () => {
    state.searchQuery = "";
    dom.searchInput.value = "";
    renderLibrary();
    dom.searchInput.focus();
  });
  dom.sortSelect.addEventListener("change", (event) => {
    state.sortBy = event.target.value;
    renderLibrary();
  });
  dom.viewGridBtn.addEventListener("click", () => {
    saveViewMode("grid");
    applyViewMode();
  });
  dom.viewListBtn.addEventListener("click", () => {
    saveViewMode("list");
    applyViewMode();
  });

  // Preview Modal
  dom.previewCloseBtn.addEventListener("click", closePreviewModal);
  dom.previewModal.addEventListener("click", (event) => {
    if (event.target === dom.previewModal) closePreviewModal();
  });

  // Delete Modal
  dom.deleteCancelBtn.addEventListener("click", closeDeleteModal);
  dom.deleteConfirmBtn.addEventListener("click", handleConfirmDelete);
  dom.deleteModal.addEventListener("click", (event) => {
    if (event.target === dom.deleteModal) closeDeleteModal();
  });

  // Keyboard shortcuts
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape") {
      if (!dom.previewModal.hidden) {
        closePreviewModal();
      } else if (!dom.processingModal.hidden) {
        closeProcessingModal();
      } else if (!dom.deleteModal.hidden) {
        closeDeleteModal();
      } else if (dom.appShell.classList.contains("is-mobile-menu-open")) {
        setMobileMenu(false);
      }
    }
  });
}

/* Init */
applyTheme(state.theme);
applySidebarState();
applyViewMode();
bindEvents();
loadBooks();
