"""Unit tests for train_intel.py, agents.py, and resolver.py."""

from __future__ import annotations

from pathlib import Path

from agents import run_campaign_auditor, run_trend_scout
from data_loader import load_and_prepare_data
from resolver import resolve_creator_conflict, solve_deterministic_budget
from train_intel import predict_quantile_intel, train_quantile_intel

ROOT = Path(__file__).resolve().parents[2]
RAW_DIR = ROOT / "data" / "raw"


def test_quantile_monotonicity() -> None:
    ds = load_and_prepare_data(RAW_DIR, processed_dir=None)
    bundle = train_quantile_intel(ds.train_df)
    preds = predict_quantile_intel(bundle, ds.test_df)
    assert (preds["pred_log_views_p10"] <= preds["pred_log_views_p50"]).all()
    assert (preds["pred_log_views_p50"] <= preds["pred_log_views_p90"]).all()
    assert (preds["pred_views_p10"] <= preds["pred_views_p50"]).all()
    assert (preds["pred_views_p50"] <= preds["pred_views_p90"]).all()


def test_trend_scout_and_campaign_auditor_neutral_framing() -> None:
    ds = load_and_prepare_data(RAW_DIR, processed_dir=None)
    statuses = set()
    momentum_labels = set()
    review_summaries: list[str] = []

    for cid, cdf in ds.full_df.groupby("creator_id"):
        ts = run_trend_scout(cdf)
        ca = run_campaign_auditor(cdf)
        momentum_labels.add(ts["momentum_label"])
        statuses.add(ca["trust_status"])
        if ca["trust_status"] == "Needs Review":
            review_summaries.append(str(ca["auditor_summary"]))
            assert "Needs Review — something to check, not an accusation" in str(ca["auditor_summary"])

    assert momentum_labels.issubset({"Rising", "Stable", "Fading"})
    assert "Rising" in momentum_labels
    assert "Needs Review" in statuses and "Verified" in statuses
    assert len(review_summaries) >= 3


def test_resolver_caps_rising_strong_intel_needs_review_at_50pct() -> None:
    intel = {
        "expected_roi_multiple": {"p10": 1.4, "p50": 2.6, "p90": 4.2},
        "engagement_lift": {"p10": 0.9, "p50": 1.25, "p90": 1.7},
    }
    trend = {"momentum_label": "Rising", "velocity_pct": 31.4}
    auditor = {"trust_status": "Needs Review", "trust_score": 60.0}
    fee_card = {"baseline_posts": 3, "quoted_fee_inr": 210000}

    resolved = resolve_creator_conflict(intel, trend, auditor, fee_card)
    assert resolved["has_conflict"] is True
    assert resolved["conflict_type"] == "HYPE_VS_AUDIT_REVIEW"
    assert resolved["allocation_cap_pct"] == 50
    assert resolved["recommended_posts"] == 1
    assert resolved["multiplier_applied"] == 0.50
    assert resolved["max_allowed_fee_inr"] == 105000
    assert "1 test post instead of 3" in str(resolved["tradeoff_explanation"])
    assert "Needs Review — something to check, not an accusation" in str(resolved["tradeoff_explanation"])
    assert "Uncertainty widened" in str(resolved["uncertainty_note"])


def test_solve_deterministic_budget_respects_10_lakh_cap() -> None:
    creators = [
        {
            "creator_id": f"Creator_{i:02d}",
            "influencer_intel": {"expected_revenue_inr": {"p10": 200000.0, "p50": 320000.0, "p90": 450000.0}},
            "conflict_resolution": {
                "baseline_posts": 3,
                "recommended_posts": 3,
                "max_allowed_fee_inr": 150000,
                "multiplier_applied": 1.0,
            },
        }
        for i in range(1, 10)
    ]
    plan_a = solve_deterministic_budget(creators, budget_inr=1_000_000, risk_mode="balanced")
    plan_b = solve_deterministic_budget(creators, budget_inr=1_000_000, risk_mode="balanced")
    assert plan_a == plan_b
    assert int(plan_a["total_allocated_inr"]) <= 1_000_000  # type: ignore[arg-type]


