import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import {
  MAX_SAFE_BUDGET_INR,
  buildCreatorReasons,
  buildOutreachMdFilename,
  buildShareCsvFilename,
  computePlanDiff,
  csvCell,
  decodePlanHash,
  encodePlanHash,
  formatInr,
  getGroundedNarrative,
  getRemovableConstraintChips,
  inspectCreator,
  narratePlanSummary,
  optimizeBudget,
  parseGoalText,
  parsePushbackText,
  planToCsv,
  planToOutreachMarkdown,
  popSnapshot,
  pushSnapshot,
  removeConstraintKey,
  verifyNarrativeGrounding,
} from "../../web/app.js";
import { renderValidationVisuals } from "../../web/js/charts.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "../..");
const creatorsPayload = JSON.parse(fs.readFileSync(path.join(ROOT, "web/data/creators.json"), "utf8"));
const evalPayload = JSON.parse(fs.readFileSync(path.join(ROOT, "web/data/eval_report.json"), "utf8"));
const creators = creatorsPayload.creators;

test("sunscreen college student ₹10,00,000 goal produces deterministic valid draft plan", () => {
  const goal = "We are launching a sunscreen for college students and we have ₹10,00,000";
  const constraints = parseGoalText(goal);
  assert.equal(constraints.budgetInr, 1_000_000);
  assert.ok(constraints.preferredNiches.includes("Beauty"));
  assert.ok(constraints.preferredNiches.includes("Lifestyle"));

  const planA = optimizeBudget(creators, constraints);
  const planB = optimizeBudget(creators, constraints);
  assert.deepEqual(planA, planB);
  assert.equal(planA.feasible, true);
  assert.ok(planA.totalAllocatedInr <= 1_000_000);
  assert.ok(planA.totalAllocatedInr >= 900_000);
  assert.ok(planA.totals.views.p10 <= planA.totals.views.p50);
  assert.ok(planA.totals.views.p50 <= planA.totals.views.p90);
  assert.ok(
    planA.selected.some((x) => x.creator.conflict_resolution.has_conflict),
    "Initial sunscreen draft should surface at least one conflict-resolved creator"
  );

  // Verify card reasoning blocks never emit undefined/NaN
  for (const item of planA.selected) {
    const reasons = buildCreatorReasons(item, planA, constraints);
    assert.ok(reasons.whyPicked.length > 20);
    assert.ok(reasons.whatGivenUp.length > 20);
    assert.ok(reasons.whatProvesWrong.length > 20);
    assert.ok(!reasons.whyPicked.includes("NaN"));
  }
});

test("live pushback: Cut the budget to ₹6,00,000 drops creators cleanly", () => {
  const initialConstraints = parseGoalText("We are launching a sunscreen for college students and we have ₹10,00,000");
  const initialPlan = optimizeBudget(creators, initialConstraints);

  const pushback = parsePushbackText("Cut the budget to ₹6,00,000", initialConstraints);
  assert.equal(pushback.action, "REOPTIMIZE");
  assert.equal(pushback.constraints.budgetInr, 600_000);

  const nextPlan = optimizeBudget(creators, pushback.constraints);
  assert.equal(nextPlan.feasible, true);
  assert.ok(nextPlan.totalAllocatedInr <= 600_000);

  const diff = computePlanDiff(initialPlan, nextPlan);
  assert.ok(diff.droppedIds.length >= 1);
  assert.ok(diff.budgetDeltaInr < 0);
});

test("live pushback: Why not Creator_12? inspects exact agent signals", () => {
  const constraints = parseGoalText("We are launching a sunscreen for college students and we have ₹10,00,000");
  const plan = optimizeBudget(creators, constraints);

  const pushback = parsePushbackText("Why not Creator_12?", constraints);
  assert.equal(pushback.action, "INSPECT_CREATOR");
  assert.equal(pushback.creatorId, "Creator_12");

  const info = inspectCreator("Creator_12", creators, plan);
  const expectedCreator12 = creators.find((c) => c.creator_id === "Creator_12");
  assert.ok(info !== null);
  assert.ok(expectedCreator12 !== undefined);
  assert.equal(info.creator.creator_id, "Creator_12");
  assert.equal(info.slot.feeInr, expectedCreator12.conflict_resolution.max_allowed_fee_inr);
  assert.equal(info.creator.trend_scout.momentum_label, expectedCreator12.trend_scout.momentum_label);
  assert.equal(info.creator.campaign_auditor.trust_status, expectedCreator12.campaign_auditor.trust_status);
});

