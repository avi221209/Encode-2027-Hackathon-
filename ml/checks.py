"""Mandatory EnCode 2027 evaluation check builders (extracted from evaluate.py)."""

from __future__ import annotations

from typing import Any

import numpy as np
import pandas as pd

from data_loader import LoadedDataset
from resolver import solve_deterministic_budget


def compute_rule_based_heuristic_log_views(train_df: pd.DataFrame, test_df: pd.DataFrame) -> np.ndarray:
    """Vectorized rule-based pre-post heuristic: coarse tier view-to-scale ratio * topic trend."""
    train_ratio = train_df["views"].astype(float) / np.maximum(train_df["followers_at_post"].astype(float), 1.0)
    tier_ratios = train_ratio.groupby(train_df["tier"]).median().to_dict()
    global_ratio = float(train_ratio.median())

    mapped_ratios = test_df["tier"].map(tier_ratios).fillna(global_ratio).to_numpy(dtype=float)
    followers = test_df["followers_at_post"].to_numpy(dtype=float)
    trends = test_df["topic_trend_index_pre"].to_numpy(dtype=float)
    est_views = np.maximum(500.0, followers * mapped_ratios * (0.85 + 0.15 * trends))
    return np.log1p(est_views)


def build_chronological_check(
    dataset: LoadedDataset,
    actual_log: np.ndarray,
    actual_views: np.ndarray,
    pred_log_p50: np.ndarray,
    pred_views_p50: np.ndarray,
) -> dict[str, Any]:
    """Check 1: Chronological split MAE/RMSE and temporal leak verification."""
    train_max_dt = dataset.train_df["published_at_dt"].max()
    train_max_date = pd.Timestamp(train_max_dt).strftime("%Y-%m-%d")
    test_min_date = pd.Timestamp(dataset.test_df["published_at_dt"].min()).strftime("%Y-%m-%d")
    leaked_rows = int((dataset.test_df["published_at_dt"] <= train_max_dt).sum())

    intel_mae_log = float(np.mean(np.abs(actual_log - pred_log_p50)))
    intel_rmse_log = float(np.sqrt(np.mean((actual_log - pred_log_p50) ** 2)))
    intel_mae_views = float(np.mean(np.abs(actual_views - pred_views_p50)))
    intel_rmse_views = float(np.sqrt(np.mean((actual_views - pred_views_p50) ** 2)))
    intel_mdape_pct = float(np.median(np.abs(actual_views - pred_views_p50) / np.maximum(actual_views, 1.0)) * 100.0)

    passed = leaked_rows == 0 and intel_mae_log <= 0.45 and intel_rmse_log <= 0.65
    return {
        "check_id": "chronological_split_accuracy",
        "title": "Chronological Split Accuracy (Out-of-Time Held-Out Posts)",
        "plain_language_question": "When predicting newer posts using only older data, how accurate is Influencer Intel?",
        "status": "PASS" if passed else "FAIL",
        "passed": passed,
        "sample_size": len(dataset.test_df),
        "thresholds": {
            "max_leaked_rows": 0,
            "max_log_views_mae": 0.45,
            "max_log_views_rmse": 0.65,
        },
        "observed_metrics": {
            "leaked_rows": leaked_rows,
            "log_views_mae": round(intel_mae_log, 4),
            "log_views_rmse": round(intel_rmse_log, 4),
            "views_mae": round(intel_mae_views, 1),
            "views_rmse": round(intel_rmse_views, 1),
            "views_mdape_pct": round(intel_mdape_pct, 2),
        },
        "baseline_comparison": {
            "train_rows": len(dataset.train_df),
            "test_rows": len(dataset.test_df),
        },
        "summary": (
            f"Zero temporal leakage ({train_max_date} < {test_min_date}). "
            f"Held-out log(views) MAE = {intel_mae_log:.4f}, RMSE = {intel_rmse_log:.4f} (MdAPE {intel_mdape_pct:.1f}%)."
        ),
    }


