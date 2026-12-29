/**
 * SpendRight AI — URL hash (#plan=...) encoder/decoder for shareable scenarios.
 */

const HASH_PREFIX = "#plan=";

function toBase64Url(str) {
  const bytes = new TextEncoder().encode(str);
  let binary = "";
  for (const b of bytes) {
    binary += String.fromCharCode(b);
  }
  return btoa(binary).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "");
}

function fromBase64Url(encoded) {
  const padded = encoded.replaceAll("-", "+").replaceAll("_", "/") + "=".repeat((4 - (encoded.length % 4)) % 4);
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new TextDecoder().decode(bytes);
}

/**
 * Encode campaign goal + budget + constraints into a compact #plan=... hash.
 * @param {any} constraints
 * @returns {string}
 */
export function encodePlanHash(constraints) {
  const payload = {
    g: String(constraints.goalText || ""),
    b: Number(constraints.budgetInr || 1_000_000),
    n: Array.isArray(constraints.preferredNiches) ? constraints.preferredNiches : [],
    t: Array.isArray(constraints.preferredTiers) ? constraints.preferredTiers : [],
    r: String(constraints.riskMode || "balanced"),
    s: Boolean(constraints.saferBias),
    mcPct: constraints.maxCreatorSharePct ? Number(constraints.maxCreatorSharePct) : null,
    mcFee: constraints.maxCreatorFeeInr ? Number(constraints.maxCreatorFeeInr) : null,
    af: Boolean(constraints.avoidFading),
    or: Boolean(constraints.onlyRising),
    ex: Array.isArray(constraints.excludedIds) ? constraints.excludedIds : [],
    inc: Array.isArray(constraints.includedIds) ? constraints.includedIds : [],
  };
  return `${HASH_PREFIX}${toBase64Url(JSON.stringify(payload))}`;
}

/**
 * Decode a #plan=... URL hash back into constraints, or null if invalid/empty.
 * @param {string} hashStr
 */
export function decodePlanHash(hashStr) {
  if (typeof hashStr !== "string" || !hashStr.startsWith(HASH_PREFIX)) {
    return null;
  }
  try {
    const raw = fromBase64Url(hashStr.slice(HASH_PREFIX.length));
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || typeof parsed.b !== "number") {
      return null;
    }
    return {
      goalText: String(parsed.g || ""),
      budgetInr: Math.max(25_000, Math.min(1_000_000_000, Math.round(parsed.b))),
      preferredNiches: Array.isArray(parsed.n) ? parsed.n.map(String) : [],
      preferredTiers: Array.isArray(parsed.t) ? parsed.t.map(String) : [],
      riskMode: ["conservative", "balanced", "growth"].includes(parsed.r) ? parsed.r : "balanced",
      saferBias: Boolean(parsed.s),
      maxCreatorSharePct: typeof parsed.mcPct === "number" ? parsed.mcPct : null,
      maxCreatorFeeInr: typeof parsed.mcFee === "number" ? parsed.mcFee : null,
      avoidFading: Boolean(parsed.af),
      onlyRising: Boolean(parsed.or),
      excludedIds: Array.isArray(parsed.ex) ? parsed.ex.map(String) : [],
      includedIds: Array.isArray(parsed.inc) ? parsed.inc.map(String) : [],
    };
  } catch {
    return null;
  }
}
