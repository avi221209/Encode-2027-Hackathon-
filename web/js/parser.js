/**
 * SpendRight AI — Plain-language goal & pushback parser (strictly zero forecasted numbers).
 */

import { formatInr } from "./formatters.js";

export const DEFAULT_BUDGET_INR = 1_000_000;
export const MAX_SAFE_BUDGET_INR = 1_000_000_000; // ₹100 Cr upper safety ceiling

const NICHE_KEYWORDS = {
  Beauty: ["sunscreen", "spf", "skincare", "skin", "beauty", "makeup", "cosmetic", "serum", "glow"],
  Lifestyle: ["college", "student", "students", "campus", "lifestyle", "fashion", "hostel", "daily"],
  Tech: ["tech", "gadget", "phone", "laptop", "ai", "software", "app", "productivity", "electronics"],
  Finance: ["finance", "fintech", "upi", "bank", "invest", "sip", "tax", "credit", "money"],
  Food: ["food", "snack", "drink", "beverage", "coffee", "protein", "kitchen", "recipe"],
  Gaming: ["gaming", "game", "esports", "stream", "console", "pc", "mobile game"],
};

const TIER_KEYWORDS = {
  Nano: ["college", "student", "students", "campus", "grassroots", "nano"],
  Micro: ["college", "student", "students", "campus", "micro", "niche", "community"],
};

function clampBudget(val) {
  const rounded = Math.round(val / 1000) * 1000;
  return Math.min(MAX_SAFE_BUDGET_INR, Math.max(25_000, rounded));
}

/**
 * Parse a user-entered INR budget (supports ₹10,00,000, 6 lakh, 600000, 1.2 cr).
 * @param {string} text
 * @returns {number | null}
 */
export function extractBudgetInr(text) {
  const lower = String(text || "").toLowerCase();

  const lakhMatch = lower.match(/(?:₹|rs\.?|inr)?\s*(\d+(?:\.\d+)?)\s*(?:lakh|lakhs|lac|lacs|l)\b/i);
  if (lakhMatch) {
    const val = Math.round(parseFloat(lakhMatch[1]) * 100_000);
    if (val >= 25_000) return clampBudget(val);
  }

  const crMatch = lower.match(/(?:₹|rs\.?|inr)?\s*(\d+(?:\.\d+)?)\s*(?:cr|crore|crores)\b/i);
  if (crMatch) {
    const val = Math.round(parseFloat(crMatch[1]) * 10_000_000);
    if (val >= 25_000) return clampBudget(val);
  }

  const rupeeMatch =
    lower.match(/(?:₹|rs\.?|inr)\s*([\d,]{4,14})/i) ||
    lower.match(/\b(\d{1,2}(?:,\d{2}){1,3},\d{3}|\d{5,9})\b/);
  if (rupeeMatch) {
    const digits = rupeeMatch[1].replaceAll(",", "");
    const parsed = parseInt(digits, 10);
    if (Number.isFinite(parsed) && parsed >= 25_000) {
      return clampBudget(parsed);
    }
  }
  return null;
}

/**
 * Normalize creator ID tokens like "creator_12", "Creator 12", "Creator_03".
 * @param {string} text
 * @returns {string[]}
 */
export function extractCreatorIds(text) {
  const matches = String(text || "").matchAll(/creator[_\s-]?(\d{1,2})/gi);
  const ids = new Set();
  for (const m of matches) {
    const num = parseInt(m[1], 10);
    if (num >= 1 && num <= 99) {
      ids.add(`Creator_${String(num).padStart(2, "0")}`);
    }
  }
  return [...ids];
}

/**
 * Parse initial plain-language campaign goal into structured constraints.
 * @param {string} text
 */
export function parseGoalText(text) {
  const raw = String(text || "").trim();
  const lower = raw.toLowerCase();
  const budgetInr = extractBudgetInr(raw) ?? DEFAULT_BUDGET_INR;

  const preferredNiches = [];
  for (const [niche, keywords] of Object.entries(NICHE_KEYWORDS)) {
    if (keywords.some((kw) => lower.includes(kw))) {
      preferredNiches.push(niche);
    }
  }

  const preferredTiers = [];
  for (const [tier, keywords] of Object.entries(TIER_KEYWORDS)) {
    if (keywords.some((kw) => lower.includes(kw))) {
      preferredTiers.push(tier);
    }
  }

  let riskMode = "balanced";
  let saferBias = false;
  if (/\b(safe|safer|conservative|steady|low[- ]?risk|protect|downside|verified only|only verified)\b/i.test(lower)) {
    riskMode = "conservative";
    saferBias = true;
  } else if (/\b(growth|upside|viral|aggressive|maximum reach)\b/i.test(lower)) {
    riskMode = "growth";
  }

  return {
    goalText: raw,
    budgetInr,
    preferredNiches,
    preferredTiers,
    riskMode,
    saferBias,
    excludedIds: [],
    includedIds: [],
  };
}

