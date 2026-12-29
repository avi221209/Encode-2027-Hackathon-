/**
 * SpendRight AI — Lightweight inline SVG charts and ROI summary for the Validation Drawer.
 * Zero external dependencies; reads strictly from eval_report.json with full HTML escaping.
 */

import { escapeHtml, formatInt } from "./formatters.js";

function clampPct(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return 0;
  return Math.max(0, Math.min(100, n));
}

/**
 * Render the Backtest ROI highlight strip comparing SpendRight vs. Naive picks.
 * @param {any} budgetCheck
 * @returns {string}
 */
export function renderBacktestRoiSummary(budgetCheck) {
  if (!budgetCheck) return "";
  const obs = budgetCheck.observed_metrics || {};
  const base = budgetCheck.baseline_comparison || {};
  const srRoi = Number(obs.spendright_realized_roi ?? 0);
  const naiveRoi = Number(base.naive_most_followed_realized_roi ?? 0);
  const upliftPct = Number(obs.roi_uplift_vs_naive_pct ?? 0);
  const srConv = Number(obs.spendright_realized_conversions ?? 0);
  const naiveConv = Number(base.naive_most_followed_realized_conversions ?? 0);
  const upliftSign = upliftPct >= 0 ? "+" : "";

  return `
    <section class="sr-roi-banner" aria-label="₹10,00,000 Budget Backtest ROI Summary">
      <div class="sr-roi-banner__head">
        <span class="sr-reasoning__label">₹10,00,000 Held-Out Budget Backtest</span>
        <span class="sr-badge sr-badge--pass num">${escapeHtml(`${upliftSign}${upliftPct.toFixed(1)}%`)} ROI uplift</span>
      </div>
      <div class="sr-roi-banner__grid">
        <div class="sr-roi-banner__stat">
          <span class="sr-intel-triple__label">SpendRight AI Picks</span>
          <strong class="sr-kpi-card__value--emerald num">${escapeHtml(`${srRoi.toFixed(2)}x`)} ROI</strong>
          <span class="sr-section-meta"><span class="num">${escapeHtml(formatInt(srConv))}</span> realized conversions</span>
        </div>
        <div class="sr-roi-banner__stat">
          <span class="sr-intel-triple__label">Naive Most-Followed</span>
          <strong class="num">${escapeHtml(`${naiveRoi.toFixed(2)}x`)} ROI</strong>
          <span class="sr-section-meta"><span class="num">${escapeHtml(formatInt(naiveConv))}</span> realized conversions</span>
        </div>
      </div>
    </section>
  `;
}

/**
 * Render an inline SVG showing 80% target coverage vs. empirical coverage and P10/P90 tails.
 * @param {any} calCheck
 * @returns {string}
 */
export function renderCalibrationSvg(calCheck) {
  if (!calCheck) return "";
  const obs = calCheck.observed_metrics || {};
  const thr = calCheck.thresholds || {};
  const target = clampPct(thr.target_nominal_coverage_pct ?? 80.0);
  const empirical = clampPct(obs.empirical_coverage_pct ?? 0);
  const rawCov = obs.raw_empirical_coverage_pct;
  const method = obs.selected_method;
  const belowP10 = clampPct(obs.below_p10_pct ?? 0);
  const aboveP90 = clampPct(obs.above_p90_pct ?? 0);

  const trackX = 12;
  const trackW = 456;
  const empW = (trackW * empirical) / 100;
  const targetX = trackX + (trackW * target) / 100;
  const belowW = (trackW * belowP10) / 100;
  const aboveW = (trackW * aboveP90) / 100;
  const inBandW = Math.max(0, trackW - belowW - aboveW);
  const covMeta =
    rawCov !== undefined && method === "cqr_asymmetric"
      ? `raw ${Number(rawCov).toFixed(1)}% → CQR ${empirical.toFixed(1)}% (target ${target.toFixed(1)}%)`
      : `${empirical.toFixed(1)}% vs ${target.toFixed(1)}% target`;
  const aria = `80% interval calibration: ${empirical.toFixed(1)}% covered vs ${target.toFixed(1)}% target, ${belowP10.toFixed(1)}% below P10, ${aboveP90.toFixed(1)}% above P90`;

  return `
    <div class="sr-chart-card">
      <div class="sr-chart-card__head">
        <span class="sr-reasoning__label">80% Interval Calibration [P10, P90]</span>
        <span class="sr-section-meta num">${escapeHtml(covMeta)}</span>
      </div>
      <svg class="sr-chart-svg" viewBox="0 0 480 96" role="img" aria-label="${escapeHtml(aria)}">
        <text x="${trackX}" y="12" fill="#52525B" font-size="10" font-family="var(--font-mono)">0%</text>
        <text x="${targetX.toFixed(1)}" y="12" fill="#18181B" font-size="10" font-weight="600" text-anchor="middle" font-family="var(--font-mono)">Target ${escapeHtml(target.toFixed(1))}%</text>
        <text x="${trackX + trackW}" y="12" fill="#52525B" font-size="10" text-anchor="end" font-family="var(--font-mono)">100%</text>

        <rect x="${trackX}" y="18" width="${trackW}" height="22" rx="4" fill="#F3F2EE" stroke="#E5E4DF" />
        <rect x="${trackX}" y="18" width="${empW.toFixed(1)}" height="22" rx="4" fill="#0F5132" />
        <line x1="${targetX.toFixed(1)}" x2="${targetX.toFixed(1)}" y1="15" y2="43" stroke="#18181B" stroke-width="1.5" stroke-dasharray="3 2" />
        <text x="${trackX + 8}" y="33" fill="${empirical >= 28 ? "#FFFFFF" : "#18181B"}" font-size="11" font-weight="600" font-family="var(--font-mono)">${escapeHtml(empirical.toFixed(1))}% inside [P10, P90]</text>

        <rect x="${trackX}" y="52" width="${belowW.toFixed(1)}" height="8" rx="2" fill="#52525B" />
        <rect x="${(trackX + belowW).toFixed(1)}" y="52" width="${inBandW.toFixed(1)}" height="8" fill="#9FD4B6" />
        <rect x="${(trackX + belowW + inBandW).toFixed(1)}" y="52" width="${aboveW.toFixed(1)}" height="8" rx="2" fill="#B45309" />

        <rect x="${trackX}" y="72" width="8" height="8" rx="2" fill="#52525B" />
        <text x="${trackX + 13}" y="80" fill="#52525B" font-size="10.5" font-family="var(--font-mono)">Below P10: ${escapeHtml(belowP10.toFixed(1))}%</text>

        <rect x="248" y="72" width="8" height="8" rx="2" fill="#B45309" />
        <text x="261" y="80" fill="#92400E" font-size="10.5" font-weight="600" font-family="var(--font-mono)">Above P90: ${escapeHtml(aboveP90.toFixed(1))}%</text>
      </svg>
    </div>
  `;
}

