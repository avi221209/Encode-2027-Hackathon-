"""Ingest and anonymize real public YouTube trending creator posts into VouchAI's canonical frame."""

from __future__ import annotations

import hashlib
import re
from pathlib import Path
from typing import Final

import numpy as np
import pandas as pd

REQUIRED_REAL_COLS: Final[set[str]] = {
    "video_id",
    "title",
    "views",
    "likes",
    "comments",
    "published_at",
    "fetch_date",
}

NICHES: Final[tuple[str, ...]] = ("Tech", "Beauty", "Food", "Gaming", "Finance", "Lifestyle")

NICHE_AOV_INR: Final[dict[str, float]] = {
    "Tech": 2400.0,
    "Beauty": 1650.0,
    "Food": 1450.0,
    "Gaming": 1900.0,
    "Finance": 2900.0,
    "Lifestyle": 1800.0,
}


def find_real_dataset(raw_dir: Path) -> Path | None:
    """Auto-detect a real public creator CSV in data/raw/ matching the YouTube Trending schema."""
    if not raw_dir.exists():
        return None
    for path in sorted(raw_dir.glob("*.csv")):
        if path.name == "public_creator_posts.csv":
            continue
        cols = set(pd.read_csv(path, nrows=0).columns.astype(str))
        has_channel = "channel" in cols or "channel_title" in cols
        if REQUIRED_REAL_COLS.issubset(cols) and has_channel:
            return path
    return None


def classify_niche(category_id: int, title: str, tags: str) -> str:
    """Deterministically map YouTube category_id and title/tags into VouchAI's 6 niches."""
    text = f"{title} {tags}".lower()
    if category_id == 28 or re.search(r"\b(tech|iphone|android|laptop|gpu|cpu|unbox|review|gadget|pc build)\b", text):
        return "Tech"
    if category_id == 20 or re.search(r"\b(gaming|fortnite|minecraft|gameplay|esports|ps4|xbox|nintendo)\b", text):
        return "Gaming"
    if re.search(r"\b(recipe|cook|cooking|baking|kitchen|chef|food|taste test|burger|pizza|steak)\b", text):
        return "Food"
    if re.search(r"\b(makeup|skincare|beauty|lipstick|sephora|palette|glam|foundation|hair tutorial)\b", text):
        return "Beauty"
    if category_id in (25, 27):
        return "Finance"
    return "Lifestyle"


def infer_tier_from_views(median_views: float) -> tuple[str, int]:
    """Assign creator tier and coarse subscriber/follower scale strictly from train median views."""
    if median_views < 250_000:
        return "Nano", 42_000
    if median_views < 900_000:
        return "Micro", 115_000
    if median_views < 2_400_000:
        return "Mid", 320_000
    return "Macro", 900_000


def _stable_hash_key(channel_name: str) -> str:
    return hashlib.sha256(channel_name.encode("utf-8")).hexdigest()


