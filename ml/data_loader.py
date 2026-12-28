"""Data ingestion, deterministic anonymization, simulated fee flagging, and strict chronological splitting."""

from __future__ import annotations

import json
from dataclasses import dataclass
from pathlib import Path
from typing import Final

import numpy as np
import pandas as pd

FEATURE_COLUMNS: Final[list[str]] = [
    "rolling_baseline_log_views_4",
    "rolling_baseline_log_views_12",
    "momentum_delta_4_12",
    "rolling_std_log_views_8",
    "rolling_engagement_rate_4",
    "rolling_comment_share_ratio_4",
    "days_since_last_post",
    "prior_post_count",
    "log_followers_at_post",
    "topic_trend_index_pre",
    "prior_brand_safety_mean_4",
    "is_sponsored",
    "niche_code",
    "tier_code",
    "platform_code",
    "format_code",
]

NICHE_CODES: Final[dict[str, int]] = {
    "Tech": 0,
    "Beauty": 1,
    "Finance": 2,
    "Lifestyle": 3,
    "Food": 4,
    "Gaming": 5,
}
TIER_CODES: Final[dict[str, int]] = {"Nano": 0, "Micro": 1, "Mid": 2, "Macro": 3}
PLATFORM_CODES: Final[dict[str, int]] = {"Instagram": 0, "YouTube": 1, "Multi": 2}
FORMAT_CODES: Final[dict[str, int]] = {"Reel": 0, "Dedicated Video": 1, "Short": 2, "Carousel": 3}


@dataclass(frozen=True)
class LoadedDataset:
    full_df: pd.DataFrame
    train_df: pd.DataFrame
    test_df: pd.DataFrame
    fee_cards_by_creator: dict[str, dict[str, object]]
    cutoff_date: str


def build_anonymization_map(raw_handles: pd.Series) -> dict[str, str]:
    """Map sorted unique handles deterministically to Creator_01..Creator_NN."""
    unique_handles = sorted(raw_handles.astype(str).unique().tolist())
    width = max(2, len(str(len(unique_handles))))
    return {handle: f"Creator_{idx:0{width}d}" for idx, handle in enumerate(unique_handles, start=1)}


def format_follower_band(followers: int) -> str:
    """Convert exact follower counts into coarse bands to avoid re-identification."""
    if followers < 50_000:
        return "25K-50K"
    if followers < 150_000:
        return "50K-150K"
    if followers < 400_000:
        return "150K-400K"
    return "400K-1.2M"


def _compute_strictly_pre_post_features(df: pd.DataFrame) -> pd.DataFrame:
    """Compute lagged/rolling features using only posts strictly before each post went live."""
    ordered = df.sort_values(["creator_id", "published_at_dt", "post_id"]).copy()
    ordered["log_views"] = np.log1p(ordered["views"].astype(float))
    ordered["engagement_rate"] = (
        ordered["likes"].astype(float)
        + ordered["comments"].astype(float)
        + ordered["shares"].astype(float)
    ) / np.maximum(ordered["views"].astype(float), 1.0)
    ordered["comment_share_ratio"] = (
        ordered["comments"].astype(float) + ordered["shares"].astype(float)
    ) / np.maximum(ordered["likes"].astype(float), 1.0)

    grp = ordered.groupby("creator_id", sort=False)

    shifted_log_views = grp["log_views"].shift(1)
    shifted_er = grp["engagement_rate"].shift(1)
    shifted_csr = grp["comment_share_ratio"].shift(1)
    shifted_topic = grp["topic_trend_index"].shift(1)
    shifted_safety = grp["caption_brand_safety_score"].shift(1)
    shifted_date = grp["published_at_dt"].shift(1)

    ordered["rolling_baseline_log_views_4"] = (
        shifted_log_views.groupby(ordered["creator_id"]).rolling(4, min_periods=1).mean().reset_index(level=0, drop=True)
    )
    ordered["rolling_baseline_log_views_12"] = (
        shifted_log_views.groupby(ordered["creator_id"]).rolling(12, min_periods=1).mean().reset_index(level=0, drop=True)
    )
    ordered["momentum_delta_4_12"] = (
        ordered["rolling_baseline_log_views_4"] - ordered["rolling_baseline_log_views_12"]
    )
    ordered["rolling_std_log_views_8"] = (
        shifted_log_views.groupby(ordered["creator_id"]).rolling(8, min_periods=2).std().reset_index(level=0, drop=True)
    ).fillna(0.22)

    ordered["rolling_engagement_rate_4"] = (
        shifted_er.groupby(ordered["creator_id"]).rolling(4, min_periods=1).mean().reset_index(level=0, drop=True)
    )
    ordered["rolling_comment_share_ratio_4"] = (
        shifted_csr.groupby(ordered["creator_id"]).rolling(4, min_periods=1).mean().reset_index(level=0, drop=True)
    )
    ordered["topic_trend_index_pre"] = (
        shifted_topic.groupby(ordered["creator_id"]).rolling(4, min_periods=1).mean().reset_index(level=0, drop=True)
    ).fillna(ordered["topic_trend_index"].astype(float))
    ordered["prior_brand_safety_mean_4"] = (
        shifted_safety.groupby(ordered["creator_id"]).rolling(4, min_periods=1).mean().reset_index(level=0, drop=True)
    ).fillna(0.85)

    ordered["days_since_last_post"] = (
        (ordered["published_at_dt"] - shifted_date).dt.days.fillna(7.0).clip(lower=1.0, upper=90.0)
    )
    ordered["prior_post_count"] = grp.cumcount().astype(float)
    ordered["log_followers_at_post"] = np.log1p(ordered["followers_at_post"].astype(float))

    ordered["niche_code"] = ordered["niche"].map(NICHE_CODES).fillna(-1).astype(int)
    ordered["tier_code"] = ordered["tier"].map(TIER_CODES).fillna(-1).astype(int)
    ordered["platform_code"] = ordered["platform"].map(PLATFORM_CODES).fillna(-1).astype(int)
    ordered["format_code"] = ordered["post_format"].map(FORMAT_CODES).fillna(-1).astype(int)

    # Drop first 3 cold-start posts per creator where prior baseline is unstable
    ordered = ordered[ordered["prior_post_count"] >= 3].copy()
    ordered["target_log_view_lift"] = ordered["log_views"] - ordered["rolling_baseline_log_views_12"]
    return ordered.sort_values(["published_at_dt", "creator_id", "post_id"]).reset_index(drop=True)


