"""Data ingestion, deterministic anonymization, simulated fee flagging, and strict chronological splitting."""

from __future__ import annotations

import hashlib
import json
from dataclasses import dataclass
from pathlib import Path
from typing import Final

import numpy as np
import pandas as pd

from real_ingest import find_real_dataset, prepare_real_youtube_df
from seed_raw import generate_raw_datasets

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
    "title_length",
    "title_word_count",
    "has_number_in_title",
    "has_caps_hook",
    "tag_count",
    "publish_dow",
    "publish_hour",
    "is_sponsored",
    "niche_code",
    "tier_code",
    "platform_code",
    "format_code",
]

NICHE_CODES: Final[dict[str, int]] = {"Tech": 0, "Beauty": 1, "Finance": 2, "Lifestyle": 3, "Food": 4, "Gaming": 5}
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
    dataset_source: str


def build_anonymization_map(raw_handles: pd.Series) -> dict[str, str]:
    """Map unique handles deterministically by SHA-256 hash to Creator_01..Creator_NN."""
    unique_handles = sorted(
        raw_handles.astype(str).unique().tolist(),
        key=lambda h: hashlib.sha256(h.encode("utf-8")).hexdigest(),
    )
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
        ordered["likes"].astype(float) + ordered["comments"].astype(float) + ordered["shares"].astype(float)
    ) / np.maximum(ordered["views"].astype(float), 1.0)
    ordered["comment_share_ratio"] = (
        ordered["comments"].astype(float) + ordered["shares"].astype(float)
    ) / np.maximum(ordered["likes"].astype(float), 1.0)

    grp = ordered.groupby("creator_id", sort=False)
    shifted_lv = grp["log_views"].shift(1)
    shifted_er = grp["engagement_rate"].shift(1)
    shifted_csr = grp["comment_share_ratio"].shift(1)
    shifted_topic = grp["topic_trend_index"].shift(1)
    shifted_safety = grp["caption_brand_safety_score"].shift(1)
    shifted_date = grp["published_at_dt"].shift(1)

    ordered["rolling_baseline_log_views_4"] = (
        shifted_lv.groupby(ordered["creator_id"]).rolling(4, min_periods=1).median().reset_index(level=0, drop=True)
    )
    ordered["rolling_baseline_log_views_12"] = (
        shifted_lv.groupby(ordered["creator_id"]).rolling(12, min_periods=1).median().reset_index(level=0, drop=True)
    )
    ordered["momentum_delta_4_12"] = ordered["rolling_baseline_log_views_4"] - ordered["rolling_baseline_log_views_12"]
    ordered["rolling_std_log_views_8"] = (
        shifted_lv.groupby(ordered["creator_id"]).rolling(8, min_periods=2).std().reset_index(level=0, drop=True)
    ).fillna(0.25)

    ordered["rolling_engagement_rate_4"] = (
        shifted_er.groupby(ordered["creator_id"]).rolling(4, min_periods=1).median().reset_index(level=0, drop=True)
    )
    ordered["rolling_comment_share_ratio_4"] = (
        shifted_csr.groupby(ordered["creator_id"]).rolling(4, min_periods=1).median().reset_index(level=0, drop=True)
    )
    ordered["topic_trend_index_pre"] = (
        shifted_topic.groupby(ordered["creator_id"]).rolling(4, min_periods=1).mean().reset_index(level=0, drop=True)
    ).fillna(ordered["topic_trend_index"].astype(float))
    ordered["prior_brand_safety_mean_4"] = (
        shifted_safety.groupby(ordered["creator_id"]).rolling(4, min_periods=1).mean().reset_index(level=0, drop=True)
    ).fillna(0.85)

    ordered["days_since_last_post"] = (
        (ordered["published_at_dt"] - shifted_date).dt.days.fillna(7.0).clip(lower=0.25, upper=120.0)
    )
    ordered["prior_post_count"] = grp.cumcount().astype(float)
    ordered["log_followers_at_post"] = np.log1p(ordered["followers_at_post"].astype(float))

    for col, default_val in (
        ("title_length", 48.0),
        ("title_word_count", 8.0),
        ("has_number_in_title", 0.0),
        ("has_caps_hook", 0.0),
        ("tag_count", 10.0),
        ("publish_dow", 3.0),
        ("publish_hour", 15.0),
    ):
        if col not in ordered.columns:
            ordered[col] = default_val
        ordered[col] = ordered[col].astype(float)

    ordered["niche_code"] = ordered["niche"].map(NICHE_CODES).fillna(-1).astype(int)
    ordered["tier_code"] = ordered["tier"].map(TIER_CODES).fillna(-1).astype(int)
    ordered["platform_code"] = ordered["platform"].map(PLATFORM_CODES).fillna(-1).astype(int)
    ordered["format_code"] = ordered["post_format"].map(FORMAT_CODES).fillna(-1).astype(int)

    # Drop first 3 cold-start posts per creator where prior baseline is unstable
    ordered = ordered[ordered["prior_post_count"] >= 3].copy()
    ordered["target_log_view_lift"] = ordered["log_views"] - ordered["rolling_baseline_log_views_12"]
    return ordered.sort_values(["published_at_dt", "creator_id", "post_id"]).reset_index(drop=True)


