/**
 * VouchAI — Creator allocation cards & expandable 3-agent debate renderer.
 */

import { escapeHtml, formatCompactViews, formatInr, formatInt } from "./formatters.js";
import { buildCreatorReasons } from "./reasoning.js";

function renderAgentDebatePanel(creator) {
  const trend = creator.trend_scout;
  const intel = creator.influencer_intel;
  const audit = creator.campaign_auditor;
  const conflict = creator.conflict_resolution;

  const velSign = Number(trend.velocity_pct) >= 0 ? "+" : "";
  const lift = intel.engagement_lift;
  const rulingText = conflict.has_conflict
    ? conflict.conflict_type === "HYPE_VS_AUDIT_REVIEW"
      ? `Capped to 1 test post (50%) despite ${trend.momentum_label} trend because of statistical engagement spike (${conflict.allocation_cap_pct}% cap).`
      : conflict.tradeoff_explanation
    : `Consensus: all 3 agents cleared full ${conflict.baseline_posts}-post allocation.`;

  return `
    <details class="sr-debate">
      <summary class="sr-debate__summary">See how the 3 agents voted</summary>
      <div class="sr-debate__body">
        <div class="sr-debate__row">
          <span class="sr-debate__agent">Trend Scout</span>
          <span class="sr-debate__detail">
            <strong>${escapeHtml(trend.momentum_label)}</strong> (<span class="num">${escapeHtml(velSign + trend.velocity_pct)}%</span> slope:
            4-wk avg <span class="num">${escapeHtml(formatInt(trend.rolling_4w_avg_views))}</span> vs.
            12-wk <span class="num">${escapeHtml(formatInt(trend.rolling_12w_avg_views))}</span> views)
          </span>
        </div>
        <div class="sr-debate__row">
          <span class="sr-debate__agent">Influencer Intel</span>
          <span class="sr-debate__detail">
            Lift vs. baseline <span class="num">[${escapeHtml(Number(lift.p10).toFixed(2))}x · ${escapeHtml(Number(lift.p50).toFixed(2))}x · ${escapeHtml(Number(lift.p90).toFixed(2))}x]</span>
            · ${escapeHtml(intel.confidence_tier)} confidence (<span class="num">${escapeHtml(intel.historical_campaigns_count)}</span> historical posts)
          </span>
        </div>
        <div class="sr-debate__row">
          <span class="sr-debate__agent">Campaign Auditor</span>
          <span class="sr-debate__detail">
            <strong>${escapeHtml(audit.trust_status)}</strong> · max z=<span class="num">${escapeHtml(audit.z_score_max)}</span>,
            IQR spikes=<span class="num">${escapeHtml(audit.iqr_outlier_count)}</span>, ${escapeHtml(audit.brand_fit_tag)} —
            ${escapeHtml(audit.auditor_summary)}
          </span>
        </div>
        <div class="sr-debate__ruling ${conflict.has_conflict ? "sr-debate__ruling--conflict" : ""}">
          <strong>Resolver Ruling:</strong> ${escapeHtml(rulingText)}
        </div>
      </div>
    </details>
  `;
}

/**
 * Render all selected creator cards into #creator-grid and bind Drop handlers.
 * @param {HTMLElement} gridEl
 * @param {any} plan
 * @param {any} constraints
 * @param {(command: string) => void} onDropCreator
 */
