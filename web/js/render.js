/**
 * VouchAI — Zero-dependency DOM renderer for workspace, Change Summary Strip, and Validation Drawer.
 */

import { escapeHtml, formatCompactViews, formatInr, formatInt, formatSignedInr } from "./formatters.js";
import { getGroundedNarrative } from "./narrative.js";
import { getRemovableConstraintChips } from "./parser.js";
import { renderCreatorCards } from "./render-cards.js";
import { renderValidationVisuals } from "./charts.js";

function renderConstraintChips(constraintsBar, c) {
  const chips = [
    { key: "Budget", val: formatInr(c.budgetInr), num: true },
    { key: "Audience Focus", val: c.preferredNiches.length ? c.preferredNiches.join(", ") : "Cross-niche", num: false },
    { key: "Risk Posture", val: c.saferBias || c.riskMode === "conservative" ? "Conservative · Tight [P10–P90]" : c.riskMode === "growth" ? "Growth · Upside" : "Balanced P50", num: false },
  ];
  if (c.maxCreatorSharePct) chips.push({ key: "Creator Cap", val: `Max ${c.maxCreatorSharePct}%`, num: true });
  if (c.maxCreatorFeeInr) chips.push({ key: "Creator Fee Cap", val: formatInr(c.maxCreatorFeeInr), num: true });
  if (c.avoidFading) chips.push({ key: "Trend Filter", val: "Avoid Fading", num: false });
  if (c.onlyRising) chips.push({ key: "Trend Filter", val: "Only Rising", num: false });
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

function renderDiffGroup(label, badgeClass, items) {
  if (!items || items.length === 0) return "";
  const chipsHtml = items
    .map(
      (item) =>
        `<span class="sr-diff-chip"><span class="sr-badge ${badgeClass} num">${escapeHtml(item.creatorId)}</span>` +
        `<span class="sr-diff-chip__reason">${escapeHtml(item.reason)}</span></span>`
    )
    .join("");
  return `<div class="sr-diff-group"><span class="sr-reasoning__label">${escapeHtml(label)}</span><div class="sr-diff-chips">${chipsHtml}</div></div>`;
}

function renderChangeSummaryStrip(diffPanel, diffSummary, diffGrid, diffChipsEl, undoBtn, state, handlers) {
  const activeChips = getRemovableConstraintChips(state.constraints);
  const hasDiff = Boolean(state.lastDiff && state.lastPushbackLabel);
  if (!hasDiff && activeChips.length === 0) {
    diffPanel.hidden = true;
    return;
  }

  diffPanel.hidden = false;
  if (hasDiff) {
    const d = state.lastDiff;
    const budgetLine =
      d.prevBudgetInr !== d.nextBudgetInr
        ? `${formatInr(d.prevBudgetInr)} → ${formatInr(d.nextBudgetInr)} (${formatSignedInr(d.nextBudgetInr - d.prevBudgetInr)})`
        : `${formatInr(d.prevAllocatedInr)} → ${formatInr(d.nextAllocatedInr)} (${formatSignedInr(d.budgetDeltaInr)})`;

    const viewsDeltaSign = d.viewsP50Delta > 0 ? "+" : "";
    const shiftWord =
      d.uncertaintyShiftPct < 0
        ? `80% range tightened by ${Math.abs(d.uncertaintyShiftPct)}%`
        : d.uncertaintyShiftPct > 0
          ? `80% range widened by ${d.uncertaintyShiftPct}%`
          : "80% range unchanged";

    diffSummary.textContent = `Pushback: "${state.lastPushbackLabel}"`;
    diffGrid.hidden = false;
    diffGrid.innerHTML = `
      <div>
        <div class="sr-diff-item__label">Budget Transition</div>
        <div class="sr-diff-item__val num">${escapeHtml(budgetLine)}</div>
        <div class="sr-section-meta">Allocated: <span class="num">${escapeHtml(formatSignedInr(d.budgetDeltaInr))}</span></div>
      </div>
      <div>
        <div class="sr-diff-item__label">Expected Views [P50] Shift</div>
        <div class="sr-diff-item__val ${d.viewsP50Delta >= 0 ? "sr-diff-item__val--positive" : ""} num">${escapeHtml(viewsDeltaSign + formatInt(d.viewsP50Delta))}</div>
        <div class="sr-section-meta">${escapeHtml(shiftWord)}</div>
      </div>
      <div>
        <div class="sr-diff-item__label">Roster Turnover</div>
        <div class="sr-diff-item__val num">${escapeHtml(d.droppedIds.length)} dropped · ${escapeHtml(d.addedIds.length)} added</div>
        <div class="sr-section-meta"><span class="num">${escapeHtml(d.adjustedDetails.length)}</span> post-count / cap notes</div>
      </div>
    `;
  } else {
    diffSummary.textContent = "Active portfolio constraints";
    diffGrid.hidden = true;
    diffGrid.innerHTML = "";
  }

  if (undoBtn) {
    undoBtn.hidden = !state.history || state.history.length === 0;
    undoBtn.onclick = handlers.onUndo;
  }

  const removableHtml = activeChips.length
    ? `<div class="sr-diff-group"><span class="sr-reasoning__label">Active Constraints</span><div class="sr-diff-chips">${activeChips
        .map(
          (ch) =>
            `<span class="sr-diff-chip"><span>${escapeHtml(ch.label)}</span>` +
            `<button type="button" class="sr-chip-remove" data-remove-constraint="${escapeHtml(ch.key)}" aria-label="Remove ${escapeHtml(ch.label)}">×</button></span>`
        )
        .join("")}</div></div>`
    : "";

  const diffGroups = hasDiff
    ? [
        renderDiffGroup("Dropped", "sr-badge--review", state.lastDiff.droppedDetails),
        renderDiffGroup("Added", "sr-badge--verified", state.lastDiff.addedDetails),
        renderDiffGroup("Post Count Adjusted", "sr-badge--stable", state.lastDiff.adjustedDetails),
      ]
    : [];

  diffChipsEl.innerHTML = [removableHtml, ...diffGroups].join("");
  diffChipsEl.querySelectorAll("[data-remove-constraint]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const key = btn.getAttribute("data-remove-constraint");
      if (key && handlers.onRemoveConstraint) handlers.onRemoveConstraint(key);
    });
  });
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
 * @param {{ onDropCreator: (command: string) => void, onUndo: () => void }} handlers
 */