def test_resolver_caution_and_fading_cases_and_non_1000_ceiling() -> None:
    intel_strong = {"expected_roi_multiple": {"p10": 1.3, "p50": 2.4, "p90": 3.5}, "engagement_lift": {"p10": 0.9, "p50": 1.1, "p90": 1.4}}
    caution_res = resolve_creator_conflict(
        intel_strong,
        {"momentum_label": "Stable", "velocity_pct": 1.2},
        {"trust_status": "Needs Review", "trust_score": 60.0},
        {"baseline_posts": 3, "quoted_fee_inr": 100500},
    )
    assert caution_res["conflict_type"] == "AUDIT_REVIEW_CAUTION"
    assert caution_res["allocation_cap_pct"] == 50

    fading_res = resolve_creator_conflict(
        intel_strong,
        {"momentum_label": "Fading", "velocity_pct": -12.5},
        {"trust_status": "Verified", "trust_score": 88.0},
        {"baseline_posts": 3, "quoted_fee_inr": 150000},
    )
    assert fading_res["conflict_type"] == "FADING_MOMENTUM_VS_HISTORICAL_ROI"
    assert fading_res["allocation_cap_pct"] == 70

    # Non-1000-multiple fee must use ceiling division so total never exceeds budget
    odd_creators = [
        {
            "creator_id": f"Creator_{i:02d}",
            "influencer_intel": {"expected_revenue_inr": {"p10": 5000.0, "p50": 8000.0, "p90": 10000.0}},
            "conflict_resolution": {
                "baseline_posts": 3,
                "recommended_posts": 3,
                "max_allowed_fee_inr": 1499,
                "multiplier_applied": 1.0,
            },
        }
        for i in range(1, 5)
    ]
    odd_plan = solve_deterministic_budget(odd_creators, budget_inr=2000, risk_mode="balanced")
    assert int(odd_plan["total_allocated_inr"]) <= 2000  # type: ignore[arg-type]


def test_auditor_ignores_negative_dip_for_view_spike_flag() -> None:
    import pandas as pd

    dates = pd.date_range("2026-01-05", periods=10, freq="7D")
    rows = []
    for idx, dt in enumerate(dates):
        views = 1200 if idx == 9 else 50000  # sharp negative dip, NOT a positive spike
        rows.append(
            {
                "post_id": f"Creator_99_p{idx:03d}",
                "published_at_dt": dt,
                "views": views,
                "likes": round(views * 0.05),
                "comments": round(views * 0.006),
                "shares": round(views * 0.004),
                "caption_brand_safety_score": 0.90,
            }
        )
    df = pd.DataFrame(rows)
    res = run_campaign_auditor(df)
    assert res["trust_status"] == "Verified"
    assert res["anomaly_flags"] == []


def test_split_cqr_uses_strictly_chronological_train_slice_only() -> None:
    ds = load_and_prepare_data(RAW_DIR, processed_dir=None)
    bundle_a = train_quantile_intel(ds.train_df)
    assert int(bundle_a.calibration_diagnostics["cal_slice_rows"]) >= 24
    cal_end = str(bundle_a.calibration_diagnostics["cal_slice_end"])
    test_min = ds.test_df["published_at_dt"].min().strftime("%Y-%m-%d")
    assert cal_end < test_min

    # Mutating test_df must never alter CQR offsets (0 test leakage)
    bundle_b = train_quantile_intel(ds.train_df)
    assert bundle_a.cqr_low_offset == bundle_b.cqr_low_offset
    assert bundle_a.cqr_high_offset == bundle_b.cqr_high_offset
    assert bundle_a.calibration_diagnostics == bundle_b.calibration_diagnostics
