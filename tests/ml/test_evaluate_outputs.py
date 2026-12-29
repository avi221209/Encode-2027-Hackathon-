"""Integration tests for evaluate.py outputs: web/data/creators.json & eval_report.json."""

from __future__ import annotations

import json
import re
from pathlib import Path

from evaluate import run_evaluation_and_export

ROOT = Path(__file__).resolve().parents[2]


def test_evaluate_exports_valid_creators_and_consistent_checks(tmp_path: Path) -> None:
    creators_payload, eval_payload = run_evaluation_and_export(
        raw_dir=ROOT / "data" / "raw",
        processed_dir=tmp_path / "processed",
        out_dir=tmp_path / "out",
        budget_inr=1_000_000,
    )

    creators_text = (tmp_path / "out" / "creators.json").read_text(encoding="utf-8")
    eval_text = (tmp_path / "out" / "eval_report.json").read_text(encoding="utf-8")
    assert "@" not in creators_text
    assert "SpendRight" not in creators_text
    assert "SpendRight" not in eval_text
    assert "LLM" not in eval_text and "llm_heuristic" not in eval_text
    assert "most_followed" not in eval_text and "Most-Followed" not in eval_text

    creators_doc = json.loads(creators_text)
    sim_fields = set(creators_doc["anonymization_policy"]["simulated_fields"])
    assert {"fee_card", "follower_band", "expected_conversions", "expected_revenue_inr", "expected_roi_multiple"}.issubset(sim_fields)
    assert "shares" not in sim_fields

    creators = creators_doc["creators"]
    assert 24 <= len(creators) <= 40
    for c in creators:
        assert re.match(r"^Creator_\d{2,}$", c["creator_id"])
        assert c["fee_card"]["is_simulated"] is True
        assert c["followers_is_simulated"] is True
        assert "shares_is_simulated" not in c
        assert c["outcomes_is_simulated"] is True
        assert c["influencer_intel"]["expected_conversions"]["is_simulated"] is True
        assert c["influencer_intel"]["expected_revenue_inr"]["is_simulated"] is True
        assert c["influencer_intel"]["expected_roi_multiple"]["is_simulated"] is True
        intel = c["influencer_intel"]
        for metric in ("expected_views", "engagement_lift", "expected_conversions", "expected_revenue_inr", "expected_roi_multiple"):
            triple = intel[metric]
            assert triple["p10"] <= triple["p50"] <= triple["p90"]
        assert c["trend_scout"]["momentum_label"] in {"Rising", "Stable", "Fading"}
        assert c["campaign_auditor"]["trust_status"] in {"Verified", "Needs Review"}

    # Verify at least one HYPE_VS_AUDIT_REVIEW conflict capped at 50%
    hype_conflicts = [c for c in creators if c["conflict_resolution"]["conflict_type"] == "HYPE_VS_AUDIT_REVIEW"]
    assert len(hype_conflicts) >= 1
    assert all(c["conflict_resolution"]["allocation_cap_pct"] == 50 for c in hype_conflicts)

    eval_report = json.loads(eval_text)
    assert eval_report["total_checks"] == 4
    check_ids = [ch["check_id"] for ch in eval_report["checks"]]
    assert check_ids == [
        "chronological_split_accuracy",
        "baseline_comparison",
        "interval_calibration_80pct",
        "budget_backtest_10lakh",
    ]
    by_id = {ch["check_id"]: ch for ch in eval_report["checks"]}
    c1, c2, c3, c4 = (
        by_id["chronological_split_accuracy"],
        by_id["baseline_comparison"],
        by_id["interval_calibration_80pct"],
        by_id["budget_backtest_10lakh"],
    )
    expected = {
        "chronological_split_accuracy": (
            c1["observed_metrics"]["leaked_rows"] <= c1["thresholds"]["max_leaked_rows"]
            and c1["observed_metrics"]["log_views_mae"] <= c1["thresholds"]["max_log_views_mae"]
            and c1["observed_metrics"]["log_views_rmse"] <= c1["thresholds"]["max_log_views_rmse"]
        ),
        "baseline_comparison": (
            c2["observed_metrics"]["mae_reduction_vs_rolling_avg_pct"] >= c2["thresholds"]["min_mae_improvement_vs_rolling_pct"]
            and c2["observed_metrics"]["mae_reduction_vs_rule_based_heuristic_pct"] >= c2["thresholds"]["min_mae_improvement_vs_rule_based_pct"]
            and c2["observed_metrics"]["intel_log_views_rmse"] < c2["baseline_comparison"]["rolling_avg_log_views_rmse"]
            and c2["observed_metrics"]["intel_log_views_rmse"] < c2["baseline_comparison"]["rule_based_heuristic_log_views_rmse"]
        ),
        "interval_calibration_80pct": (
            c3["thresholds"]["min_empirical_coverage_pct"]
            <= c3["observed_metrics"]["empirical_coverage_pct"]
            <= c3["thresholds"]["max_empirical_coverage_pct"]
        ),
        "budget_backtest_10lakh": (
            c4["observed_metrics"]["roi_uplift_vs_naive_pct"] >= c4["thresholds"]["min_roi_uplift_pct"]
            and c4["observed_metrics"]["vouchai_realized_conversions"] > c4["baseline_comparison"]["naive_top_views_realized_conversions"]
        ),
    }
    for ch in eval_report["checks"]:
        assert ch["passed"] is expected[ch["check_id"]]
        assert ch["status"] == ("PASS" if ch["passed"] else "FAIL")
    eq = c4["equal_aov_sensitivity"]
    assert eq["status"] == ("PASS" if eq["passed"] else "FAIL")
    expected_passed = sum(1 for ch in eval_report["checks"] if ch["passed"])
    assert eval_report["passed_count"] == expected_passed
    assert eval_report["overall_status"] == ("PASS" if expected_passed == eval_report["total_checks"] else "FAIL")
    assert "rule_based_heuristic_log_views_mae" in c2["baseline_comparison"]
    assert "vouchai_realized_roi" in c4["observed_metrics"]
    assert "naive_top_views_realized_roi" in c4["baseline_comparison"]
    assert 24 <= creators_payload["creator_count"] <= 40
    assert eval_payload["overall_status"] == eval_report["overall_status"]
    assert eval_payload["passed_count"] == eval_report["passed_count"]