export function renderWorkspace(state, handlers) {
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
    diffChips: document.getElementById("pushback-diff-chips"),
    undoBtn: document.getElementById("undo-change-btn"),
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

  renderChangeSummaryStrip(els.diffPanel, els.diffSummary, els.diffGrid, els.diffChips, els.undoBtn, state, handlers);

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
      <span class="sr-kpi-card__label">Projected ROI (P50 · Sim.)</span>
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

  renderInspector(els.inspector, state, () => {
    state.inspected = null;
    renderWorkspace(state, handlers);
  });

  els.selectedCount.textContent = String(plan.selected.length);
  renderCreatorCards(els.creatorGrid, plan, state.constraints, handlers.onDropCreator);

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
  if (badge) badge.textContent = `${evalReport.passed_count}/${evalReport.total_checks}`;

  const checkCards = evalReport.checks
    .map((ch) => {
      const metricEntries = Object.entries(ch.observed_metrics || {})
        .slice(0, 4)
        .map(([k, v]) => `<div><span class="sr-intel-triple__label">${escapeHtml(k.replaceAll("_", " "))}</span><strong class="num">${escapeHtml(v)}</strong></div>`)
        .join("");
      return `
        <article class="sr-eval-card">
          <div class="sr-eval-card__head">
            <div><h3 class="sr-eval-card__title">${escapeHtml(ch.title)}</h3><p class="sr-eval-card__question">${escapeHtml(ch.plain_language_question)}</p></div>
            <span class="sr-badge ${ch.passed ? "sr-badge--pass" : "sr-badge--error"}">${escapeHtml(ch.status)}</span>
          </div>
          <p class="sr-reasoning__text">${escapeHtml(ch.summary)}</p>
          <div class="sr-eval-card__metrics">${metricEntries}</div>
        </article>
      `;
    })
    .join("");

  const visualsHtml = renderValidationVisuals(evalReport);
  const calCheck = evalReport.checks.find((c) => c.check_id === "interval_calibration_80pct");
  const covPct = calCheck?.observed_metrics?.empirical_coverage_pct ?? "78.3";
  const abovePct = calCheck?.observed_metrics?.above_p90_pct ?? "14.4";

  body.innerHTML = `
    <div class="sr-badge-row">
      <span class="sr-badge ${evalReport.overall_status === "PASS" ? "sr-badge--pass" : "sr-badge--error"}">
        Overall: ${escapeHtml(evalReport.overall_status)} (<span class="num">${escapeHtml(evalReport.passed_count)}/${escapeHtml(evalReport.total_checks)}</span>)
      </span>
      <span class="sr-badge">Window: <span class="num">${escapeHtml(evalReport.backtest_window.train_periods)}</span> → <span class="num">${escapeHtml(evalReport.backtest_window.test_periods)}</span></span>
    </div>
    ${visualsHtml}
    ${checkCards}
    <div class="sr-limitations-box">
      <strong>Honest Limitations &amp; Failure Notes</strong>
      <ul>
        <li><strong>Simulated commercial &amp; proxy fields:</strong> Fee quotes (<code class="num">is_simulated: true</code>), inferred follower bands, conversions, and revenue/ROI are simulated benchmarks—not live signed contracts or private attribution logs.</li>
        <li><strong>Right-tail under-coverage:</strong> Held-out <code class="num">[P10, P90]</code> coverage is <span class="num">${escapeHtml(covPct)}%</span> (target <span class="num">80%</span>), with <span class="num">${escapeHtml(abovePct)}%</span> of posts exceeding <code class="num">P90</code> during viral spikes.</li>
        <li><strong>Historical attribution assumption:</strong> Conversion projections assume a creator's historical conversion-per-view efficiency holds on your landing page and creative brief.</li>
        <li><strong>Snapshot scope:</strong> Evaluated on <span class="num">${escapeHtml(evalReport.backtest_window.total_episodes)}</span> post episodes across anonymized creators; brand-new creators with &lt;3 posts are excluded.</li>
      </ul>
    </div>
  `;
}
