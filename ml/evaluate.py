"""Evaluate the 4 mandatory EnCode 2027 checks and export creators.json & eval_report.json."""

from __future__ import annotations

import argparse
from dataclasses import replace
import hashlib
import json
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

import pandas as pd

from agents import run_campaign_auditor, run_trend_scout
from checks import (
    build_baseline_comparison_check,
    build_budget_backtest_check,
    build_chronological_check,
    build_interval_calibration_check,
)
from data_loader import LoadedDataset, format_follower_band, load_and_prepare_data
from resolver import resolve_creator_conflict
from train_intel import QuantileIntelBundle, build_creator_intel_summary, predict_quantile_intel, train_quantile_intel


def _assemble_creator_cards(
    history_df: pd.DataFrame,
    bundle: QuantileIntelBundle,
    fee_cards_by_creator: dict[str, dict[str, object]],
) -> list[dict[str, Any]]:
    """Build anonymized Creator_01..N records combining Intel, Trend Scout, Auditor, and Resolver."""
    creators: list[dict[str, Any]] = []
    for creator_id in sorted(history_df["creator_id"].astype(str).unique().tolist()):
        cdf = history_df[history_df["creator_id"] == creator_id].sort_values(["published_at_dt", "post_id"])
        latest = cdf.iloc[-1]
        raw_card = fee_cards_by_creator[creator_id]

        intel = build_creator_intel_summary(bundle, cdf, raw_card)
        trend_scout = run_trend_scout(cdf)
        campaign_auditor = run_campaign_auditor(cdf)
        conflict_res = resolve_creator_conflict(intel, trend_scout, campaign_auditor, raw_card)

        fee_card = dict(raw_card)
        fee_card["recommended_posts"] = conflict_res["recommended_posts"]
        fee_card["max_allowed_fee_inr"] = conflict_res["max_allowed_fee_inr"]

        creators.append(
            {
                "creator_id": creator_id,
                "niche": str(latest["niche"]),
                "tier": str(latest["tier"]),
                "platform": str(latest["platform"]),
                "follower_band": format_follower_band(int(latest["followers_at_post"])),
                "followers_is_simulated": True,
                "outcomes_is_simulated": True,
                "fee_card": fee_card,
                "trend_scout": trend_scout,
                "influencer_intel": intel,
                "campaign_auditor": campaign_auditor,
                "conflict_resolution": conflict_res,
            }
        )
    return creators