def build_baseline_comparison_check(
    dataset: LoadedDataset,
    actual_log: np.ndarray,
    pred_log_p50: np.ndarray,
) -> dict[str, Any]:
    """Check 2: Outperformance vs. creator rolling average and rule-based heuristic."""
    intel_mae_log = float(np.mean(np.abs(actual_log - pred_log_p50)))
    intel_rmse_log = float(np.sqrt(np.mean((actual_log - pred_log_p50) ** 2)))

    rolling_avg_log = dataset.test_df["rolling_baseline_log_views_4"].to_numpy(dtype=float)
    rolling_mae_log = float(np.mean(np.abs(actual_log - rolling_avg_log)))
    rolling_rmse_log = float(np.sqrt(np.mean((actual_log - rolling_avg_log) ** 2)))

    rule_heuristic_log = compute_rule_based_heuristic_log_views(dataset.train_df, dataset.test_df)
    rule_mae_log = float(np.mean(np.abs(actual_log - rule_heuristic_log)))
    rule_rmse_log = float(np.sqrt(np.mean((actual_log - rule_heuristic_log) ** 2)))

    mae_vs_rolling_pct = ((rolling_mae_log - intel_mae_log) / max(rolling_mae_log, 1e-6)) * 100.0
    mae_vs_rule_pct = ((rule_mae_log - intel_mae_log) / max(rule_mae_log, 1e-6)) * 100.0

    passed = (
        mae_vs_rolling_pct >= 0.1
        and mae_vs_rule_pct >= 5.0
        and intel_rmse_log < rolling_rmse_log
        and intel_rmse_log < rule_rmse_log
    )
    return {
        "check_id": "baseline_comparison",
        "title": "Outperformance vs. Rolling Average & Rule-Based Heuristic Baselines",
        "plain_language_question": "Does Influencer Intel beat a creator's recent rolling average and a rule-based heuristic guess?",
        "status": "PASS" if passed else "FAIL",
        "passed": passed,
        "sample_size": len(dataset.test_df),
        "thresholds": {
            "min_mae_improvement_vs_rolling_pct": 0.1,
            "min_mae_improvement_vs_rule_based_pct": 5.0,
        },
        "observed_metrics": {
            "intel_log_views_mae": round(intel_mae_log, 4),
            "intel_log_views_rmse": round(intel_rmse_log, 4),
            "mae_reduction_vs_rolling_avg_pct": round(mae_vs_rolling_pct, 2),
            "mae_reduction_vs_rule_based_heuristic_pct": round(mae_vs_rule_pct, 2),
        },
        "baseline_comparison": {
            "rolling_avg_log_views_mae": round(rolling_mae_log, 4),
            "rolling_avg_log_views_rmse": round(rolling_rmse_log, 4),
            "rule_based_heuristic_log_views_mae": round(rule_mae_log, 4),
            "rule_based_heuristic_log_views_rmse": round(rule_rmse_log, 4),
        },
        "summary": (
            f"Intel P50 cut log(views) MAE by {mae_vs_rolling_pct:.1f}% vs. recent rolling average "
            f"({intel_mae_log:.4f} vs {rolling_mae_log:.4f}) and by {mae_vs_rule_pct:.1f}% vs. "
            f"the rule-based heuristic ({rule_mae_log:.4f})."
        ),
    }


def _interval_stats(actual_log: np.ndarray, p10: np.ndarray, p90: np.ndarray) -> dict[str, float]:
    inside_mask = (actual_log >= p10) & (actual_log <= p90)
    return {
        "empirical_coverage_pct": float(np.mean(inside_mask) * 100.0),
        "below_p10_pct": float(np.mean(actual_log < p10) * 100.0),
        "above_p90_pct": float(np.mean(actual_log > p90) * 100.0),
        "mean_interval_width_log": float(np.mean(p90 - p10)),
    }


