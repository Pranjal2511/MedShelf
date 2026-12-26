/**
 * Client-side validation limits and SHA-256 duplicate pre-check.
 * Mirrors API.md defaults; server remains the final source of truth.
 */

export const MIB = 1024 * 1024;
export const MAX_FILES = 20;
export const MAX_FILE_BYTES = 100 * MIB;
export const MAX_REQUEST_BYTES = 301 * MIB;

const FORBIDDEN_CHARS = /[/\\:*?"<>|]/;

/**
 * Validate a filename against backend rules.
 * @param {string} rawName
 * @returns {string|null} Error message or null if valid.
 */
export function validateFilename(rawName) {
  const name = (rawName || "").trim();
  if (!name.toLowerCase().endsWith(".pdf")) {
    return "Must have a .pdf extension.";
  }
  if (!name.slice(0, -4).trim()) {
    return "Filename cannot be empty.";
  }
  if (name.length > 255) {
    return "Filename exceeds 255 characters.";
  }
  if (FORBIDDEN_CHARS.test(name)) {
    return "Filename contains unsupported characters.";
  }
  return null;
}

/**
 * Compute lowercase hex SHA-256 using Web Crypto API.
 * Returns null if Web Crypto is unavailable or hashing fails.
 * @param {File} file
 * @returns {Promise<string|null>}
 */
export async function computeSha256(file) {
  if (!globalThis.crypto?.subtle) {
    return null;
  }
  try {
    const buffer = await file.arrayBuffer();
    const digest = await globalThis.crypto.subtle.digest("SHA-256", buffer);
    const bytes = new Uint8Array(digest);
    let hex = "";
    for (let i = 0; i < bytes.length; i += 1) {
      hex += bytes[i].toString(16).padStart(2, "0");
    }
    return hex;
  } catch {
    return null;
  }
}

/**
 * Re-evaluate every item in the upload queue against current library books
 * and sibling items in the batch.
 * @param {Array<object>} queue
 * @param {Array<object>} libraryBooks
 */
export function evaluateQueue(queue, libraryBooks) {
  const libraryByHash = new Map();
  const libraryByName = new Map();

  for (const book of libraryBooks) {
    if (book.sha256) libraryByHash.set(book.sha256.toLowerCase(), book);
    const key = book.name.toLowerCase();
    if (!libraryByName.has(key)) libraryByName.set(key, book);
  }

  const seenHashes = new Map();
  let totalBytes = 0;

  for (const item of queue) {
    const errors = [];
    const warnings = [];
    const file = item.file;
    totalBytes += file.size;

    const nameError = validateFilename(file.name);
    if (nameError) errors.push(nameError);

    if (file.size === 0) {
      errors.push("File is empty.");
    } else if (file.size > MAX_FILE_BYTES) {
      errors.push(`Exceeds ${formatBytes(MAX_FILE_BYTES)} file limit.`);
    }

    const mime = (file.type || "").split(";", 1)[0].trim().toLowerCase();
    if (mime && mime !== "application/pdf" && mime !== "application/octet-stream") {
      errors.push(`Unsupported file type (${mime}).`);
    }

    if (item.sha256) {
      const existing = libraryByHash.get(item.sha256);
      if (existing) {
        warnings.push(`Duplicate of "${existing.name}" already in library.`);
      } else if (seenHashes.has(item.sha256)) {
        warnings.push(`Duplicate of "${seenHashes.get(item.sha256)}" in this batch.`);
      } else {
        seenHashes.set(item.sha256, file.name);
      }
    }

    if (!item.sha256 || !libraryByHash.has(item.sha256)) {
      const sameName = libraryByName.get(file.name.toLowerCase());
      if (sameName && sameName.sha256 !== item.sha256) {
        warnings.push("Same filename exists in library (different content allowed).");
      }
    }

    item.errors = errors;
    item.warnings = warnings;
    item.isDuplicate = warnings.some((w) => w.startsWith("Duplicate of "));
    item.status =
      errors.length > 0
        ? "error"
        : item.isDuplicate
          ? "duplicate"
          : warnings.length > 0
            ? "warning"
            : item.hashing
              ? "checking"
              : "ready";
  }

  const batchErrors = [];
  if (queue.length > MAX_FILES) {
    batchErrors.push(`Too many files selected (${queue.length}/${MAX_FILES}). Remove extra files to upload.`);
  }
  if (totalBytes > MAX_REQUEST_BYTES) {
    batchErrors.push(
      `Total batch size (${formatBytes(totalBytes)}) exceeds the ${formatBytes(MAX_REQUEST_BYTES)} limit.`
    );
  }

  const hasDuplicate = queue.some((item) => item.isDuplicate);
  const hasError = queue.some((item) => item.errors.length > 0);
  const isHashing = queue.some((item) => item.hashing);

  return {
    totalBytes,
    batchErrors,
    hasDuplicate,
    hasError,
    isHashing,
    canUpload:
      queue.length > 0 &&
      !isHashing &&
      !hasError &&
      !hasDuplicate &&
      batchErrors.length === 0,
  };
}

/**
 * Format bytes into human-readable units.
 * @param {number} bytes
 * @returns {string}
 */
export function formatBytes(bytes) {
  if (!Number.isFinite(bytes) || bytes < 0) return "0 B";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < MIB) return `${(bytes / 1024).toFixed(1)} KiB`;
  if (bytes < 1024 * MIB) return `${(bytes / MIB).toFixed(1)} MiB`;
  return `${(bytes / (1024 * MIB)).toFixed(2)} GiB`;
}

/**
 * Format UTC ISO date string for display.
 * @param {string} isoString
 * @returns {string}
 */
export function formatDate(isoString) {
  if (!isoString) return "Not provided";
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) return "Not provided";
  return new Intl.DateTimeFormat(undefined, {
    year: "numeric",
    month: "short",
    day: "numeric",
  }).format(date);
}