test("live pushback: Swap Creator_03 for someone safer shifts to conservative Verified creators", () => {
  const constraints = parseGoalText("We are launching a sunscreen for college students and we have ₹10,00,000");
  const pushback = parsePushbackText("Swap Creator_03 for someone safer", constraints);
  assert.equal(pushback.action, "REOPTIMIZE");
  assert.ok(pushback.constraints.excludedIds.includes("Creator_03"));
  assert.equal(pushback.constraints.riskMode, "conservative");
  assert.equal(pushback.constraints.saferBias, true);

  const saferPlan = optimizeBudget(creators, pushback.constraints);
  assert.equal(saferPlan.feasible, true);
  assert.ok(saferPlan.totalAllocatedInr <= 1_000_000);
  assert.ok(saferPlan.selected.every((x) => x.creator.creator_id !== "Creator_03"));
  assert.ok(saferPlan.selected.every((x) => x.creator.campaign_auditor.trust_status === "Verified"));
});

test("numeric grounding guardrail catches hallucinated numbers and accepts deterministic summary", () => {
  const constraints = parseGoalText("We are launching a sunscreen for college students and we have ₹10,00,000");
  const plan = optimizeBudget(creators, constraints);
  const summary = narratePlanSummary(plan, constraints);

  const allowed = new Set([
    String(plan.selected.length),
    String(plan.totalAllocatedInr),
    formatInr(plan.totalAllocatedInr).replace("₹", ""),
    String(plan.remainingInr),
    formatInr(plan.remainingInr).replace("₹", ""),
    String(plan.totals.views.p10),
    plan.totals.views.p10.toLocaleString("en-IN"),
    String(plan.totals.views.p50),
    plan.totals.views.p50.toLocaleString("en-IN"),
    String(plan.totals.views.p90),
    plan.totals.views.p90.toLocaleString("en-IN"),
    plan.totals.roiMultiple.p50.toFixed(2),
    "10",
    "50",
    "1",
    "3",
    ...plan.selected.map((x) => x.creator.creator_id.split("_")[1]),
  ]);

  assert.equal(verifyNarrativeGrounding(summary, allowed).valid, true);
  const hallucinated = verifyNarrativeGrounding("This plan guarantees 99.4% ROI and ₹42,11,999 profit.", allowed);
  assert.equal(hallucinated.valid, false);
  assert.ok(hallucinated.ungrounded.includes("99.4"));
});

