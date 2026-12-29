/**
 * SpendRight AI — Deterministic 0-1 knapsack budget optimizer & creator reasoning.
 */

import { formatInr } from "./formatters.js";
import { DEFAULT_BUDGET_INR } from "./parser.js";

const RISK_WEIGHTS = {
  conservative: [0.65, 0.30, 0.05],
  balanced: [0.30, 0.55, 0.15],
  growth: [0.15, 0.50, 0.35],
};

/**
 * Compute per-creator scaled metrics strictly from creators.json fields.
 * @param {any} creator
 */
export function getScaledCreatorSlot(creator) {
  const feeCard = creator.fee_card;
  const res = creator.conflict_resolution;
  const intel = creator.influencer_intel;

  const baselinePosts = Math.max(1, Number(feeCard.baseline_posts || 3));
  const recPosts = Math.max(1, Number(res.recommended_posts || baselinePosts));
  const feeInr = Math.round(Number(res.max_allowed_fee_inr ?? feeCard.quoted_fee_inr));
  const convScale = recPosts / baselinePosts;

  const views = {
    p10: Math.round(Number(intel.expected_views.p10) * recPosts),
    p50: Math.round(Number(intel.expected_views.p50) * recPosts),
    p90: Math.round(Number(intel.expected_views.p90) * recPosts),
  };
  const conversions = {
    p10: Math.max(1, Math.round(Number(intel.expected_conversions.p10) * convScale)),
    p50: Math.max(1, Math.round(Number(intel.expected_conversions.p50) * convScale)),
    p90: Math.max(1, Math.round(Number(intel.expected_conversions.p90) * convScale)),
  };
  const revenueInr = {
    p10: Math.round(Number(intel.expected_revenue_inr.p10) * convScale),
    p50: Math.round(Number(intel.expected_revenue_inr.p50) * convScale),
    p90: Math.round(Number(intel.expected_revenue_inr.p90) * convScale),
  };

  return {
    creatorId: creator.creator_id,
    baselinePosts,
    recommendedPosts: recPosts,
    feeInr,
    views,
    conversions,
    revenueInr,
    relativeSpread: (views.p90 - views.p10) / Math.max(views.p50, 1),
  };
}

/**
 * Deterministic 0-1 knapsack optimizer over creators.json using P50 & [P10, P90] bounds.
 * @param {any[]} creators
 * @param {any} constraints
 */