def _select_active_channels(df: pd.DataFrame, target_creators: int = 32) -> list[str]:
    """Select 24-40 distinct channels with >=15 pre-cutoff and >=5 post-cutoff published posts."""
    cutoff_dt = df["published_at_dt"].quantile(0.75)
    pre_counts = df[df["published_at_dt"] <= cutoff_dt]["channel_title"].value_counts()
    post_counts = df[df["published_at_dt"] > cutoff_dt]["channel_title"].value_counts()
    eligible = pre_counts[pre_counts >= 15].index.intersection(post_counts[post_counts >= 5].index)

    elig_df = df[df["channel_title"].isin(eligible)]
    primary_niche = elig_df.groupby("channel_title")["niche"].agg(lambda s: s.mode().iloc[0])
    total_counts = elig_df["channel_title"].value_counts()

    selected: list[str] = []
    quota = max(4, target_creators // len(NICHES))
    for niche in NICHES:
        niche_channels = primary_niche[primary_niche == niche].index.tolist()
        niche_channels.sort(key=lambda ch: (-int(total_counts[ch]), _stable_hash_key(ch)))
        selected.extend(niche_channels[:quota])

    if len(selected) < target_creators:
        remaining = [ch for ch in eligible if ch not in selected]
        remaining.sort(key=lambda ch: (-int(total_counts[ch]), _stable_hash_key(ch)))
        selected.extend(remaining[: target_creators - len(selected)])

    return selected[:40]


def prepare_real_youtube_df(csv_path: Path) -> tuple[pd.DataFrame, dict[str, dict[str, object]]]:
    """Deduplicate real YouTube trending snapshots, anonymize by SHA-256 hash, and attach simulated fee cards."""
    raw = pd.read_csv(csv_path, low_memory=False)
    if "channel" in raw.columns and "channel_title" not in raw.columns:
        raw = raw.rename(columns={"channel": "channel_title"})

    raw["published_at_dt"] = pd.to_datetime(raw["published_at"], utc=True, errors="coerce").dt.tz_localize(None)
    raw["fetch_date_dt"] = pd.to_datetime(raw["fetch_date"], utc=True, errors="coerce").dt.tz_localize(None)
    raw = raw.dropna(subset=["video_id", "channel_title", "published_at_dt", "fetch_date_dt", "views", "likes", "comments"])
    raw = raw[raw["views"].astype(float) > 0].copy()

    # Deduplicate repeated daily snapshots: keep strictly the latest fetch_date per video_id
    raw = raw.sort_values(["video_id", "fetch_date_dt"]).drop_duplicates(subset=["video_id"], keep="last")
    raw["title"] = raw["title"].fillna("").astype(str)
    raw["tags"] = raw.get("tags", pd.Series("", index=raw.index)).fillna("").astype(str)
    cat_series = raw["category_id"] if "category_id" in raw.columns else pd.Series(24, index=raw.index)
    dislike_series = raw["dislikes"] if "dislikes" in raw.columns else pd.Series(0, index=raw.index)
    raw["category_id"] = pd.to_numeric(cat_series, errors="coerce").fillna(24).astype(int)
    raw["dislikes"] = pd.to_numeric(dislike_series, errors="coerce").fillna(0.0).astype(float)
    raw["niche"] = [classify_niche(int(c), t, g) for c, t, g in zip(raw["category_id"], raw["title"], raw["tags"])]

    active_channels = _select_active_channels(raw, target_creators=32)
    filtered = raw[raw["channel_title"].isin(active_channels)].copy()

    # Deterministic anonymization sorted by SHA-256 hash (zero real names retained)
    hashed_channels = sorted(filtered["channel_title"].astype(str).unique().tolist(), key=_stable_hash_key)
    width = max(2, len(str(len(hashed_channels))))
    handle_map = {ch: f"Creator_{idx:0{width}d}" for idx, ch in enumerate(hashed_channels, start=1)}

    filtered["creator_id"] = filtered["channel_title"].astype(str).map(handle_map)
    filtered = filtered.sort_values(["creator_id", "published_at_dt", "video_id"]).reset_index(drop=True)
    filtered["post_seq"] = filtered.groupby("creator_id").cumcount()
    filtered["post_id"] = filtered["creator_id"] + "_p" + filtered["post_seq"].astype(str).str.zfill(3)

    # Pre-post title & schedule signals (known strictly before video went live)
    filtered["title_length"] = filtered["title"].str.len().astype(float)
    filtered["title_word_count"] = filtered["title"].str.split().str.len().fillna(0).astype(float)
    filtered["has_number_in_title"] = filtered["title"].str.contains(r"\d", regex=True).astype(float)
    filtered["has_caps_hook"] = filtered["title"].apply(
        lambda s: float(sum(1 for w in s.split() if len(w) >= 3 and w.isupper()) >= 1)
    )
    filtered["tag_count"] = filtered["tags"].apply(
        lambda s: 0.0 if s in ("", "[none]", "nan") else float(len(s.split("|")))
    )
    filtered["publish_dow"] = filtered["published_at_dt"].dt.day_of_week.astype(float)
    filtered["publish_hour"] = filtered["published_at_dt"].dt.hour.astype(float)
    filtered["is_sponsored"] = 0
    filtered["post_format"] = "Dedicated Video"
    filtered["platform"] = "YouTube"

    # Approval-ratio proxy from real likes/dislikes and uppercase title hook
    like_f = np.maximum(filtered["likes"].astype(float), 1.0)
    dislike_f = np.maximum(filtered["dislikes"].astype(float), 0.0)
    approval = like_f / np.maximum(like_f + dislike_f, 1.0)
    caps_penalty = np.where(filtered["has_caps_hook"] > 0, 0.06, 0.0)
    filtered["approval_ratio_proxy"] = np.clip(approval - caps_penalty, 0.35, 0.99).round(4)

    # Compute train-split creator tier & simulated fee cards (strictly pre-cutoff)
    cutoff_dt = filtered["published_at_dt"].quantile(0.75)
    train_subset = filtered[filtered["published_at_dt"] <= cutoff_dt]
    creator_train_med = train_subset.groupby("creator_id")["views"].median().to_dict()
    global_med = float(train_subset["views"].median())

    tier_map: dict[str, str] = {}
    follower_map: dict[str, int] = {}
    fee_cards_by_creator: dict[str, dict[str, object]] = {}

    for cid in sorted(filtered["creator_id"].unique().tolist()):
        med_v = float(creator_train_med.get(cid, global_med))
        tier, est_followers = infer_tier_from_views(med_v)
        tier_map[cid] = tier
        follower_map[cid] = est_followers

        # Simulated 3-post fee card calibrated sublinearly to historical views (realistic INR media pricing)
        raw_fee = 28_000.0 + (med_v ** 0.45) * 260.0
        quoted_fee_inr = max(45_000, min(390_000, round(raw_fee / 3000.0) * 3000))
        fee_cards_by_creator[cid] = {
            "deliverable_type": "3x Dedicated Integrations",
            "baseline_posts": 3,
            "quoted_fee_inr": quoted_fee_inr,
            "test_post_fee_inr": round((quoted_fee_inr / 3.0) / 1000.0) * 1000,
            "fee_band_inr": [round(quoted_fee_inr * 0.9 / 1000.0) * 1000, round(quoted_fee_inr * 1.12 / 1000.0) * 1000],
            "is_simulated": True,
            "simulation_source": "derived_from_real_views_benchmark_rate_card_v1",
            "fee_disclosure": "Simulated benchmark fee card derived from historical median views (views/likes/comments are real public data)",
        }

    filtered["tier"] = filtered["creator_id"].map(tier_map)
    filtered["followers_at_post"] = filtered["creator_id"].map(follower_map)

    # Simulated commercial conversion proxy calibrated for million-view trending channels
    er = (filtered["likes"].astype(float) + filtered["comments"].astype(float)) / np.maximum(filtered["views"].astype(float), 1.0)
    conv_rate = np.clip(0.000012 + 0.00060 * er, 0.000012, 0.000085)
    filtered["conversions_attributed"] = np.maximum(1, np.round(filtered["views"].astype(float) * conv_rate)).astype(int)
    aov = filtered["niche"].map(NICHE_AOV_INR).fillna(1800.0)
    filtered["revenue_attributed_inr"] = np.round(filtered["conversions_attributed"].astype(float) * aov, 2)

    # Real niche-level trailing topic momentum index computed strictly over timestamps < current published_at_dt
    filtered = filtered.sort_values(["published_at_dt", "creator_id", "post_id"]).reset_index(drop=True)
    filtered["log_views_tmp"] = np.log1p(filtered["views"].astype(float))
    ts_niche = (
        filtered.groupby(["niche", "published_at_dt"], sort=True)["log_views_tmp"]
        .mean()
        .reset_index()
        .sort_values(["niche", "published_at_dt"])
    )
    shifted_ts_lv = ts_niche.groupby("niche", sort=False)["log_views_tmp"].shift(1)
    niche_4 = shifted_ts_lv.groupby(ts_niche["niche"]).rolling(12, min_periods=1).mean().reset_index(level=0, drop=True)
    niche_12 = shifted_ts_lv.groupby(ts_niche["niche"]).rolling(40, min_periods=1).mean().reset_index(level=0, drop=True)
    ts_niche["topic_trend_index"] = np.exp((niche_4 - niche_12).fillna(0.0)).clip(0.65, 1.55).round(4)
    filtered = filtered.merge(ts_niche[["niche", "published_at_dt", "topic_trend_index"]], on=["niche", "published_at_dt"], how="left")

    # Strip all real channel names, video_ids, titles, descriptions, tags
    keep_cols = [
        "post_id",
        "creator_id",
        "published_at",
        "published_at_dt",
        "niche",
        "tier",
        "platform",
        "followers_at_post",
        "topic_trend_index",
        "post_format",
        "is_sponsored",
        "approval_ratio_proxy",
        "views",
        "likes",
        "comments",
        "conversions_attributed",
        "revenue_attributed_inr",
        "title_length",
        "title_word_count",
        "has_number_in_title",
        "has_caps_hook",
        "tag_count",
        "publish_dow",
        "publish_hour",
    ]
    return filtered[keep_cols].copy(), fee_cards_by_creator
