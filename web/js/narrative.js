/**
 * VouchAI — Grounded narrative builder, numeric provenance guard, and CSV/MD exports.
 */

import { csvCell, formatInr, formatInt } from "./formatters.js";

/**
 * Build deterministic whitelist of every numeric token grounded in the current plan.
 * @param {any} plan
 * @returns {Set<string>}
 */
export function buildAllowedNumberTokens(plan) {
  const allowed = new Set(["1", "3", "10", "50", "80", "90"]);
  const addNum = (n) => {
    const val = Number(n);
    if (!Number.isFinite(val)) return;
    allowed.add(String(val));
    allowed.add(String(Math.round(val)));
    allowed.add(Math.round(val).toLocaleString("en-IN"));
  };

  addNum(plan.selected.length);
  addNum(plan.budgetInr);
  addNum(plan.totalAllocatedInr);
  addNum(plan.remainingInr);
  addNum(plan.totals.views.p10);
  addNum(plan.totals.views.p50);
  addNum(plan.totals.views.p90);
  allowed.add(plan.totals.roiMultiple.p50.toFixed(2));
  allowed.add(plan.totals.roiMultiple.p10.toFixed(2));
  allowed.add(plan.totals.roiMultiple.p90.toFixed(2));

  for (const { creator, slot } of plan.selected) {
    const digits = String(creator.creator_id).split("_")[1];
    if (digits) allowed.add(digits);
    addNum(slot.feeInr);
    addNum(slot.recommendedPosts);
    addNum(slot.baselinePosts);
  }
  return allowed;
}

/**
 * Grounded narrative generator strictly from frozen AllocationPlan outputs.
 * @param {any} plan
 * @param {any} constraints
 * @returns {string}
 */
export function narratePlanSummary(plan, constraints) {
  const count = plan.selected.length;
  const reviewPicks = plan.selected.filter((x) => x.creator.campaign_auditor.trust_status === "Needs Review");
  const conflictClause = reviewPicks.length
    ? ` ${reviewPicks.map((x) => x.creator.creator_id).join(", ")} flagged "Needs Review" on historical view spikes, so VouchAI capped them at 50% (1 test post instead of 3).`
    : " Every selected creator carries Verified audit status with no statistical spike caps required.";

  const modeLabel = constraints.saferBias ? "downside-protected (P10-weighted)" : "balanced P50";
  return (
    `Allocated ${formatInr(plan.totalAllocatedInr)} across ${count} creators under a ${modeLabel} objective, ` +
    `leaving ${formatInr(plan.remainingInr)} unallocated reserve. ` +
    `Combined expected reach spans ${formatInt(plan.totals.views.p10)} to ${formatInt(plan.totals.views.p90)} views ` +
    `(P50 median ${formatInt(plan.totals.views.p50)}) with ${plan.totals.roiMultiple.p50.toFixed(2)}x projected ROI.${conflictClause}`
  );
}

/**
 * Verify every numeric token in prose exists in the deterministic whitelist.
 * @param {string} prose
 * @param {Set<string>} allowedTokens
 * @returns {{ valid: boolean, ungrounded: string[] }}
 */
export function verifyNarrativeGrounding(prose, allowedTokens) {
  const matches = String(prose || "").match(/\d[\d,]*(?:\.\d+)?/g) || [];
  const ungrounded = [];
  for (const token of matches) {
    const normalized = token.replaceAll(",", "");
    if (!allowedTokens.has(token) && !allowedTokens.has(normalized)) {
      ungrounded.push(token);
    }
  }
  return { valid: ungrounded.length === 0, ungrounded };
}

/**
 * Generate narrative and enforce runtime numeric grounding check before display.
 * @param {any} plan
 * @param {any} constraints
 * @returns {string}
 */
export function getGroundedNarrative(plan, constraints) {
  const summary = narratePlanSummary(plan, constraints);
  const check = verifyNarrativeGrounding(summary, buildAllowedNumberTokens(plan));
  if (check.valid) return summary;
  return `Allocated ${formatInr(plan.totalAllocatedInr)} across ${plan.selected.length} creators (${formatInr(plan.remainingInr)} reserve).`;
}

/**
 * Build deterministic CSV filename for the current budget.
 * @param {number} budgetInr
 * @returns {string}
 */
export function buildShareCsvFilename(budgetInr) {
  const cleanBudget = Math.max(0, Math.round(Number(budgetInr) || 0));
  return `vouchai-plan-${cleanBudget}.csv`;
}

/**
 * Build RFC-4180 CSV ledger with formula-injection protection for plan export.
 * @param {any} plan
 * @returns {string}
 */
export function planToCsv(plan) {
  const header = [
    "creator_id",
    "niche",
    "tier",
    "platform",
    "recommended_posts",
    "allocated_fee_inr",
    "is_simulated_fee",
    "views_p10",
    "views_p50",
    "views_p90",
    "roi_p50",
    "trend_scout",
    "campaign_auditor",
    "conflict_type",
  ].join(",");

  const rows = plan.selected.map(({ creator, slot }) =>
    [
      csvCell(creator.creator_id),
      csvCell(creator.niche),
      csvCell(creator.tier),
      csvCell(creator.platform),
      csvCell(slot.recommendedPosts),
      csvCell(slot.feeInr),
      csvCell(creator.fee_card.is_simulated),
      csvCell(slot.views.p10),
      csvCell(slot.views.p50),
      csvCell(slot.views.p90),
      csvCell(creator.influencer_intel.expected_roi_multiple.p50),
      csvCell(creator.trend_scout.momentum_label),
      csvCell(creator.campaign_auditor.trust_status),
      csvCell(creator.conflict_resolution.conflict_type),
    ].join(",")
  );
  return [header, ...rows].join("\n");
}

