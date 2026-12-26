/**
 * Centralized UI state and localStorage persistence helpers.
 */

const STORAGE_KEYS = {
  theme: "medshelf-theme",
  view: "medshelf-view",
  sidebarCollapsed: "medshelf-sidebar-collapsed",
};

function readStorage(key, fallback) {
  try {
    const value = localStorage.getItem(key);
    return value !== null ? value : fallback;
  } catch {
    return fallback;
  }
}

export function writeStorage(key, value) {
  try {
    localStorage.setItem(key, value);
  } catch {
    // Ignore storage quota or privacy-mode errors.
  }
}

export const state = {
  books: [],
  loading: false,
  loadError: null,
  searchQuery: "",
  sortBy: "newest",
  viewMode: readStorage(STORAGE_KEYS.view, "grid") === "list" ? "list" : "grid",
  sidebarCollapsed: readStorage(STORAGE_KEYS.sidebarCollapsed, "false") === "true",
  theme: document.documentElement.getAttribute("data-theme") === "dark" ? "dark" : "light",
  queue: [],
  uploading: false,
  uploadError: null,
  pendingDeleteBook: null,
  deleting: false,
  lastFocusedElement: null,
  // Phase 2 state
  processingById: {},
  activeProcessingBook: null,
  retrying: false,
  search: {
    query: "",
    results: [],
    loading: false,
    error: null,
    hasSearched: false,
    offset: 0,
    limit: 25,
    hasMore: false,
  },
};

export function saveTheme(theme) {
  state.theme = theme;
  writeStorage(STORAGE_KEYS.theme, theme);
}

export function saveViewMode(viewMode) {
  state.viewMode = viewMode;
  writeStorage(STORAGE_KEYS.view, viewMode);
}

export function saveSidebarCollapsed(collapsed) {
  state.sidebarCollapsed = collapsed;
  writeStorage(STORAGE_KEYS.sidebarCollapsed, String(collapsed));
}

export function getFilteredBooks() {
  const query = state.searchQuery.trim().toLowerCase();
  const filtered = query
    ? state.books.filter((book) => {
        const haystack = [
          book.name,
          book.edition || "",
          book.year !== null && book.year !== undefined ? String(book.year) : "",
          book.sha256 || "",
          book.id || "",
        ]
          .join(" ")
          .toLowerCase();
        return haystack.includes(query);
      })
    : [...state.books];

  filtered.sort((a, b) => {
    switch (state.sortBy) {
      case "oldest":
        return new Date(a.added_at).getTime() - new Date(b.added_at).getTime();
      case "title-asc":
        return a.name.localeCompare(b.name, undefined, { sensitivity: "base" });
      case "title-desc":
        return b.name.localeCompare(a.name, undefined, { sensitivity: "base" });
      case "pages-desc":
        return (b.page_count || 0) - (a.page_count || 0);
      case "size-desc":
        return (b.size_bytes || 0) - (a.size_bytes || 0);
      case "newest":
      default:
        return new Date(b.added_at).getTime() - new Date(a.added_at).getTime();
    }
  });

  return filtered;
}