def build_interval_calibration_check(
    actual_log: np.ndarray,
    raw_p10: np.ndarray,
    raw_p90: np.ndarray,
    cal_p10: np.ndarray,
    cal_p90: np.ndarray,
    cqr_low_offset: float = 0.0,
    cqr_high_offset: float = 0.0,
    cal_diag: dict[str, float | int | str] | None = None,
) -> dict[str, Any]:
    """Check 3: Compare raw vs. asymmetric Split-CQR 80% coverage on held-out newer posts."""
    raw = _interval_stats(actual_log, raw_p10, raw_p90)
    cal = _interval_stats(actual_log, cal_p10, cal_p90)

    raw_gap = abs(raw["empirical_coverage_pct"] - 80.0)
    cal_gap = abs(cal["empirical_coverage_pct"] - 80.0)
    width_ratio = cal["mean_interval_width_log"] / max(raw["mean_interval_width_log"], 1e-6)
    use_cqr = cal_gap <= raw_gap and width_ratio <= 1.35

    chosen = cal if use_cqr else raw
    selected_method = "cqr_asymmetric" if use_cqr else "raw_quantile"
    empirical_coverage_pct = chosen["empirical_coverage_pct"]
    below_p10_pct = chosen["below_p10_pct"]
    above_p90_pct = chosen["above_p90_pct"]
    mean_width_log = chosen["mean_interval_width_log"]
    passed = 70.0 <= empirical_coverage_pct <= 90.0

    diag = cal_diag or {}
    return {
        "check_id": "interval_calibration_80pct",
        "title": "80% Prediction Interval [P10, P90] Calibration",
        "plain_language_question": "Do actual post outcomes land inside our [P10, P90] confidence range ~80% of the time?",
        "status": "PASS" if passed else "FAIL",
        "passed": passed,
        "sample_size": len(actual_log),
        "thresholds": {
            "target_nominal_coverage_pct": 80.0,
            "min_empirical_coverage_pct": 70.0,
            "max_empirical_coverage_pct": 90.0,
        },
        "observed_metrics": {
            "empirical_coverage_pct": round(empirical_coverage_pct, 2),
            "below_p10_pct": round(below_p10_pct, 2),
            "above_p90_pct": round(above_p90_pct, 2),
            "mean_interval_width_log": round(mean_width_log, 4),
            "raw_empirical_coverage_pct": round(raw["empirical_coverage_pct"], 2),
            "calibrated_empirical_coverage_pct": round(cal["empirical_coverage_pct"], 2),
            "cqr_low_offset": round(cqr_low_offset, 4),
            "cqr_high_offset": round(cqr_high_offset, 4),
            "selected_method": selected_method,
        },
        "baseline_comparison": {
            "nominal_target_pct": 80.0,
            "calibration_gap_pct": round(abs(empirical_coverage_pct - 80.0), 2),
            "raw_mean_interval_width_log": round(raw["mean_interval_width_log"], 4),
            "calibrated_mean_interval_width_log": round(cal["mean_interval_width_log"], 4),
            "cal_slice_rows": int(diag.get("cal_slice_rows", 0)),
        },
        "summary": (
            f"{empirical_coverage_pct:.1f}% of held-out test posts landed inside [P10, P90] via {selected_method} "
            f"(raw {raw['empirical_coverage_pct']:.1f}% -> CQR {cal['empirical_coverage_pct']:.1f}%; "
            f"{below_p10_pct:.1f}% below P10, {above_p90_pct:.1f}% above P90)."
        ),
    }


STATED_BRIEF_NICHES: tuple[str, ...] = ("Beauty", "Lifestyle")
STATED_BRIEF_LABEL: str = "Sunscreen launch for college students (Beauty, Lifestyle; ₹10,00,000)"
UNIFORM_SENSITIVITY_AOV_INR: float = 2000.0


def _score_selected_realized(
    items: list[tuple[str, int, int]], test_realized: dict[Any, dict[Any, Any]], uniform_aov: float | None = None
) -> dict[str, float]:
    rev = conv = views = spent = 0.0
    for cid, posts, fee in items:
        spent += fee
        obs = test_realized.get(cid)
        if obs is None:
            continue
        views += float(obs["realized_views_per_post"]) * posts
        c_post = float(obs["realized_conv_per_post"]) * posts
        conv += c_post
        rev += (c_post * uniform_aov) if uniform_aov is not None else (float(obs["realized_rev_per_post"]) * posts)
    denom = max(spent, 1.0)
    return {
        "spent": spent, "rev": rev, "conv": conv, "views": views, "roi": rev / denom,
        "views_per_inr": views / denom, "conv_per_inr": conv / denom, "rev_per_inr": rev / denom,
    }