/**
 * Render an inline horizontal bar chart comparing log(views) MAE across model and baselines.
 * @param {any} baseCheck
 * @returns {string}
 */
export function renderMaeComparisonSvg(baseCheck) {
  if (!baseCheck) return "";
  const obs = baseCheck.observed_metrics || {};
  const base = baseCheck.baseline_comparison || {};
  const intelMae = Number(obs.intel_log_views_mae ?? 0);
  const rollingMae = Number(base.rolling_avg_log_views_mae ?? 0);
  const llmMae = Number(base.llm_heuristic_log_views_mae ?? 0);
  const redRolling = Number(obs.mae_reduction_vs_rolling_avg_pct ?? 0);
  const redLlm = Number(obs.mae_reduction_vs_llm_heuristic_pct ?? 0);

  const maxMae = Math.max(intelMae, rollingMae, llmMae, 0.01) * 1.08;
  const barX = 120;
  const barMaxW = 172;
  const rows = [
    { label: "Influencer Intel", value: intelMae, note: "Lowest error", fill: "#0F5132", textFill: "#0F5132" },
    { label: "Rolling Average", value: rollingMae, note: `Intel −${redRolling.toFixed(2)}%`, fill: "#71717A", textFill: "#52525B" },
    { label: "LLM Heuristic", value: llmMae, note: `Intel −${redLlm.toFixed(2)}%`, fill: "#B45309", textFill: "#92400E" },
  ];

  const rowsSvg = rows
    .map((row, idx) => {
      const y = 10 + idx * 33;
      const w = Math.max(4, (barMaxW * Math.max(0, row.value)) / maxMae);
      return `
        <text x="0" y="${y + 13}" fill="#18181B" font-size="11" font-weight="${idx === 0 ? "650" : "500"}">${escapeHtml(row.label)}</text>
        <rect x="${barX}" y="${y}" width="${barMaxW}" height="18" rx="4" fill="#F3F2EE" stroke="#E5E4DF" />
        <rect x="${barX}" y="${y}" width="${w.toFixed(1)}" height="18" rx="4" fill="${row.fill}" />
        <text x="${barX + barMaxW + 8}" y="${y + 13}" fill="${row.textFill}" font-size="10.5" font-weight="600" font-family="var(--font-mono)">${escapeHtml(row.value.toFixed(4))} · ${escapeHtml(row.note)}</text>
      `;
    })
    .join("");

  const aria = `Held-out log(views) MAE comparison: Influencer Intel ${intelMae.toFixed(4)}, Rolling Average ${rollingMae.toFixed(4)}, LLM Heuristic ${llmMae.toFixed(4)}`;

  return `
    <div class="sr-chart-card">
      <div class="sr-chart-card__head">
        <span class="sr-reasoning__label">Out-of-Time log(views) MAE vs. Baselines</span>
        <span class="sr-section-meta">Lower is better</span>
      </div>
      <svg class="sr-chart-svg" viewBox="0 0 480 108" role="img" aria-label="${escapeHtml(aria)}">
        ${rowsSvg}
      </svg>
    </div>
  `;
}

/**
 * Bundle all Validation Drawer charts & backtest ROI banner from eval_report.json.
 * @param {any} evalReport
 * @returns {string}
 */
export function renderValidationVisuals(evalReport) {
  const checks = evalReport?.checks || [];
  const calCheck = checks.find((c) => c.check_id === "interval_calibration_80pct");
  const baseCheck = checks.find((c) => c.check_id === "baseline_comparison");
  const budgetCheck = checks.find((c) => c.check_id === "budget_backtest_10lakh");
  return `${renderBacktestRoiSummary(budgetCheck)}<div class="sr-charts-stack">${renderCalibrationSvg(calCheck)}${renderMaeComparisonSvg(baseCheck)}</div>`;
}