export function optimizeBudget(creators, constraints) {
  const budgetInr = Math.max(0, Math.round(Number(constraints.budgetInr) || DEFAULT_BUDGET_INR));
  const [w10, w50, w90] = RISK_WEIGHTS[constraints.riskMode] || RISK_WEIGHTS.balanced;
  const unit = 1000;
  const capacity = Math.floor(budgetInr / unit);

  const excludedSet = new Set(constraints.excludedIds || []);
  const includedSet = new Set(constraints.includedIds || []);
  const prefNiches = new Set(constraints.preferredNiches || []);
  const prefTiers = new Set(constraints.preferredTiers || []);

  let perCreatorCapInr = budgetInr;
  if (Number(constraints.maxCreatorSharePct) > 0) {
    perCreatorCapInr = Math.min(perCreatorCapInr, Math.floor((budgetInr * Number(constraints.maxCreatorSharePct)) / 100));
  }
  if (Number(constraints.maxCreatorFeeInr) > 0) {
    perCreatorCapInr = Math.min(perCreatorCapInr, Math.round(Number(constraints.maxCreatorFeeInr)));
  }

  const risingPool = creators.filter((c) => {
    const slot = getScaledCreatorSlot(c);
    return !excludedSet.has(c.creator_id) && slot.feeInr <= perCreatorCapInr && c.trend_scout?.momentum_label === "Rising";
  });
  const nonFadingPool = creators.filter((c) => {
    const slot = getScaledCreatorSlot(c);
    return !excludedSet.has(c.creator_id) && slot.feeInr <= perCreatorCapInr && c.trend_scout?.momentum_label !== "Fading";
  });
  const enforceOnlyRising = Boolean(constraints.onlyRising) && risingPool.length > 0;
  const enforceAvoidFading = Boolean(constraints.avoidFading) && nonFadingPool.length > 0;
  const isConservative = constraints.riskMode === "conservative" || Boolean(constraints.saferBias);

  const forcedItems = [];
  let reservedUnits = 0;
  const optionalCandidates = [];
  const skippedCandidates = [];

  for (const creator of creators) {
    const slot = getScaledCreatorSlot(creator);
    const costUnits = Math.max(1, Math.ceil(slot.feeInr / unit));
    const isExcluded = excludedSet.has(creator.creator_id);
    const isPinned = includedSet.has(creator.creator_id);
    const isNeedsReview = creator.campaign_auditor.trust_status === "Needs Review";
    const momentum = creator.trend_scout?.momentum_label;

    if (isExcluded || (constraints.saferBias && isNeedsReview && !isPinned)) {
      skippedCandidates.push({
        creator,
        slot,
        reason: isExcluded ? "Excluded by user instruction" : "Skipped under safer [P10, P90] Verified filter",
      });
      continue;
    }

    if (!isPinned && enforceOnlyRising && momentum !== "Rising") {
      skippedCandidates.push({ creator, slot, reason: "Filtered by 'only rising' Trend Scout preference" });
      continue;
    }
    if (!isPinned && enforceAvoidFading && momentum === "Fading") {
      skippedCandidates.push({ creator, slot, reason: "Filtered by 'avoid fading trends' preference" });
      continue;
    }

    if (slot.feeInr > perCreatorCapInr || costUnits > capacity) {
      skippedCandidates.push({
        creator,
        slot,
        reason:
          perCreatorCapInr < budgetInr && slot.feeInr > perCreatorCapInr
            ? `Exceeds per-creator cap (${formatInr(perCreatorCapInr)})`
            : `Fee (${formatInr(slot.feeInr)}) exceeds budget (${formatInr(budgetInr)})`,
      });
      continue;
    }

    const reviewDiscount = creator.conflict_resolution.has_conflict
      ? creator.conflict_resolution.conflict_type === "HYPE_VS_AUDIT_REVIEW"
        ? 0.90
        : 0.75
      : 1.0;
    const blendedRev = w10 * slot.revenueInr.p10 + w50 * slot.revenueInr.p50 + w90 * slot.revenueInr.p90;
    const spreadPenalty = isConservative ? 0.35 * Math.max(0, slot.revenueInr.p90 - slot.revenueInr.p10) : 0;
    const riskAdjustedRev = Math.max(1, blendedRev - spreadPenalty);
    const nicheWeight = prefNiches.size > 0 && prefNiches.has(creator.niche) ? 1.85 : 1.0;
    const tierWeight = prefTiers.size > 0 && prefTiers.has(creator.tier) ? 1.12 : 1.0;
    const tightnessWeight = isConservative ? Math.max(0.65, 1.35 - 0.35 * slot.relativeSpread) : 1.0;

    const utility = Math.max(1, Math.round(riskAdjustedRev * reviewDiscount * nicheWeight * tierWeight * tightnessWeight));
    const entry = {
      creator,
      slot,
      costUnits,
      utility,
      roiMid: Number(creator.influencer_intel.expected_roi_multiple.p50),
    };

    if (includedSet.has(creator.creator_id)) {
      forcedItems.push(entry);
      reservedUnits += costUnits;
    } else {
      optionalCandidates.push(entry);
    }
  }

  const forcedFeeSum = forcedItems.reduce((acc, item) => acc + item.slot.feeInr, 0);
  if (reservedUnits > capacity || forcedFeeSum > budgetInr) {
    return {
      feasible: false,
      errorMessage: `Requested creators cost ${formatInr(forcedFeeSum)}, which exceeds your ${formatInr(budgetInr)} budget.`,
      budgetInr,
      totalAllocatedInr: 0,
      remainingInr: budgetInr,
      selected: [],
      notSelected: creators.map((c) => ({ creator: c, slot: getScaledCreatorSlot(c), utility: 0 })),
      totals: {
        views: { p10: 0, p50: 0, p90: 0 },
        conversions: { p10: 0, p50: 0, p90: 0 },
        revenueInr: { p10: 0, p50: 0, p90: 0 },
        roiMultiple: { p10: 0, p50: 0, p90: 0 },
      },
    };
  }

  const remCap = capacity - reservedUnits;
  optionalCandidates.sort((a, b) => a.creator.creator_id.localeCompare(b.creator.creator_id));

  const totalOptionalCost = optionalCandidates.reduce((acc, x) => acc + x.costUnits, 0);
  const chosen = [...forcedItems];
  const chosenIds = new Set(forcedItems.map((x) => x.creator.creator_id));

  if (totalOptionalCost <= remCap) {
    for (const opt of optionalCandidates) {
      chosen.push(opt);
      chosenIds.add(opt.creator.creator_id);
    }
  } else {
    const n = optionalCandidates.length;
    const dp = new Float64Array(remCap + 1);
    const keep = Array.from({ length: n }, () => new Uint8Array(remCap + 1));

    for (let i = 0; i < n; i++) {
      const { costUnits, utility } = optionalCandidates[i];
      for (let cap = remCap; cap >= costUnits; cap--) {
        const candidateVal = dp[cap - costUnits] + utility;
        if (candidateVal > dp[cap]) {
          dp[cap] = candidateVal;
          keep[i][cap] = 1;
        }
      }
    }

    let rem = remCap;
    for (let i = n - 1; i >= 0; i--) {
      if (keep[i][rem] === 1) {
        chosen.push(optionalCandidates[i]);
        chosenIds.add(optionalCandidates[i].creator.creator_id);
        rem -= optionalCandidates[i].costUnits;
      }
    }
  }

  chosen.sort((a, b) => {
    const aPref = prefNiches.has(a.creator.niche) ? 1 : 0;
    const bPref = prefNiches.has(b.creator.niche) ? 1 : 0;
    if (bPref !== aPref) return bPref - aPref;
    if (b.roiMid !== a.roiMid) return b.roiMid - a.roiMid;
    return a.creator.creator_id.localeCompare(b.creator.creator_id);
  });

  const notSelected = [
    ...optionalCandidates.filter((x) => !chosenIds.has(x.creator.creator_id)),
    ...skippedCandidates.map((s) => ({
      ...s,
      utility: 0,
      roiMid: Number(s.creator.influencer_intel.expected_roi_multiple.p50),
    })),
  ];

  const totalAllocatedInr = chosen.reduce((acc, item) => acc + item.slot.feeInr, 0);
  const totals = chosen.reduce(
    (acc, { slot }) => {
      acc.views.p10 += slot.views.p10;
      acc.views.p50 += slot.views.p50;
      acc.views.p90 += slot.views.p90;
      acc.conversions.p10 += slot.conversions.p10;
      acc.conversions.p50 += slot.conversions.p50;
      acc.conversions.p90 += slot.conversions.p90;
      acc.revenueInr.p10 += slot.revenueInr.p10;
      acc.revenueInr.p50 += slot.revenueInr.p50;
      acc.revenueInr.p90 += slot.revenueInr.p90;
      return acc;
    },
    {
      views: { p10: 0, p50: 0, p90: 0 },
      conversions: { p10: 0, p50: 0, p90: 0 },
      revenueInr: { p10: 0, p50: 0, p90: 0 },
      roiMultiple: { p10: 0, p50: 0, p90: 0 },
    }
  );

  const denom = Math.max(totalAllocatedInr, 1);
  totals.roiMultiple = {
    p10: Number((totals.revenueInr.p10 / denom).toFixed(2)),
    p50: Number((totals.revenueInr.p50 / denom).toFixed(2)),
    p90: Number((totals.revenueInr.p90 / denom).toFixed(2)),
  };

  return {
    feasible: true,
    errorMessage: null,
    budgetInr,
    totalAllocatedInr,
    remainingInr: budgetInr - totalAllocatedInr,
    selected: chosen,
    notSelected,
    totals,
  };
}
