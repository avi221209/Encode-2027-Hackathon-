/**
 * SpendRight AI — Formatting, escaping, and CSV cell sanitization utilities.
 */

/**
 * Format integer/number in Indian numbering system (e.g., ₹10,00,000 or -₹4,02,000).
 * @param {number} amount
 * @returns {string}
 */
export function formatInr(amount) {
  const rounded = Math.round(Number(amount) || 0);
  if (rounded < 0) {
    return `-₹${Math.abs(rounded).toLocaleString("en-IN")}`;
  }
  return `₹${rounded.toLocaleString("en-IN")}`;
}

/**
 * Format signed INR delta (+₹3,000, -₹3,85,000, or ₹0).
 * @param {number} amount
 * @returns {string}
 */
export function formatSignedInr(amount) {
  const rounded = Math.round(Number(amount) || 0);
  if (rounded > 0) return `+₹${rounded.toLocaleString("en-IN")}`;
  if (rounded < 0) return `-₹${Math.abs(rounded).toLocaleString("en-IN")}`;
  return "₹0";
}

/**
 * Format integer count in Indian numbering system.
 * @param {number} value
 * @returns {string}
 */
export function formatInt(value) {
  const rounded = Math.round(Number(value) || 0);
  return rounded.toLocaleString("en-IN");
}

/**
 * Format compact view counts (e.g., 1.84M or 136K).
 * @param {number} value
 * @returns {string}
 */
export function formatCompactViews(value) {
  const n = Math.round(Number(value) || 0);
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(2)}M`;
  if (n >= 1_000) return `${Math.round(n / 1_000)}K`;
  return String(n);
}

/**
 * Escape HTML entities to prevent injection in templated markup.
 * @param {unknown} raw
 * @returns {string}
 */
export function escapeHtml(raw) {
  return String(raw ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

/**
 * Format a CSV cell following RFC-4180 and neutralizing spreadsheet formula prefixes.
 * @param {unknown} value
 * @returns {string}
 */
export function csvCell(value) {
  if (typeof value === "number" || typeof value === "boolean") {
    return String(value);
  }
  let str = String(value ?? "");
  if (/^[=+\-@\t\r]/.test(str)) {
    str = `'${str}`;
  }
  if (/[",\n\r]/.test(str)) {
    return `"${str.replaceAll('"', '""')}"`;
  }
  return str;
}
