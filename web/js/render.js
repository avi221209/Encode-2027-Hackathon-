/**
 * SpendRight AI — Zero-dependency DOM renderer for workspace & Validation Drawer.
 */

import { escapeHtml, formatCompactViews, formatInr, formatInt, formatSignedInr } from "./formatters.js";
import { getGroundedNarrative } from "./narrative.js";
import { buildCreatorReasons } from "./reasoning.js";

function renderConstraintChips(constraintsBar, c) {
  const chips = [
    { key: "Budget", val: formatInr(c.budgetInr), num: true },
    { key: "Audience Focus", val: c.preferredNiches.length ? c.preferredNiches.join(", ") : "Cross-niche", num: false },
    { key: "Risk Posture", val: c.saferBias ? "Safer · Tight [P10–P90]" : c.riskMode === "growth" ? "Growth · Upside" : "Balanced P50", num: false },
  ];
  if (c.excludedIds.length) {
    chips.push({ key: "Excluded", val: c.excludedIds.join(", "), num: true });
  }
  constraintsBar.hidden = false;
  constraintsBar.innerHTML = chips
    .map(
      (ch) =>
        `<span class="sr-constraint-chip"><span class="sr-constraint-chip__key">${escapeHtml(ch.key)}:</span>` +
        `<span class="sr-constraint-chip__val ${ch.num ? "num" : ""}">${escapeHtml(ch.val)}</span></span>`
    )
    .join("");
}

function renderInspector(inspectorEl, state, onDismiss) {
  if (!state.inspected) {
    inspectorEl.hidden = true;
    return;
  }

  inspectorEl.hidden = false;
  if (state.inspected.notFound) {
    inspectorEl.innerHTML = `
      <div class="sr-inspector__head">
        <div>
          <h3 class="sr-section-title">Signal Inspection: <span class="num">${escapeHtml(state.inspected.requestedId)}</span></h3>
          <p class="sr-reasoning__text" style="margin-top: 4px;">${escapeHtml(state.inspected.verdict)}</p>
        </div>
        <button id="close-inspector-btn" type="button" class="sr-btn sr-btn--ghost">Dismiss</button>
      </div>
    `;
  } else {
    const info = state.inspected;
    const cr = info.creator;
    const sl = info.slot;
    const isReview = cr.campaign_auditor.trust_status === "Needs Review";
    const velSign = Number(cr.trend_scout.velocity_pct) >= 0 ? "+" : "";
    inspectorEl.innerHTML = `
      <div class="sr-inspector__head">
        <div>
          <h3 class="sr-section-title">Signal Inspection: <span class="num">${escapeHtml(cr.creator_id)}</span> (${escapeHtml(cr.niche)} · ${escapeHtml(cr.tier)})</h3>
          <p class="sr-reasoning__text" style="margin-top: 4px;">${escapeHtml(info.verdict)}</p>
        </div>
        <button id="close-inspector-btn" type="button" class="sr-btn sr-btn--ghost">Dismiss</button>
      </div>
      <div class="sr-inspector__metrics">
        <div><span class="sr-intel-triple__label">Simulated Fee</span><strong class="num">${escapeHtml(formatInr(sl.feeInr))}</strong> (<span class="num">${escapeHtml(sl.recommendedPosts)}</span> posts)</div>
        <div><span class="sr-intel-triple__label">Trend Scout</span><strong>${escapeHtml(cr.trend_scout.momentum_label)}</strong> (<span class="num">${escapeHtml(velSign + cr.trend_scout.velocity_pct)}%</span>)</div>
        <div><span class="sr-intel-triple__label">Intel [P10·P50·P90]</span><span class="num">${escapeHtml(formatCompactViews(sl.views.p10))} · ${escapeHtml(formatCompactViews(sl.views.p50))} · ${escapeHtml(formatCompactViews(sl.views.p90))}</span></div>
        <div><span class="sr-intel-triple__label">Campaign Auditor</span><span class="sr-badge ${isReview ? "sr-badge--review" : "sr-badge--verified"}">${escapeHtml(cr.campaign_auditor.trust_status)}</span></div>
      </div>
      <p class="sr-section-meta">${escapeHtml(cr.campaign_auditor.auditor_summary)}</p>
    `;
  }

  document.getElementById("close-inspector-btn")?.addEventListener("click", onDismiss);
}