export function renderCreatorCards(gridEl, plan, constraints, onDropCreator) {
  const maxViewsInPlan = Math.max(1, ...plan.selected.map((x) => x.slot.views.p90));

  gridEl.innerHTML = plan.selected
    .map((item) => {
      const { creator, slot } = item;
      const trend = creator.trend_scout;
      const audit = creator.campaign_auditor;
      const conflict = creator.conflict_resolution;
      const intel = creator.influencer_intel;
      const isNeedsReview = audit.trust_status === "Needs Review";
      const isCapped = conflict.has_conflict && Number(conflict.allocation_cap_pct) < 100;

      const leftPct = Math.max(2, Math.min(92, (slot.views.p10 / maxViewsInPlan) * 100));
      const widthPct = Math.max(4, Math.min(100 - leftPct, ((slot.views.p90 - slot.views.p10) / maxViewsInPlan) * 100));
      const medianPct = Math.max(leftPct, Math.min(leftPct + widthPct, (slot.views.p50 / maxViewsInPlan) * 100));
      const trendClass = trend.momentum_label === "Rising" ? "sr-badge--rising" : trend.momentum_label === "Fading" ? "sr-badge--fading" : "sr-badge--stable";
      const velSign = Number(trend.velocity_pct) >= 0 ? "+" : "";
      const reasons = buildCreatorReasons(item, plan, constraints);

      const conflictMarkup = conflict.has_conflict
        ? `<div class="sr-conflict-callout">
             <span class="sr-conflict-callout__title">Agent Conflict Resolution · Capped at <span class="num">${escapeHtml(conflict.allocation_cap_pct)}%</span></span>
             <span>${escapeHtml(conflict.tradeoff_explanation)}</span>
           </div>`
        : "";

      return `
        <article class="sr-creator-card ${isCapped ? "sr-creator-card--capped" : ""}">
          <div class="sr-creator-card__top">
            <div>
              <h3 class="sr-creator-card__id num">${escapeHtml(creator.creator_id)}</h3>
              <div class="sr-creator-card__meta">${escapeHtml(creator.niche)} · ${escapeHtml(creator.tier)} · ${escapeHtml(creator.platform)} (${escapeHtml(creator.follower_band)} est. sim.)</div>
            </div>
            <div class="sr-creator-card__fee-block">
              <div class="sr-creator-card__fee num">${escapeHtml(formatInr(slot.feeInr))}</div>
              <div class="sr-creator-card__posts"><span class="num">${escapeHtml(slot.recommendedPosts)}</span> of <span class="num">${escapeHtml(slot.baselinePosts)}</span> posts</div>
            </div>
          </div>

          <div class="sr-badge-row">
            <span class="sr-badge ${isNeedsReview ? "sr-badge--review" : "sr-badge--verified"}"><span class="sr-badge__dot" aria-hidden="true"></span>${escapeHtml(audit.trust_status)}</span>
            <span class="sr-badge ${trendClass}">${escapeHtml(trend.momentum_label)} (<span class="num">${escapeHtml(velSign + trend.velocity_pct)}%</span>)</span>
            <span class="sr-badge sr-badge--simulated" title="${escapeHtml(creator.fee_card.fee_disclosure)} · Conversions, revenue, and follower band are simulated.">Simulated fee · est. ROI</span>
          </div>

          <div class="sr-intel-box">
            <div class="sr-intel-box__header">
              <span class="sr-intel-box__title">Expected Views [P10 · P50 · P90]</span>
              <span class="sr-section-meta">ROI P50: <strong class="num">${escapeHtml(Number(intel.expected_roi_multiple.p50).toFixed(2))}x</strong></span>
            </div>
            <div class="sr-range-track" aria-hidden="true">
              <div class="sr-range-band" style="left: ${leftPct.toFixed(1)}%; width: ${widthPct.toFixed(1)}%;"></div>
              <div class="sr-range-median" style="left: ${medianPct.toFixed(1)}%;"></div>
            </div>
            <div class="sr-intel-triples">
              <div><span class="sr-intel-triple__label">P10 Safe</span><span class="sr-intel-triple__val num">${escapeHtml(formatCompactViews(slot.views.p10))}</span></div>
              <div><span class="sr-intel-triple__label">P50 Median</span><span class="sr-intel-triple__val num">${escapeHtml(formatCompactViews(slot.views.p50))}</span></div>
              <div><span class="sr-intel-triple__label">P90 Upside</span><span class="sr-intel-triple__val num">${escapeHtml(formatCompactViews(slot.views.p90))}</span></div>
            </div>
          </div>

          ${conflictMarkup}

          <div class="sr-reasoning">
            <div class="sr-reasoning__row"><span class="sr-reasoning__label">Why picked</span><span class="sr-reasoning__text">${escapeHtml(reasons.whyPicked)}</span></div>
            <div class="sr-reasoning__row"><span class="sr-reasoning__label">What was given up</span><span class="sr-reasoning__text">${escapeHtml(reasons.whatGivenUp)}</span></div>
            <div class="sr-reasoning__row"><span class="sr-reasoning__label">What could prove it wrong</span><span class="sr-reasoning__text">${escapeHtml(reasons.whatProvesWrong)}</span></div>
          </div>

          ${renderAgentDebatePanel(creator)}

          <div class="sr-creator-card__footer">
            <span class="sr-section-meta">${escapeHtml(audit.auditor_summary)}</span>
            <button type="button" class="sr-btn sr-btn--ghost" data-drop-creator="${escapeHtml(creator.creator_id)}">Drop</button>
          </div>
        </article>
      `;
    })
    .join("");

  gridEl.querySelectorAll("[data-drop-creator]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const cid = btn.getAttribute("data-drop-creator");
      if (cid) onDropCreator(`Drop ${cid}`);
    });
  });
}