def _load_seeded_fallback(raw_dir: Path) -> tuple[pd.DataFrame, dict[str, dict[str, object]]]:
    posts_path = raw_dir / "public_creator_posts.csv"
    fees_path = raw_dir / "simulated_fee_cards.json"
    if not posts_path.exists() or not fees_path.exists():
        posts_path, fees_path = generate_raw_datasets(raw_dir)

    raw_df = pd.read_csv(posts_path)
    handle_map = build_anonymization_map(raw_df["raw_handle"])
    anonymized_df = raw_df.copy()
    anonymized_df["creator_id"] = anonymized_df["raw_handle"].astype(str).map(handle_map)
    anonymized_df = anonymized_df.drop(columns=["raw_handle"])
    anonymized_df["published_at_dt"] = pd.to_datetime(anonymized_df["published_at"], utc=False)
    anonymized_df = anonymized_df.sort_values(["creator_id", "published_at_dt", "post_id"]).reset_index(drop=True)
    anonymized_df["post_seq"] = anonymized_df.groupby("creator_id").cumcount()
    anonymized_df["post_id"] = anonymized_df["creator_id"] + "_p" + anonymized_df["post_seq"].astype(str).str.zfill(3)
    anonymized_df = anonymized_df.drop(columns=["post_seq"])

    raw_fees_payload = json.loads(fees_path.read_text(encoding="utf-8"))
    fee_cards_by_creator: dict[str, dict[str, object]] = {}
    for card in raw_fees_payload["fee_cards"]:
        raw_handle = str(card["raw_handle"])
        if raw_handle not in handle_map:
            continue
        cid = handle_map[raw_handle]
        fee_cards_by_creator[cid] = {
            "deliverable_type": str(card["deliverable_type"]),
            "baseline_posts": int(card.get("baseline_posts", 3)),
            "quoted_fee_inr": int(card["quoted_fee_inr"]),
            "test_post_fee_inr": int(card["test_post_fee_inr"]),
            "fee_band_inr": [int(card["fee_band_inr"][0]), int(card["fee_band_inr"][1])],
            "is_simulated": True,
            "simulation_source": str(card.get("simulation_source", "synthetic_benchmark_rate_card_v1")),
            "fee_disclosure": str(card.get("fee_disclosure", "Simulated benchmark fee card (not a live creator quote)")),
        }
    return anonymized_df, fee_cards_by_creator


def load_and_prepare_data(
    raw_dir: Path,
    processed_dir: Path | None = None,
    test_fraction: float = 0.25,
) -> LoadedDataset:
    """Load real dataset if present (or CI seed fallback), anonymize, and split chronologically."""
    real_path = find_real_dataset(raw_dir)
    if real_path is not None:
        anonymized_df, fee_cards_by_creator = prepare_real_youtube_df(real_path)
        dataset_source = f"real_public:{real_path.name}"
    else:
        anonymized_df, fee_cards_by_creator = _load_seeded_fallback(raw_dir)
        dataset_source = "ci_seeded_fallback:public_creator_posts.csv"

    featured_df = _compute_strictly_pre_post_features(anonymized_df)

    # Strict chronological split on unique sorted calendar dates (75% older train, 25% newer test)
    featured_df["pub_day"] = featured_df["published_at_dt"].dt.normalize()
    unique_dates = sorted(featured_df["pub_day"].unique())
    split_idx = max(1, round(len(unique_dates) * (1.0 - test_fraction)))
    if split_idx >= len(unique_dates):
        split_idx = len(unique_dates) - 1
    cutoff_dt = unique_dates[split_idx - 1]
    cutoff_date = pd.Timestamp(cutoff_dt).strftime("%Y-%m-%d")

    train_df = featured_df[featured_df["pub_day"] <= cutoff_dt].drop(columns=["pub_day"]).copy().reset_index(drop=True)
    test_df = featured_df[featured_df["pub_day"] > cutoff_dt].drop(columns=["pub_day"]).copy().reset_index(drop=True)
    featured_df = featured_df.drop(columns=["pub_day"])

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
        dataset_source=dataset_source,
    )