/**
 * Render all workspace sections strictly from deterministic state.
 * @param {any} state
 * @param {(command: string) => void} onDropCreator
 */
export function renderWorkspace(state, onDropCreator) {
  const els = {
    main: document.getElementById("main-content"),
    constraintsBar: document.getElementById("parsed-constraints"),
    alert: document.getElementById("workspace-alert"),
    draftWorkspace: document.getElementById("draft-workspace"),
    kpiStrip: document.getElementById("kpi-strip"),
    narrative: document.getElementById("plan-narrative"),
    diffPanel: document.getElementById("pushback-diff"),
    diffSummary: document.getElementById("pushback-diff-summary"),
    diffGrid: document.getElementById("pushback-diff-grid"),
    inspector: document.getElementById("creator-inspector"),
    selectedCount: document.getElementById("selected-count"),
    creatorGrid: document.getElementById("creator-grid"),
    pushbackBar: document.getElementById("pushback-bar"),
    approveBtn: document.getElementById("approve-plan-btn"),
    approvalBar: document.getElementById("approval-bar"),
    approvalTitle: document.getElementById("approval-title"),
    approvalSubtitle: document.getElementById("approval-subtitle"),
  };

  if (!state.constraints || !els.constraintsBar) return;
  renderConstraintChips(els.constraintsBar, state.constraints);

  const plan = state.currentPlan;
  if (!plan || !plan.feasible) {
    els.alert.hidden = false;
    els.alert.className = "sr-alert sr-alert--error";
    els.alert.textContent = plan?.errorMessage || "Unable to satisfy the requested budget constraints.";
    els.draftWorkspace.hidden = true;
    return;
  }

  els.alert.hidden = true;
  els.draftWorkspace.hidden = false;
  els.pushbackBar.hidden = false;
  els.main.classList.add("sr-main--with-sticky");

  const utilPct = Math.round((plan.totalAllocatedInr / Math.max(plan.budgetInr, 1)) * 100);
  const reviewCount = plan.selected.filter((x) => x.creator.campaign_auditor.trust_status === "Needs Review").length;
  els.kpiStrip.innerHTML = `
    <div class="sr-kpi-card">
      <span class="sr-kpi-card__label">Allocated Spend</span>
      <span class="sr-kpi-card__value sr-kpi-card__value--emerald num">${escapeHtml(formatInr(plan.totalAllocatedInr))}</span>
      <span class="sr-kpi-card__note"><span class="num">${escapeHtml(utilPct)}%</span> of <span class="num">${escapeHtml(formatInr(plan.budgetInr))}</span> (${escapeHtml(formatInr(plan.remainingInr))} reserve)</span>
    </div>
    <div class="sr-kpi-card">
      <span class="sr-kpi-card__label">Expected Views [P10 – P90]</span>
      <span class="sr-kpi-card__value num">${escapeHtml(formatCompactViews(plan.totals.views.p10))} – ${escapeHtml(formatCompactViews(plan.totals.views.p90))}</span>
      <span class="sr-kpi-card__note">Median P50: <strong class="num">${escapeHtml(formatInt(plan.totals.views.p50))}</strong> views</span>
    </div>
    <div class="sr-kpi-card">
      <span class="sr-kpi-card__label">Projected ROI (P50)</span>
      <span class="sr-kpi-card__value num">${escapeHtml(plan.totals.roiMultiple.p50.toFixed(2))}x</span>
      <span class="sr-kpi-card__note">80% range: <span class="num">${escapeHtml(plan.totals.roiMultiple.p10.toFixed(2))}x – ${escapeHtml(plan.totals.roiMultiple.p90.toFixed(2))}x</span></span>
    </div>
    <div class="sr-kpi-card">
      <span class="sr-kpi-card__label">Creators Selected</span>
      <span class="sr-kpi-card__value num">${escapeHtml(plan.selected.length)}</span>
      <span class="sr-kpi-card__note"><span class="num">${escapeHtml(reviewCount)}</span> capped at 50% review</span>
    </div>
  `;

  els.narrative.innerHTML = `
    <span class="sr-narrative__eyebrow">Deterministic Ledger Summary</span>
    <p class="sr-narrative__body">${escapeHtml(getGroundedNarrative(plan, state.constraints))}</p>
  `;

  if (state.lastDiff && state.lastPushbackLabel) {
    const d = state.lastDiff;
    const droppedText = d.droppedIds.length ? d.droppedIds.join(", ") : "None";
    const addedText = d.addedIds.length ? d.addedIds.join(", ") : "None";
    const viewsDeltaSign = d.viewsP50Delta > 0 ? "+" : "";
    const p10DeltaSign = d.viewsP10Delta > 0 ? "+" : "";

    els.diffPanel.hidden = false;
    els.diffSummary.textContent = `Command: "${state.lastPushbackLabel}"`;
    els.diffGrid.innerHTML = `
      <div>
        <div class="sr-diff-item__label">Creators Dropped</div>
        <div class="sr-diff-item__val sr-diff-item__val--amber num">${escapeHtml(droppedText)}</div>
        <div class="sr-section-meta">Added: <span class="num">${escapeHtml(addedText)}</span></div>
      </div>
      <div>
        <div class="sr-diff-item__label">Allocated Spend Change</div>
        <div class="sr-diff-item__val num">${escapeHtml(formatSignedInr(d.budgetDeltaInr))}</div>
        <div class="sr-section-meta">New total: <span class="num">${escapeHtml(formatInr(plan.totalAllocatedInr))}</span></div>
      </div>
      <div>
        <div class="sr-diff-item__label">Median P50 Views Change</div>
        <div class="sr-diff-item__val ${d.viewsP50Delta >= 0 ? "sr-diff-item__val--positive" : ""} num">${escapeHtml(viewsDeltaSign + formatInt(d.viewsP50Delta))}</div>
        <div class="sr-section-meta">P10 floor Δ: <span class="num">${escapeHtml(p10DeltaSign + formatInt(d.viewsP10Delta))}</span></div>
      </div>
    `;
  } else {
    els.diffPanel.hidden = true;
  }

  renderInspector(els.inspector, state, () => {
    state.inspected = null;
    renderWorkspace(state, onDropCreator);
  });

  els.selectedCount.textContent = String(plan.selected.length);
  const maxViewsInPlan = Math.max(1, ...plan.selected.map((x) => x.slot.views.p90));

  els.creatorGrid.innerHTML = plan.selected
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
      const reasons = buildCreatorReasons(item, plan, state.constraints);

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
              <div class="sr-creator-card__meta">${escapeHtml(creator.niche)} · ${escapeHtml(creator.tier)} · ${escapeHtml(creator.platform)} (${escapeHtml(creator.follower_band)})</div>
            </div>
            <div class="sr-creator-card__fee-block">
              <div class="sr-creator-card__fee num">${escapeHtml(formatInr(slot.feeInr))}</div>
              <div class="sr-creator-card__posts"><span class="num">${escapeHtml(slot.recommendedPosts)}</span> of <span class="num">${escapeHtml(slot.baselinePosts)}</span> posts</div>
            </div>
          </div>

          <div class="sr-badge-row">
            <span class="sr-badge ${isNeedsReview ? "sr-badge--review" : "sr-badge--verified"}"><span class="sr-badge__dot" aria-hidden="true"></span>${escapeHtml(audit.trust_status)}</span>
            <span class="sr-badge ${trendClass}">${escapeHtml(trend.momentum_label)} (<span class="num">${escapeHtml(velSign + trend.velocity_pct)}%</span>)</span>
            <span class="sr-badge sr-badge--simulated" title="${escapeHtml(creator.fee_card.fee_disclosure)}">Simulated fee</span>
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

          <div class="sr-creator-card__footer">
            <span class="sr-section-meta">${escapeHtml(audit.auditor_summary)}</span>
            <button type="button" class="sr-btn sr-btn--ghost" data-drop-creator="${escapeHtml(creator.creator_id)}">Drop</button>
          </div>
        </article>
      `;
    })
    .join("");

  els.creatorGrid.querySelectorAll("[data-drop-creator]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const cid = btn.getAttribute("data-drop-creator");
      if (cid) onDropCreator(`Drop ${cid}`);
    });
  });

  if (state.approved) {
    els.approvalBar.classList.add("sr-card--approved");
    els.approvalTitle.textContent = `Approved · ${formatInr(plan.totalAllocatedInr)} Spending Plan Locked`;
    els.approvalSubtitle.textContent = `Approved at ${state.approvedAt} · Ready for procurement export.`;
    els.approveBtn.textContent = "Approved";
    els.approveBtn.disabled = true;
  } else {
    els.approvalBar.classList.remove("sr-card--approved");
    els.approvalTitle.textContent = "Ready for Brand Manager Sign-Off";
    els.approvalSubtitle.textContent = "Lock this deterministic plan or download an audit-ready ledger.";
    els.approveBtn.disabled = false;
    els.approveBtn.innerHTML = `Approve <span id="approve-btn-amount" class="num">${escapeHtml(formatInr(plan.totalAllocatedInr))}</span> Plan`;
  }
}

/**
 * Render the 4 mandatory backtest checks and honest limitations inside the drawer.
 * @param {any} evalReport
 */
export function renderValidationDrawer(evalReport) {
  const badge = document.getElementById("header-eval-badge");
  const body = document.getElementById("validation-drawer-body");
  if (!evalReport || !body) return;

  if (badge) {
    badge.textContent = `${evalReport.passed_count}/${evalReport.total_checks}`;
  }

  const checkCards = evalReport.checks
    .map((ch) => {
      const metricEntries = Object.entries(ch.observed_metrics || {})
        .slice(0, 4)
        .map(([k, v]) => `<div><span class="sr-intel-triple__label">${escapeHtml(k.replaceAll("_", " "))}</span><strong class="num">${escapeHtml(v)}</strong></div>`)
        .join("");
      return `
        <article class="sr-eval-card">
          <div class="sr-eval-card__head">
            <div>
              <h3 class="sr-eval-card__title">${escapeHtml(ch.title)}</h3>
              <p class="sr-eval-card__question">${escapeHtml(ch.plain_language_question)}</p>
            </div>
            <span class="sr-badge ${ch.passed ? "sr-badge--pass" : "sr-badge--error"}">${escapeHtml(ch.status)}</span>
          </div>
          <p class="sr-reasoning__text">${escapeHtml(ch.summary)}</p>
          <div class="sr-eval-card__metrics">${metricEntries}</div>
        </article>
      `;
    })
    .join("");

  const calCheck = evalReport.checks.find((c) => c.check_id === "interval_calibration_80pct");
  const covPct = calCheck?.observed_metrics?.empirical_coverage_pct ?? "78.3";
  const abovePct = calCheck?.observed_metrics?.above_p90_pct ?? "14.4";

  body.innerHTML = `
    <div class="sr-badge-row">
      <span class="sr-badge ${evalReport.overall_status === "PASS" ? "sr-badge--pass" : "sr-badge--error"}">
        Overall: ${escapeHtml(evalReport.overall_status)} (<span class="num">${escapeHtml(evalReport.passed_count)}/${escapeHtml(evalReport.total_checks)}</span>)
      </span>
      <span class="sr-badge">
        Window: <span class="num">${escapeHtml(evalReport.backtest_window.train_periods)}</span> → <span class="num">${escapeHtml(evalReport.backtest_window.test_periods)}</span>
      </span>
    </div>
    ${checkCards}
    <div class="sr-limitations-box">
      <strong>Honest Limitations &amp; Failure Notes</strong>
      <ul>
        <li><strong>Simulated rate cards:</strong> Fee quotes (<code class="num">is_simulated: true</code>) are calibrated market benchmarks, not live signed creator contracts—actual creator negotiation can shift ROI.</li>
        <li><strong>Right-tail under-coverage:</strong> Held-out <code class="num">[P10, P90]</code> coverage is <span class="num">${escapeHtml(covPct)}%</span> (target <span class="num">80%</span>), with <span class="num">${escapeHtml(abovePct)}%</span> of posts exceeding <code class="num">P90</code> during viral spikes.</li>
        <li><strong>Historical attribution assumption:</strong> Conversion projections assume a creator's historical conversion-per-view efficiency holds on your landing page and creative brief.</li>
        <li><strong>Snapshot scope:</strong> Evaluated on <span class="num">${escapeHtml(evalReport.backtest_window.total_episodes)}</span> public post episodes across <span class="num">24</span> anonymized creators; brand-new creators with &lt;3 posts are excluded.</li>
      </ul>
    </div>
  `;
}