/**
 * Build deterministic Markdown outreach filename for the current budget.
 * @param {number} budgetInr
 * @returns {string}
 */
export function buildOutreachMdFilename(budgetInr) {
  const cleanBudget = Math.max(0, Math.round(Number(budgetInr) || 0));
  return `vouchai-outreach-${cleanBudget}.md`;
}

/**
 * Generate a grounded Markdown creator outreach packet & post-campaign checklist.
 * @param {any} plan
 * @param {any} constraints
 * @returns {string}
 */
export function planToOutreachMarkdown(plan, constraints) {
  const activeFlags = [];
  if (constraints.riskMode === "conservative" || constraints.saferBias) activeFlags.push("Conservative (spread penalized)");
  else if (constraints.riskMode === "growth") activeFlags.push("Growth upside");
  else activeFlags.push("Balanced P50");
  if (constraints.maxCreatorSharePct) activeFlags.push(`Max ${constraints.maxCreatorSharePct}% per creator`);
  if (constraints.maxCreatorFeeInr) activeFlags.push(`Max ${formatInr(constraints.maxCreatorFeeInr)} per creator`);
  if (constraints.avoidFading) activeFlags.push("Avoid Fading trends");
  if (constraints.onlyRising) activeFlags.push("Only Rising trends");

  const blocks = plan.selected.map(({ creator, slot }) => {
    const band = creator.fee_card?.fee_band_inr || [slot.feeInr, slot.feeInr];
    const velSign = Number(creator.trend_scout.velocity_pct) >= 0 ? "+" : "";
    return [
      `### ${creator.creator_id} (${creator.niche} · ${creator.tier} · ${creator.platform})`,
      `- **Allocated Deliverable:** ${slot.recommendedPosts} of ${slot.baselinePosts} post(s)`,
      `- **Allocated Fee (Simulated Rate Card):** ${formatInr(slot.feeInr)} (benchmark range ${formatInr(band[0])}–${formatInr(band[1])}, \`is_simulated: ${creator.fee_card.is_simulated}\`)`,
      `- **Expected Views [P10 · P50 · P90]:** ${formatInt(slot.views.p10)} · ${formatInt(slot.views.p50)} · ${formatInt(slot.views.p90)} (Simulated Median ROI ${Number(creator.influencer_intel.expected_roi_multiple.p50).toFixed(2)}x)`,
      `- **Trend Scout Status:** ${creator.trend_scout.momentum_label} (${velSign}${creator.trend_scout.velocity_pct}%)`,
      `- **Resolver Note:** ${creator.conflict_resolution.tradeoff_explanation}`,
      `- **ASCI / FTC Disclosure Reminder:** Include clear upfront paid-partnership disclosure (\`#ad\`, \`#sponsored\`, and platform Paid Partnership label) in frame/caption before go-live.`,
      `- **Post-Campaign Attribution Checklist:**`,
      `  - [ ] UTM link issued for ${creator.creator_id}: \`____________________\``,
      `  - [ ] Promo code assigned: \`____________________\``,
      `  - [ ] Actual 7-day views logged: \`__________\``,
      `  - [ ] Actual conversions recorded: \`__________\``,
    ].join("\n");
  });

  return [
    `# VouchAI — Creator Outreach Packet`,
    ``,
    `- **Campaign Goal:** ${constraints.goalText || "VouchAI Campaign"}`,
    `- **Budget Cap:** ${formatInr(plan.budgetInr)} · **Allocated:** ${formatInr(plan.totalAllocatedInr)} · **Reserve:** ${formatInr(plan.remainingInr)}`,
    `- **Active Risk Constraints:** ${activeFlags.join(" · ")}`,
    `- **Simulated Fields Disclosure:** Creator fees/rate bands, inferred follower bands, conversions, revenue, and ROI projections are simulated benchmarks (\`is_simulated: true\`); historical views, likes, and comments are real public data.`,
    ``,
    `---`,
    ``,
    blocks.join("\n\n"),
    ``,
  ].join("\n");
}

/**
 * Build deterministic JSON procurement payload for plan export.
 * @param {any} state
 */
export function buildPlanJsonPayload(state) {
  return {
    approved: state.approved,
    approved_at: state.approvedAt,
    constraints: state.constraints,
    plan: {
      budget_inr: state.currentPlan.budgetInr,
      total_allocated_inr: state.currentPlan.totalAllocatedInr,
      remaining_inr: state.currentPlan.remainingInr,
      totals: state.currentPlan.totals,
      selected_creators: state.currentPlan.selected.map(({ creator, slot }) => ({
        creator_id: creator.creator_id,
        niche: creator.niche,
        tier: creator.tier,
        recommended_posts: slot.recommendedPosts,
        allocated_fee_inr: slot.feeInr,
        is_simulated_fee: creator.fee_card.is_simulated,
        expected_views: slot.views,
        trust_status: creator.campaign_auditor.trust_status,
        conflict_type: creator.conflict_resolution.conflict_type,
      })),
    },
  };
}
