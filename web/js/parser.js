/**
 * VouchAI — Plain-language goal & pushback parser (strictly zero forecasted numbers).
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

const NO_PLURAL_ACRONYMS = new Set(["ai", "spf", "upi", "sip", "pc"]);

function matchesWholeKeyword(lowerText, keyword) {
  const escaped = String(keyword).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const suffix = NO_PLURAL_ACRONYMS.has(keyword) ? "" : "(?:s|es)?";
  return new RegExp(`\\b${escaped}${suffix}\\b`, "i").test(lowerText);
}

function stripPerCreatorCapClauses(text) {
  return String(text || "")
    .replace(/\b(?:cap|max|limit|at most|no more than)\s+(?:any|each|single|a|per)\s+creator\s+(?:at|to|under)?\s*(?:₹|rs\.?|inr)?\s*[\d,.]+\s*(?:lakh|lakhs|lac|lacs|l|cr|crore|crores|%)?/gi, " ")
    .replace(/\b(?:max|cap|limit|at most|no more than)\s+(?:₹|rs\.?|inr)?\s*[\d,.]+\s*(?:lakh|lakhs|lac|lacs|l|cr|crore|crores|%)?\s*(?:per\s+creator|each)\b/gi, " ");
}

function applyPortfolioControls(raw, target, initialDefaults = false) {
  const lower = raw.toLowerCase();
  const isConservative = /\b(safe|safer|safer picks|conservative|steady|low[- ]?risk|protect|downside|verified only|only verified|tighter)\b/i.test(lower);
  if (isConservative) {
    target.riskMode = "conservative";
    target.saferBias = true;
  } else if (/\b(growth|upside|viral|aggressive|maximum reach)\b/i.test(lower)) {
    target.riskMode = "growth";
    target.saferBias = false;
  } else if (initialDefaults) {
    target.riskMode = "balanced";
    target.saferBias = false;
  }

  const pctMatch =
    raw.match(/\b(?:max|cap|limit|no more than|at most)\s+(?:any\s+creator|each\s+creator|creator(?:\s+share)?|single\s+creator|per\s+creator)?\s*(?:to|at|under)?\s*(\d{1,2})\s*%\s*(?:per\s+creator|each|share)?/i) ||
    raw.match(/\b(\d{1,2})\s*%\s*(?:max|cap)\s*(?:per\s+creator|each)?/i);
  if (pctMatch) {
    const pct = parseInt(pctMatch[1], 10);
    if (pct >= 5 && pct <= 100) {
      target.maxCreatorSharePct = pct;
    }
  }

  const feeCapMatch =
    raw.match(/\b(?:cap|max|limit|at most|no more than)\s+(?:any|each|single|a|per)\s+creator\s+(?:at|to|under)?\s*((?:₹|rs\.?|inr)?\s*\d[\d,]*(?:\.\d+)?(?:\s*(?:lakh|lakhs|lac|lacs|l|cr|crore|crores))?)/i) ||
    raw.match(/\b(?:max|cap|limit|at most|no more than)\s+((?:₹|rs\.?|inr)?\s*\d[\d,]*(?:\.\d+)?(?:\s*(?:lakh|lakhs|lac|lacs|l|cr|crore|crores))?)\s*(?:per\s+creator|each)\b/i);
  if (feeCapMatch && !pctMatch) {
    const perCreatorFee = extractBudgetInr(feeCapMatch[1]);
    if (perCreatorFee !== null) {
      target.maxCreatorFeeInr = perCreatorFee;
    }
  }

  if (/\b(?:avoid|no|skip|drop|exclude)\s+fading(?:\s+trends?)?\b/i.test(lower)) {
    target.avoidFading = true;
  }
  if (/\b(?:only\s+rising|rising\s+only|rising\s+trends?\s+only|rising\s+creators?\s+only)\b/i.test(lower)) {
    target.onlyRising = true;
  }
}

/**
 * Parse initial plain-language campaign goal into structured constraints.
 * @param {string} text
 */
export function parseGoalText(text) {
  const raw = String(text || "").trim();
  const lower = raw.toLowerCase();
  const budgetInr = extractBudgetInr(stripPerCreatorCapClauses(raw)) ?? DEFAULT_BUDGET_INR;

  const preferredNiches = [];
  for (const [niche, keywords] of Object.entries(NICHE_KEYWORDS)) {
    if (keywords.some((kw) => matchesWholeKeyword(lower, kw))) {
      preferredNiches.push(niche);
    }
  }

  const preferredTiers = [];
  for (const [tier, keywords] of Object.entries(TIER_KEYWORDS)) {
    if (keywords.some((kw) => matchesWholeKeyword(lower, kw))) {
      preferredTiers.push(tier);
    }
  }

  const constraints = {
    goalText: raw,
    budgetInr,
    preferredNiches,
    preferredTiers,
    riskMode: "balanced",
    saferBias: false,
    maxCreatorSharePct: null,
    maxCreatorFeeInr: null,
    avoidFading: false,
    onlyRising: false,
    excludedIds: [],
    includedIds: [],
  };
  applyPortfolioControls(raw, constraints, true);
  return constraints;
}