def run_evaluation_and_export(
    raw_dir: Path,
    processed_dir: Path,
    out_dir: Path,
    budget_inr: int = 1_000_000,
) -> tuple[dict[str, Any], dict[str, Any]]:
    """Run strict chronological evaluation, 4 mandatory checks, and export web/data JSON artifacts."""
    dataset: LoadedDataset = load_and_prepare_data(raw_dir=raw_dir, processed_dir=processed_dir, test_fraction=0.25)

    train_bundle = train_quantile_intel(dataset.train_df)
    raw_preds = predict_quantile_intel(train_bundle, dataset.test_df, apply_cqr=False)
    cal_preds = predict_quantile_intel(train_bundle, dataset.test_df, apply_cqr=True)

    actual_log = dataset.test_df["log_views"].to_numpy(dtype=float)
    actual_views = dataset.test_df["views"].to_numpy(dtype=float)
    pred_log_p50 = cal_preds["pred_log_views_p50"].to_numpy(dtype=float)
    pred_views_p50 = cal_preds["pred_views_p50"].to_numpy(dtype=float)

    calibration_check = build_interval_calibration_check(
        actual_log,
        raw_preds["pred_log_views_p10"].to_numpy(dtype=float),
        raw_preds["pred_log_views_p90"].to_numpy(dtype=float),
        cal_preds["pred_log_views_p10"].to_numpy(dtype=float),
        cal_preds["pred_log_views_p90"].to_numpy(dtype=float),
        cqr_low_offset=train_bundle.cqr_low_offset,
        cqr_high_offset=train_bundle.cqr_high_offset,
        cal_diag=train_bundle.calibration_diagnostics,
    )
    use_cqr_export = calibration_check["observed_metrics"]["selected_method"] == "cqr_asymmetric"
    eval_bundle = (
        train_bundle
        if use_cqr_export
        else replace(train_bundle, cqr_low_offset=0.0, cqr_high_offset=0.0)
    )
    pre_cutoff_creators = _assemble_creator_cards(dataset.train_df, eval_bundle, dataset.fee_cards_by_creator)

    checks = [
        build_chronological_check(dataset, actual_log, actual_views, pred_log_p50, pred_views_p50),
        build_baseline_comparison_check(dataset, actual_log, pred_log_p50),
        calibration_check,
        build_budget_backtest_check(pre_cutoff_creators, dataset.train_df, dataset.test_df, budget_inr=budget_inr),
    ]
    passed_count = sum(1 for ch in checks if ch["passed"])
    overall_status = "PASS" if passed_count == 4 else "FAIL"

    final_bundle = train_quantile_intel(dataset.full_df)
    if not use_cqr_export:
        final_bundle = replace(final_bundle, cqr_low_offset=0.0, cqr_high_offset=0.0)
    export_creators = _assemble_creator_cards(dataset.full_df, final_bundle, dataset.fee_cards_by_creator)

    now_iso = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    anonymization_policy = {
        "id_pattern": "Creator_01..N",
        "pii_removed": True,
        "simulated_fields": [
            "fee_card",
            "follower_band",
            "expected_conversions",
            "expected_revenue_inr",
            "expected_roi_multiple",
        ],
        "fee_cards_simulated_note": (
            "Fees, inferred follower bands, and conversion/revenue/ROI proxies "
            "are simulated benchmarks; views, likes, comments, and publish timestamps are real public data."
        ),
    }
    creators_payload: dict[str, Any] = {
        "schema_version": "1.0.0",
        "generated_at": now_iso,
        "currency": "INR",
        "anonymization_policy": anonymization_policy,
        "creator_count": len(export_creators),
        "creators": export_creators,
    }

    canonical_digest_src = json.dumps(
        {"creators": export_creators, "checks": checks},
        sort_keys=True,
        separators=(",", ":"),
    ).encode("utf-8")
    repro_hash = hashlib.sha256(canonical_digest_src).hexdigest()

    train_min_date = pd.Timestamp(dataset.train_df["published_at_dt"].min()).strftime("%Y-%m-%d")
    train_max_date = pd.Timestamp(dataset.train_df["published_at_dt"].max()).strftime("%Y-%m-%d")
    test_min_date = pd.Timestamp(dataset.test_df["published_at_dt"].min()).strftime("%Y-%m-%d")
    test_max_date = pd.Timestamp(dataset.test_df["published_at_dt"].max()).strftime("%Y-%m-%d")

    eval_payload: dict[str, Any] = {
        "schema_version": "1.0.0",
        "generated_at": now_iso,
        "overall_status": overall_status,
        "passed_count": passed_count,
        "total_checks": 4,
        "backtest_window": {
            "dataset_source": dataset.dataset_source,
            "train_periods": f"{train_min_date}..{train_max_date}",
            "test_periods": f"{test_min_date}..{test_max_date}",
            "total_episodes": len(dataset.full_df),
        },
        "reproducibility_hash": repro_hash,
        "checks": checks,
    }

    out_dir.mkdir(parents=True, exist_ok=True)
    (out_dir / "creators.json").write_text(json.dumps(creators_payload, indent=2), encoding="utf-8")
    (out_dir / "eval_report.json").write_text(json.dumps(eval_payload, indent=2), encoding="utf-8")
    return creators_payload, eval_payload


def main() -> None:
    parser = argparse.ArgumentParser(description="Run VouchAI ML evaluation and JSON export.")
    root = Path(__file__).resolve().parent.parent
    parser.add_argument("--raw-dir", type=Path, default=root / "data" / "raw")
    parser.add_argument("--processed-dir", type=Path, default=root / "data" / "processed")
    parser.add_argument("--out-dir", type=Path, default=root / "web" / "data")
    parser.add_argument("--budget-inr", type=int, default=1_000_000)
    args = parser.parse_args()

    creators_payload, eval_payload = run_evaluation_and_export(
        raw_dir=args.raw_dir,
        processed_dir=args.processed_dir,
        out_dir=args.out_dir,
        budget_inr=args.budget_inr,
    )
    print(
        f"Exported {creators_payload['creator_count']} creators -> {args.out_dir / 'creators.json'} | "
        f"Eval status: {eval_payload['overall_status']} ({eval_payload['passed_count']}/4)"
    )


if __name__ == "__main__":
    main()