test("CSV export and static zero-dependency audit pass", () => {
  const constraints = parseGoalText("We are launching a sunscreen for college students and we have ₹10,00,000");
  const plan = optimizeBudget(creators, constraints);
  const csv = planToCsv(plan);
  assert.ok(csv.startsWith("creator_id,niche,tier"));
  assert.equal(csv.split("\n").length, plan.selected.length + 1);

  assert.equal(evalPayload.total_checks, 4);
  assert.equal(evalPayload.overall_status, "PASS");

  for (const rel of ["web/index.html", "web/styles.css", "web/app.js", "web/js/formatters.js", "web/js/parser.js", "web/js/optimizer.js", "web/js/reasoning.js", "web/js/narrative.js", "web/js/history.js", "web/js/share.js", "web/js/render-cards.js", "web/js/render.js"]) {
    const content = fs.readFileSync(path.join(ROOT, rel), "utf8");
    const sanitized = content.replaceAll("http://www.w3.org/2000/svg", "");
    assert.equal(/https?:\/\//i.test(sanitized), false, `External URL found in ${rel}`);
  }
});

test("pushback regression: swap X for Y, cut+keep, non-1000 ceiling, OOM clamp, and CSV neutralization", () => {
  const base = parseGoalText("Sunscreen launch with ₹10,00,000");

  const swapPair = parsePushbackText("Swap Creator_03 for Creator_05", base);
  assert.ok(swapPair.constraints.excludedIds.includes("Creator_03"));
  assert.ok(swapPair.constraints.includedIds.includes("Creator_05"));
  assert.equal(swapPair.constraints.excludedIds.includes("Creator_05"), false);

  const cutAndKeep = parsePushbackText("Cut the budget to ₹6,00,000 and keep Creator_03", base);
  assert.equal(cutAndKeep.constraints.budgetInr, 600_000);
  assert.ok(cutAndKeep.constraints.includedIds.includes("Creator_03"));
  assert.equal(cutAndKeep.constraints.excludedIds.includes("Creator_03"), false);

  const hugeGoal = parseGoalText("Spend 10000 crore on creators");
  assert.equal(hugeGoal.budgetInr, MAX_SAFE_BUDGET_INR);

  const oddCreators = [1, 2, 3].map((idx) => ({
    creator_id: `Creator_0${idx}`,
    niche: "Beauty",
    tier: "Micro",
    platform: "Instagram",
    follower_band: "50K-150K",
    fee_card: { baseline_posts: 3, quoted_fee_inr: 1499, is_simulated: true },
    trend_scout: { momentum_label: "Stable", velocity_pct: 2.0 },
    influencer_intel: {
      expected_views: { p10: 10000, p50: 15000, p90: 20000 },
      expected_conversions: { p10: 10, p50: 15, p90: 20 },
      expected_revenue_inr: { p10: 10000, p50: 15000, p90: 20000 },
      expected_roi_multiple: { p10: 1.5, p50: 2.5, p90: 3.5 },
    },
    campaign_auditor: { trust_status: "Verified", auditor_summary: "Verified" },
    conflict_resolution: { has_conflict: false, conflict_type: "NONE", allocation_cap_pct: 100, multiplier_applied: 1.0, recommended_posts: 3, max_allowed_fee_inr: 1499 },
  }));
  const oddPlan = optimizeBudget(oddCreators, { ...base, budgetInr: 2000 });
  assert.ok(oddPlan.totalAllocatedInr <= 2000);

  assert.equal(csvCell("=CMD()"), "'=CMD()");
  assert.equal(csvCell("+1+1"), "'+1+1");
  assert.equal(csvCell('He said "hi", ok'), '"He said ""hi"", ok"');
  assert.equal(buildShareCsvFilename(600_000), "spendright-plan-600000.csv");
  assert.ok(getGroundedNarrative(optimizeBudget(creators, base), base).includes("₹"));
});

test("change summary diff, undo stack, and shareable URL hash round-trip", () => {
  const initialConstraints = parseGoalText("We are launching a sunscreen for college students and we have ₹10,00,000");
  const initialPlan = optimizeBudget(creators, initialConstraints);

  const pushback = parsePushbackText("Cut the budget to ₹6,00,000", initialConstraints);
  const nextPlan = optimizeBudget(creators, pushback.constraints);
  const diff = computePlanDiff(initialPlan, nextPlan, pushback.constraints);

  assert.equal(diff.prevBudgetInr, 1_000_000);
  assert.equal(diff.nextBudgetInr, 600_000);
  assert.ok(diff.budgetDeltaInr < 0);
  assert.equal(typeof diff.uncertaintyShiftPct, "number");
  assert.ok(diff.droppedDetails.length >= 1);
  assert.ok(diff.droppedDetails[0].reason.includes("₹6,00,000"));

  // Undo stack round-trip
  let history = [];
  history = pushSnapshot(history, {
    constraints: initialConstraints,
    currentPlan: initialPlan,
    lastDiff: null,
    lastPushbackLabel: null,
    inspected: null,
  });
  assert.equal(history.length, 1);

  const { snapshot, remainingHistory } = popSnapshot(history);
  assert.equal(remainingHistory.length, 0);
  assert.equal(snapshot.constraints.budgetInr, 1_000_000);
  assert.equal(snapshot.currentPlan.totalAllocatedInr, initialPlan.totalAllocatedInr);
  assert.deepEqual(popSnapshot([]), { snapshot: null, remainingHistory: [] });

  // Shareable URL hash round-trip
  const hash = encodePlanHash(pushback.constraints);
  assert.ok(hash.startsWith("#plan="));
  const decoded = decodePlanHash(hash);
  assert.ok(decoded !== null);
  assert.equal(decoded.budgetInr, 600_000);
  assert.deepEqual(decoded.preferredNiches, initialConstraints.preferredNiches);
  assert.equal(decodePlanHash("#plan=not-valid-base64!!!"), null);
});

test("validation drawer SVG charts and ROI banner render dynamically from eval_report.json", () => {
  const html = renderValidationVisuals(evalPayload);
  const calCheck = evalPayload.checks.find((c) => c.check_id === "interval_calibration_80pct");
  const baseCheck = evalPayload.checks.find((c) => c.check_id === "baseline_comparison");
  const roiCheck = evalPayload.checks.find((c) => c.check_id === "budget_backtest_10lakh");
  const empPct = Number(calCheck.observed_metrics.empirical_coverage_pct).toFixed(1);

  assert.ok(html.includes("<svg"));
  assert.ok(html.includes("Target 80.0%"));
  assert.ok(html.includes(`${empPct}% inside [P10, P90]`));
  assert.ok(html.includes(Number(baseCheck.observed_metrics.intel_log_views_mae).toFixed(4)));
  assert.ok(html.includes(Number(baseCheck.baseline_comparison.rolling_avg_log_views_mae).toFixed(4)));
  assert.ok(html.includes(Number(baseCheck.baseline_comparison.llm_heuristic_log_views_mae).toFixed(4)));
  assert.ok(html.includes(`${Number(roiCheck.observed_metrics.spendright_realized_roi).toFixed(2)}x`));
  assert.ok(html.includes(`${Number(roiCheck.baseline_comparison.naive_most_followed_realized_roi).toFixed(2)}x`));
});

test("portfolio risk controls parse and enforce concentration caps, trend filters, and removable chips", () => {
  const goal = parseGoalText("We are launching a sunscreen for college students and we have ₹10,00,000");
  const p1 = parsePushbackText("Make it conservative with low risk and max 25% per creator", goal);
  assert.equal(p1.constraints.riskMode, "conservative");
  assert.equal(p1.constraints.saferBias, true);
  assert.equal(p1.constraints.maxCreatorSharePct, 25);
  assert.equal(p1.constraints.budgetInr, 1_000_000);

  const plan1 = optimizeBudget(creators, p1.constraints);
  assert.equal(plan1.feasible, true);
  assert.ok(plan1.selected.every((item) => item.slot.feeInr <= 250_000));

  const p2 = parsePushbackText("Cap any creator at ₹2,00,000 and avoid fading trends", p1.constraints);
  assert.equal(p2.constraints.maxCreatorFeeInr, 200_000);
  assert.equal(p2.constraints.avoidFading, true);
  const plan2 = optimizeBudget(creators, p2.constraints);
  assert.ok(plan2.selected.every((item) => item.slot.feeInr <= 200_000));
  assert.ok(plan2.selected.every((item) => item.creator.trend_scout.momentum_label !== "Fading"));

  const p3 = parsePushbackText("only rising trends", p2.constraints);
  assert.equal(p3.constraints.onlyRising, true);
  const chips = getRemovableConstraintChips(p3.constraints);
  assert.ok(chips.some((ch) => ch.key === "maxCreatorFeeInr"));
  assert.ok(chips.some((ch) => ch.key === "avoidFading"));
  assert.ok(chips.some((ch) => ch.key === "onlyRising"));

  const cleared = removeConstraintKey(p3.constraints, "onlyRising");
  assert.equal(cleared.constraints.onlyRising, false);
  const roundTrip = decodePlanHash(encodePlanHash(p3.constraints));
  assert.equal(roundTrip.maxCreatorSharePct, 25);
  assert.equal(roundTrip.avoidFading, true);
  assert.equal(roundTrip.onlyRising, true);
});

test("outreach markdown brief packet includes grounded creator details, disclosure, and checklist", () => {
  const constraints = parseGoalText("We are launching a sunscreen for college students and we have ₹10,00,000");
  const plan = optimizeBudget(creators, constraints);
  const md = planToOutreachMarkdown(plan, constraints);

  assert.equal(buildOutreachMdFilename(plan.budgetInr), "spendright-outreach-1000000.md");
  assert.ok(md.includes("# SpendRight AI — Creator Outreach Packet"));
  assert.ok(md.includes("Simulated Fee Cards Disclosure"));
  assert.ok(md.includes("ASCI / FTC Disclosure Reminder"));
  assert.ok(md.includes("UTM link issued"));
  assert.ok(md.includes("Promo code assigned"));
  assert.ok(md.includes("Actual 7-day views"));
  assert.ok(md.includes("Actual conversions"));
  for (const item of plan.selected) {
    assert.ok(md.includes(item.creator.creator_id));
  }
});