/**
 * Parse plain-language pushback against current constraints.
 * Handles inspection ("Why not Creator_12?"), swap ("Swap Creator_03 for Creator_05" / "someone safer"),
 * risk & concentration caps ("conservative", "max 25% per creator", "avoid fading trends"), and resets.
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
    const budgetOverride = extractBudgetInr(stripPerCreatorCapClauses(raw)) ?? DEFAULT_BUDGET_INR;
    return {
      action: "REOPTIMIZE",
      commandText: raw,
      reasonLabel: `Reset to ${formatInr(budgetOverride)}`,
      constraints: {
        ...current,
        budgetInr: budgetOverride,
        riskMode: "balanced",
        saferBias: false,
        maxCreatorSharePct: null,
        maxCreatorFeeInr: null,
        avoidFading: false,
        onlyRising: false,
        excludedIds: [],
        includedIds: [],
      },
    };
  }

  const next = {
    ...current,
    preferredNiches: [...current.preferredNiches],
    preferredTiers: [...current.preferredTiers],
    maxCreatorSharePct: current.maxCreatorSharePct ?? null,
    maxCreatorFeeInr: current.maxCreatorFeeInr ?? null,
    avoidFading: Boolean(current.avoidFading),
    onlyRising: Boolean(current.onlyRising),
    excludedIds: [...current.excludedIds],
    includedIds: [...current.includedIds],
  };

  const budgetOverride = extractBudgetInr(stripPerCreatorCapClauses(raw));
  if (budgetOverride !== null) {
    next.budgetInr = budgetOverride;
  }

  applyPortfolioControls(raw, next, false);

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

/**
 * List active portfolio constraints as removable UI chips.
 * @param {any} c
 * @returns {Array<{ key: string, label: string }>}
 */
export function getRemovableConstraintChips(c) {
  const chips = [];
  if (c.riskMode === "conservative" || c.saferBias) {
    chips.push({ key: "riskMode", label: "Conservative (spread penalized)" });
  } else if (c.riskMode === "growth") {
    chips.push({ key: "riskMode", label: "Growth upside mode" });
  }
  if (c.maxCreatorSharePct) chips.push({ key: "maxCreatorSharePct", label: `Max ${c.maxCreatorSharePct}% per creator` });
  if (c.maxCreatorFeeInr) chips.push({ key: "maxCreatorFeeInr", label: `Cap ${formatInr(c.maxCreatorFeeInr)} per creator` });
  if (c.avoidFading) chips.push({ key: "avoidFading", label: "Avoid Fading trends" });
  if (c.onlyRising) chips.push({ key: "onlyRising", label: "Only Rising trends" });
  for (const id of c.excludedIds || []) chips.push({ key: `excluded:${id}`, label: `Exclude ${id}` });
  for (const id of c.includedIds || []) chips.push({ key: `included:${id}`, label: `Keep ${id}` });
  return chips;
}

/**
 * Return cloned constraints with a single chip key cleared plus an undo-friendly label.
 * @param {any} constraints
 * @param {string} key
 */
export function removeConstraintKey(constraints, key) {
  const next = structuredClone(constraints);
  let label = key;
  if (key === "riskMode") {
    next.riskMode = "balanced";
    next.saferBias = false;
    label = "Risk posture -> Balanced P50";
  } else if (key === "maxCreatorSharePct") {
    next.maxCreatorSharePct = null;
    label = "Max creator % cap";
  } else if (key === "maxCreatorFeeInr") {
    next.maxCreatorFeeInr = null;
    label = "Per-creator fee cap";
  } else if (key === "avoidFading") {
    next.avoidFading = false;
    label = "Avoid Fading filter";
  } else if (key === "onlyRising") {
    next.onlyRising = false;
    label = "Only Rising filter";
  } else if (key.startsWith("excluded:")) {
    const cid = key.slice("excluded:".length);
    next.excludedIds = (next.excludedIds || []).filter((id) => id !== cid);
    label = `Exclusion (${cid})`;
  } else if (key.startsWith("included:")) {
    const cid = key.slice("included:".length);
    next.includedIds = (next.includedIds || []).filter((id) => id !== cid);
    label = `Pin (${cid})`;
  }
  return { constraints: next, label };
}
