/**
 * SpendRight AI — Deterministic creator reasoning, signal inspection & Before/After diffs.
 */

import { formatCompactViews, formatInr } from "./formatters.js";
import { getScaledCreatorSlot } from "./optimizer.js";

/**
 * Generate grounded plain-English reasons (Why picked / What given up / What proves it wrong).
 * @param {any} item
 * @param {any} plan
 * @param {any} constraints
 */
export function buildCreatorReasons(item, plan, constraints) {
  const { creator, slot } = item;
  const intel = creator.influencer_intel;
  const trend = creator.trend_scout;
  const audit = creator.campaign_auditor;
  const conflict = creator.conflict_resolution;

  const prefNiches = new Set(constraints.preferredNiches || []);
  const audienceMatch = prefNiches.has(creator.niche)
    ? `Matches your ${creator.niche} audience`
    : `Strong cross-niche ${creator.niche} efficiency`;
  const spreadLabel = slot.relativeSpread <= 0.55 ? "tight" : slot.relativeSpread <= 1.0 ? "moderate" : "wide";

  const whyPicked =
    `${audienceMatch} (${creator.tier}, ${creator.platform}) with ${Number(intel.expected_roi_multiple.p50).toFixed(2)}x ` +
    `median ROI, ${trend.momentum_label} momentum (${trend.velocity_pct >= 0 ? "+" : ""}${trend.velocity_pct}%), ` +
    `and a ${spreadLabel} [P10–P90] view range (${formatCompactViews(slot.views.p10)}–${formatCompactViews(slot.views.p90)}).`;

  let whatGivenUp = "";
  if (conflict.has_conflict && conflict.allocation_cap_pct === 50) {
    const savedFee = Math.max(0, Number(creator.fee_card.quoted_fee_inr) - slot.feeInr);
    whatGivenUp =
      `Gave up ${slot.baselinePosts - slot.recommendedPosts} additional posts (${formatInr(savedFee)} extra spend) ` +
      `because the 50% safety cap limits unverified spike exposure to 1 test post.`;
  } else {
    const expensiveSkipped = plan.notSelected
      .filter((x) => x.slot && x.slot.feeInr > slot.feeInr)
      .sort((a, b) => b.slot.feeInr - a.slot.feeInr)[0];
    if (expensiveSkipped) {
      const alt = expensiveSkipped.creator;
      whatGivenUp =
        `Passed on ${alt.creator_id} (${alt.niche} ${alt.tier}, ${formatInr(expensiveSkipped.slot.feeInr)}, ` +
        `${Number(alt.influencer_intel.expected_roi_multiple.p50).toFixed(2)}x ROI) to keep budget spread across higher-yield picks.`;
    } else {
      whatGivenUp = `Reserved ${formatInr(slot.feeInr)} out of ${formatInr(plan.budgetInr)} instead of holding larger unspent cash reserve.`;
    }
  }

  let whatProvesWrong = "";
  if (audit.trust_status === "Needs Review") {
    whatProvesWrong =
      `If this test post delivers near P10 (${formatCompactViews(slot.views.p10)} views / ${slot.conversions.p10} conversions) ` +
      `with thin organic comments, do not scale to the full ${slot.baselinePosts}-post package.`;
  } else if (trend.momentum_label === "Fading") {
    whatProvesWrong =
      `4-week views are cooling (${trend.velocity_pct}%); if reach drops below P10 (${formatCompactViews(slot.views.p10)}), pause follow-on posts.`;
  } else {
    whatProvesWrong =
      `If sponsored-post conversion falls below the P10 floor (${slot.conversions.p10} conversions / ` +
      `${formatInr(slot.revenueInr.p10)} revenue), real ROI would trail the ${Number(intel.expected_roi_multiple.p10).toFixed(2)}x downside bound.`;
  }

  return { whyPicked, whatGivenUp, whatProvesWrong };
}

/**
 * Inspect why a specific creator was selected or skipped ("Why not Creator_12?").
 * @param {string} creatorId
 * @param {any[]} creators
 * @param {any} plan
 */