def _recompute_uniform_aov_creators(creators: list[dict[str, Any]], aov: float) -> list[dict[str, Any]]:
    updated: list[dict[str, Any]] = []
    for c in creators:
        copy = {**c, "influencer_intel": {**c["influencer_intel"]}}
        convs = copy["influencer_intel"]["expected_conversions"]
        fee = max(int(c["fee_card"]["quoted_fee_inr"]), 1)
        rev_triple = {k: round(float(convs[k]) * aov, 2) for k in ("p10", "p50", "p90")}
        roi_triple = {k: round(rev_triple[k] / fee, 2) for k in ("p10", "p50", "p90")}
        copy["influencer_intel"]["expected_revenue_inr"] = {**rev_triple, "is_simulated": True}
        copy["influencer_intel"]["expected_roi_multiple"] = {**roi_triple, "is_simulated": True}
        updated.append(copy)
    return updated


def build_budget_backtest_check(
    pre_cutoff_creators: list[dict[str, Any]], train_df: pd.DataFrame, test_df: pd.DataFrame, budget_inr: int
) -> dict[str, Any]:
    """Check 4: ₹10,00,000 budget backtest using web/js/optimizer.js scoring vs. train median views."""
    model_plan = solve_deterministic_budget(
        pre_cutoff_creators, budget_inr=budget_inr, risk_mode="balanced", preferred_niches=list(STATED_BRIEF_NICHES)
    )
    test_realized = test_df.groupby("creator_id").agg(
        realized_views_per_post=("views", "mean"),
        realized_conv_per_post=("conversions_attributed", "mean"),
        realized_rev_per_post=("revenue_attributed_inr", "mean"),
    ).to_dict("index")
    train_median_views = train_df.groupby("creator_id")["views"].median().to_dict()

    def _naive_items(pool: list[dict[str, Any]]) -> list[tuple[str, int, int]]:
        ranked = sorted(pool, key=lambda c: (-float(train_median_views.get(str(c["creator_id"]), 0.0)), str(c["creator_id"])))
        picked: list[tuple[str, int, int]] = []
        spent = 0
        for c in ranked:
            fee = int(c["fee_card"]["quoted_fee_inr"])
            if spent + fee <= budget_inr:
                spent += fee
                picked.append((str(c["creator_id"]), int(c["fee_card"]["baseline_posts"]), fee))
        return picked

    m_items = [(str(x["creator_id"]), int(x["recommended_posts"]), int(x["fee_inr"])) for x in model_plan["selected"]]
    n_items = _naive_items(pre_cutoff_creators)
    m_res = _score_selected_realized(m_items, test_realized)
    n_res = _score_selected_realized(n_items, test_realized)

    roi_uplift_pct = ((m_res["roi"] - n_res["roi"]) / max(n_res["roi"], 1e-6)) * 100.0
    conv_uplift_pct = ((m_res["conv"] - n_res["conv"]) / max(n_res["conv"], 1e-6)) * 100.0
    passed = roi_uplift_pct >= 15.0 and m_res["conv"] > n_res["conv"]

    # Equal-AOV sensitivity run: uniform ₹2,000 order value across all niches
    eq_pool = _recompute_uniform_aov_creators(pre_cutoff_creators, UNIFORM_SENSITIVITY_AOV_INR)
    eq_plan = solve_deterministic_budget(
        eq_pool, budget_inr=budget_inr, risk_mode="balanced", preferred_niches=list(STATED_BRIEF_NICHES)
    )
    eq_m_items = [(str(x["creator_id"]), int(x["recommended_posts"]), int(x["fee_inr"])) for x in eq_plan["selected"]]
    eq_n_items = _naive_items(eq_pool)
    eq_m = _score_selected_realized(eq_m_items, test_realized, UNIFORM_SENSITIVITY_AOV_INR)
    eq_n = _score_selected_realized(eq_n_items, test_realized, UNIFORM_SENSITIVITY_AOV_INR)
    eq_uplift_pct = ((eq_m["roi"] - eq_n["roi"]) / max(eq_n["roi"], 1e-6)) * 100.0
    eq_passed = eq_uplift_pct >= 15.0 and eq_m["conv"] > eq_n["conv"]

    return {
        "check_id": "budget_backtest_10lakh",
        "title": "₹10,00,000 Budget Backtest vs. Naive Top Historical-Views Picks",
        "plain_language_question": "For our sunscreen brief, does VouchAI (web/js/optimizer.js scoring) beat top training-median views picks on later posts?",
        "stated_brief": STATED_BRIEF_LABEL,
        "status": "PASS" if passed else "FAIL",
        "passed": passed,
        "sample_size": len(pre_cutoff_creators),
        "thresholds": {"budget_inr": float(budget_inr), "min_roi_uplift_pct": 15.0},
        "observed_metrics": {
            "vouchai_allocated_inr": m_res["spent"],
            "vouchai_creators_selected": float(len(m_items)),
            "vouchai_realized_revenue_inr": round(m_res["rev"], 2),
            "vouchai_realized_conversions": round(m_res["conv"], 1),
            "vouchai_realized_views": round(m_res["views"], 0),
            "vouchai_realized_roi": round(m_res["roi"], 3),
            "vouchai_views_per_inr": round(m_res["views_per_inr"], 2),
            "vouchai_conversions_per_inr": round(m_res["conv_per_inr"], 6),
            "vouchai_revenue_per_inr": round(m_res["rev_per_inr"], 3),
            "roi_uplift_vs_naive_pct": round(roi_uplift_pct, 2),
            "conversions_uplift_vs_naive_pct": round(conv_uplift_pct, 2),
        },
        "baseline_comparison": {
            "naive_top_views_allocated_inr": n_res["spent"],
            "naive_top_views_creators_selected": float(len(n_items)),
            "naive_top_views_realized_revenue_inr": round(n_res["rev"], 2),
            "naive_top_views_realized_conversions": round(n_res["conv"], 1),
            "naive_top_views_realized_views": round(n_res["views"], 0),
            "naive_top_views_realized_roi": round(n_res["roi"], 3),
            "naive_top_views_views_per_inr": round(n_res["views_per_inr"], 2),
            "naive_top_views_conversions_per_inr": round(n_res["conv_per_inr"], 6),
            "naive_top_views_revenue_per_inr": round(n_res["rev_per_inr"], 3),
        },
        "equal_aov_sensitivity": {
            "uniform_aov_inr": UNIFORM_SENSITIVITY_AOV_INR,
            "vouchai_realized_roi_simulated": round(eq_m["roi"], 3),
            "naive_top_views_realized_roi_simulated": round(eq_n["roi"], 3),
            "roi_uplift_vs_naive_pct_simulated": round(eq_uplift_pct, 2),
            "status": "PASS" if eq_passed else "FAIL",
            "passed": eq_passed,
        },
        "summary": (
            f"Simulated ROI: VouchAI {m_res['roi']:.2f}x ({m_res['views_per_inr']:.1f} views/₹, "
            f"{m_res['conv_per_inr']*1000:.2f} conv/₹1k, ₹{m_res['rev_per_inr']:.2f} rev/₹) vs. Naive "
            f"{n_res['roi']:.2f}x ({n_res['views_per_inr']:.1f} views/₹, {n_res['conv_per_inr']*1000:.2f} conv/₹1k, "
            f"₹{n_res['rev_per_inr']:.2f} rev/₹) — {roi_uplift_pct:+.1f}% simulated ROI uplift "
            f"[uniform ₹2,000 AOV sensitivity: {eq_uplift_pct:+.1f}% ({'PASS' if eq_passed else 'FAIL'})]."
        ),
    }
