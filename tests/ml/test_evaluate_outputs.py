"""Integration tests for evaluate.py outputs: web/data/creators.json & eval_report.json."""

from __future__ import annotations

import json
import re
from pathlib import Path

from evaluate import run_evaluation_and_export

ROOT = Path(__file__).resolve().parents[2]


def test_evaluate_exports_valid_creators_and_4_passing_checks(tmp_path: Path) -> None:
    creators_payload, eval_payload = run_evaluation_and_export(
        raw_dir=ROOT / "data" / "raw",
        processed_dir=tmp_path / "processed",
        out_dir=tmp_path / "out",
        budget_inr=1_000_000,
    )

    creators_text = (tmp_path / "out" / "creators.json").read_text(encoding="utf-8")
    eval_text = (tmp_path / "out" / "eval_report.json").read_text(encoding="utf-8")
    assert "@" not in creators_text

    creators = json.loads(creators_text)["creators"]
    assert 24 <= len(creators) <= 40
    for c in creators:
        assert re.match(r"^Creator_\d{2,}$", c["creator_id"])
        assert c["fee_card"]["is_simulated"] is True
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
    assert eval_report["overall_status"] == "PASS"
    assert eval_report["passed_count"] == 4
    assert eval_report["total_checks"] == 4
    check_ids = [ch["check_id"] for ch in eval_report["checks"]]
    assert check_ids == [
        "chronological_split_accuracy",
        "baseline_comparison",
        "interval_calibration_80pct",
        "budget_backtest_10lakh",
    ]
    assert all(ch["passed"] is True for ch in eval_report["checks"])
    assert 24 <= creators_payload["creator_count"] <= 40
    assert eval_payload["overall_status"] == "PASS"