def load_and_prepare_data(
    raw_dir: Path,
    processed_dir: Path | None = None,
    test_fraction: float = 0.25,
) -> LoadedDataset:
    """Load raw creator posts, anonymize handles, flag simulated fee cards, and split chronologically."""
    posts_path = raw_dir / "public_creator_posts.csv"
    fees_path = raw_dir / "simulated_fee_cards.json"
    if not posts_path.exists():
        raise FileNotFoundError(f"Missing raw post history CSV: {posts_path}")
    if not fees_path.exists():
        raise FileNotFoundError(f"Missing simulated fee cards JSON: {fees_path}")

    raw_df = pd.read_csv(posts_path)
    handle_map = build_anonymization_map(raw_df["raw_handle"])

    # Anonymize immediately and strip raw handles so PII never enters downstream frames
    anonymized_df = raw_df.copy()
    anonymized_df["creator_id"] = anonymized_df["raw_handle"].astype(str).map(handle_map)
    anonymized_df = anonymized_df.drop(columns=["raw_handle"])
    anonymized_df["published_at_dt"] = pd.to_datetime(anonymized_df["published_at"], utc=False)

    # Normalize post_id so it also contains zero raw handle text
    anonymized_df = anonymized_df.sort_values(["creator_id", "published_at_dt", "post_id"]).reset_index(drop=True)
    anonymized_df["post_seq"] = anonymized_df.groupby("creator_id").cumcount()
    anonymized_df["post_id"] = (
        anonymized_df["creator_id"] + "_p" + anonymized_df["post_seq"].astype(str).str.zfill(3)
    )
    anonymized_df = anonymized_df.drop(columns=["post_seq"])

    raw_fees_payload = json.loads(fees_path.read_text(encoding="utf-8"))
    fee_cards_by_creator: dict[str, dict[str, object]] = {}
    for card in raw_fees_payload["fee_cards"]:
        raw_handle = str(card["raw_handle"])
        if raw_handle not in handle_map:
            continue
        creator_id = handle_map[raw_handle]
        fee_cards_by_creator[creator_id] = {
            "deliverable_type": str(card["deliverable_type"]),
            "baseline_posts": int(card.get("baseline_posts", 3)),
            "quoted_fee_inr": int(card["quoted_fee_inr"]),
            "test_post_fee_inr": int(card["test_post_fee_inr"]),
            "fee_band_inr": [int(card["fee_band_inr"][0]), int(card["fee_band_inr"][1])],
            "is_simulated": True,
            "simulation_source": str(card.get("simulation_source", "synthetic_benchmark_rate_card_v1")),
            "fee_disclosure": str(
                card.get("fee_disclosure", "Simulated benchmark fee card (not a live creator quote)")
            ),
        }

    featured_df = _compute_strictly_pre_post_features(anonymized_df)

    # Strict chronological split by unique sorted dates so train max date < test min date
    unique_dates = sorted(featured_df["published_at_dt"].unique())
    split_idx = max(1, round(len(unique_dates) * (1.0 - test_fraction)))
    if split_idx >= len(unique_dates):
        split_idx = len(unique_dates) - 1
    cutoff_dt = unique_dates[split_idx - 1]
    cutoff_date = pd.Timestamp(cutoff_dt).strftime("%Y-%m-%d")

    train_df = featured_df[featured_df["published_at_dt"] <= cutoff_dt].copy().reset_index(drop=True)
    test_df = featured_df[featured_df["published_at_dt"] > cutoff_dt].copy().reset_index(drop=True)

    if train_df.empty or test_df.empty:
        raise ValueError("Chronological split produced an empty train or test partition.")
    if train_df["published_at_dt"].max() >= test_df["published_at_dt"].min():
        raise ValueError("Chronological split leakage detected: train max >= test min.")

    if processed_dir is not None:
        processed_dir.mkdir(parents=True, exist_ok=True)
        drop_dt = ["published_at_dt"]
        featured_df.drop(columns=drop_dt).to_csv(processed_dir / "posts_features.csv", index=False)
        train_df.drop(columns=drop_dt).to_csv(processed_dir / "train_posts.csv", index=False)
        test_df.drop(columns=drop_dt).to_csv(processed_dir / "test_posts.csv", index=False)
        (processed_dir / "fee_cards_anonymized.json").write_text(
            json.dumps(fee_cards_by_creator, indent=2, sort_keys=True), encoding="utf-8"
        )

    return LoadedDataset(
        full_df=featured_df,
        train_df=train_df,
        test_df=test_df,
        fee_cards_by_creator=fee_cards_by_creator,
        cutoff_date=cutoff_date,
    )