export function inspectCreator(creatorId, creators, plan) {
  const creator = creators.find((c) => c.creator_id === creatorId);
  if (!creator) return null;

  const slot = getScaledCreatorSlot(creator);
  const selectedEntry = plan.selected.find((x) => x.creator.creator_id === creatorId);
  const minSelectedRoi = plan.selected.length
    ? Math.min(...plan.selected.map((x) => Number(x.creator.influencer_intel.expected_roi_multiple.p50)))
    : 0;

  let verdict = "";
  if (selectedEntry) {
    verdict = `${creatorId} IS already selected in your current plan (${formatInr(slot.feeInr)} for ${slot.recommendedPosts} posts).`;
  } else if (slot.feeInr > plan.budgetInr) {
    verdict = `${creatorId} costs ${formatInr(slot.feeInr)}, which exceeds your total ${formatInr(plan.budgetInr)} budget.`;
  } else {
    verdict =
      `${creatorId} (${creator.niche} ${creator.tier}) costs ${formatInr(slot.feeInr)} with ` +
      `${Number(creator.influencer_intel.expected_roi_multiple.p50).toFixed(2)}x median ROI (${formatInr(slot.revenueInr.p50)} P50 revenue). ` +
      `At ${formatInr(plan.budgetInr)}, the knapsack optimizer favored higher ROI-per-rupee creators (selected floor ${minSelectedRoi.toFixed(2)}x) ` +
      `and stronger audience alignment.`;
  }

  return { creator, slot, isSelected: Boolean(selectedEntry), verdict };
}

/**
 * Compute deterministic Before vs. After plan diff after pushback.
 * Includes budget delta, P50 views delta, 80% uncertainty shift, and 1-line creator reasons.
 * @param {any} prevPlan
 * @param {any} nextPlan
 * @param {any} [nextConstraints]
 */
export function computePlanDiff(prevPlan, nextPlan, nextConstraints = {}) {
  const prevMap = new Map(prevPlan.selected.map((x) => [x.creator.creator_id, x]));
  const nextMap = new Map(nextPlan.selected.map((x) => [x.creator.creator_id, x]));
  const excludedSet = new Set(nextConstraints.excludedIds || []);

  const droppedIds = [...prevMap.keys()].filter((id) => !nextMap.has(id));
  const addedIds = [...nextMap.keys()].filter((id) => !prevMap.has(id));

  const droppedDetails = droppedIds.map((id) => {
    const prevItem = prevMap.get(id);
    const feeStr = prevItem ? formatInr(prevItem.slot.feeInr) : "";
    let reason = `Reallocated away from ${feeStr} slot for higher-fit efficiency`;
    if (excludedSet.has(id)) {
      reason = "Excluded by your pushback";
    } else if (nextConstraints.saferBias && prevItem?.creator.campaign_auditor.trust_status === "Needs Review") {
      reason = "Replaced under safer Verified-only filter";
    } else if (nextPlan.budgetInr < prevPlan.budgetInr) {
      reason = `Dropped to fit tighter ${formatInr(nextPlan.budgetInr)} budget`;
    }
    return { creatorId: id, reason };
  });

  const addedDetails = addedIds.map((id) => {
    const nextItem = nextMap.get(id);
    const roi = nextItem ? Number(nextItem.creator.influencer_intel.expected_roi_multiple.p50).toFixed(2) : "0.00";
    const trust = nextItem?.creator.campaign_auditor.trust_status || "Verified";
    return {
      creatorId: id,
      reason: `Added (${roi}x P50 ROI, ${trust}) to optimize new constraints`,
    };
  });

  const adjustedDetails = [];
  for (const [id, nextItem] of nextMap.entries()) {
    const prevItem = prevMap.get(id);
    if (prevItem && prevItem.slot.recommendedPosts !== nextItem.slot.recommendedPosts) {
      adjustedDetails.push({
        creatorId: id,
        reason: `Post count adjusted ${prevItem.slot.recommendedPosts} → ${nextItem.slot.recommendedPosts}`,
      });
    } else if (nextItem.creator.conflict_resolution.has_conflict && nextItem.slot.recommendedPosts < nextItem.slot.baselinePosts) {
      adjustedDetails.push({
        creatorId: id,
        reason: `Held at ${nextItem.slot.recommendedPosts}/${nextItem.slot.baselinePosts} posts (50% review cap)`,
      });
    }
  }

  const prevSpread = (prevPlan.totals.views.p90 - prevPlan.totals.views.p10) / Math.max(prevPlan.totals.views.p50, 1);
  const nextSpread = (nextPlan.totals.views.p90 - nextPlan.totals.views.p10) / Math.max(nextPlan.totals.views.p50, 1);
  const uncertaintyShiftPct = Math.round(((nextSpread - prevSpread) / Math.max(prevSpread, 1e-6)) * 100);

  return {
    prevBudgetInr: prevPlan.budgetInr,
    nextBudgetInr: nextPlan.budgetInr,
    prevAllocatedInr: prevPlan.totalAllocatedInr,
    nextAllocatedInr: nextPlan.totalAllocatedInr,
    droppedIds,
    addedIds,
    droppedDetails,
    addedDetails,
    adjustedDetails,
    budgetDeltaInr: nextPlan.totalAllocatedInr - prevPlan.totalAllocatedInr,
    viewsP50Delta: nextPlan.totals.views.p50 - prevPlan.totals.views.p50,
    viewsP10Delta: nextPlan.totals.views.p10 - prevPlan.totals.views.p10,
    uncertaintyShiftPct,
  };
}