/**
 * Parse plain-language pushback against current constraints.
 * Handles inspection ("Why not Creator_12?"), swap ("Swap Creator_03 for Creator_05" / "someone safer"),
 * budget adjustments ("Cut the budget to ₹6,00,000 and keep Creator_03"), and resets.
 * @param {string} text
 * @param {ReturnType<typeof parseGoalText>} current
 */
export function parsePushbackText(text, current) {
  const raw = String(text || "").trim();
  const lower = raw.toLowerCase();
  const mentionedCreators = extractCreatorIds(raw);

  if (/\b(why\s+not|why\s+wasn't|why\s+did|inspect|explain|tell me about)\b/i.test(lower) && mentionedCreators.length > 0) {
    return {
      action: "INSPECT_CREATOR",
      creatorId: mentionedCreators[0],
      commandText: raw,
      constraints: { ...current },
    };
  }

  if (/\breset\b/i.test(lower)) {
    const budgetOverride = extractBudgetInr(raw) ?? DEFAULT_BUDGET_INR;
    return {
      action: "REOPTIMIZE",
      commandText: raw,
      reasonLabel: `Reset to ${formatInr(budgetOverride)}`,
      constraints: {
        ...current,
        budgetInr: budgetOverride,
        riskMode: "balanced",
        saferBias: false,
        excludedIds: [],
        includedIds: [],
      },
    };
  }

  const next = {
    ...current,
    preferredNiches: [...current.preferredNiches],
    preferredTiers: [...current.preferredTiers],
    excludedIds: [...current.excludedIds],
    includedIds: [...current.includedIds],
  };

  const budgetOverride = extractBudgetInr(raw);
  if (budgetOverride !== null) {
    next.budgetInr = budgetOverride;
  }

  if (/\b(safer|safe|conservative|tighter|steady|verified only|lower risk)\b/i.test(lower)) {
    next.riskMode = "conservative";
    next.saferBias = true;
  } else if (/\b(growth|upside|aggressive|viral)\b/i.test(lower)) {
    next.riskMode = "growth";
    next.saferBias = false;
  }

  const swapMatch = raw.match(/\b(?:swap|replace)\s+(creator[_\s-]?\d{1,2})\s+(?:for|with)\s+(creator[_\s-]?\d{1,2})/i);
  if (swapMatch) {
    const [outId] = extractCreatorIds(swapMatch[1]);
    const [inId] = extractCreatorIds(swapMatch[2]);
    if (outId && !next.excludedIds.includes(outId)) {
      next.excludedIds.push(outId);
    }
    if (outId) {
      next.includedIds = next.includedIds.filter((id) => id !== outId);
    }
    if (inId && !next.includedIds.includes(inId)) {
      next.includedIds.push(inId);
    }
    if (inId) {
      next.excludedIds = next.excludedIds.filter((id) => id !== inId);
    }
  } else if (mentionedCreators.length > 0) {
    for (const cid of mentionedCreators) {
      const keepPattern = new RegExp(`\\b(?:include|add|keep|force|use)\\b[^.;]*${cid}`, "i");
      const dropPattern = new RegExp(`\\b(?:swap|replace|drop|remove|exclude|skip|without)\\b[^.;]*${cid}`, "i");
      if (keepPattern.test(raw) && !dropPattern.test(raw)) {
        if (!next.includedIds.includes(cid)) next.includedIds.push(cid);
        next.excludedIds = next.excludedIds.filter((id) => id !== cid);
      } else if (dropPattern.test(raw) || /\b(?:swap|replace|drop|remove|exclude|skip|without)\b/i.test(lower)) {
        if (!next.excludedIds.includes(cid)) next.excludedIds.push(cid);
        next.includedIds = next.includedIds.filter((id) => id !== cid);
      } else if (/\b(?:include|add|keep|force|use)\b/i.test(lower)) {
        if (!next.includedIds.includes(cid)) next.includedIds.push(cid);
        next.excludedIds = next.excludedIds.filter((id) => id !== cid);
      }
    }
  }

  return {
    action: "REOPTIMIZE",
    commandText: raw,
    reasonLabel: raw,
    constraints: next,
  };
}
