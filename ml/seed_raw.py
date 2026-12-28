"""Deterministic generator for public raw creator post history in data/raw/."""

from __future__ import annotations

import json
import math
from datetime import date, timedelta
from pathlib import Path
from typing import TypedDict

import numpy as np
import pandas as pd


class CreatorProfile(TypedDict):
    raw_handle: str
    niche: str
    tier: str
    platform: str
    base_followers: int
    base_views: float
    base_er: float
    conv_rate: float
    aov_inr: float
    trend_regime: str  # "rising" | "stable" | "fading"
    audit_regime: str  # "verified" | "spike_review" | "brand_fit_review"
    full_package_fee_inr: int
    deliverable_type: str


PROFILES: list[CreatorProfile] = [
    # Tech (4)
    {"raw_handle": "@aarav_techlab", "niche": "Tech", "tier": "Micro", "platform": "YouTube", "base_followers": 95000, "base_views": 54000, "base_er": 0.068, "conv_rate": 0.00085, "aov_inr": 2400, "trend_regime": "rising", "audit_regime": "verified", "full_package_fee_inr": 135000, "deliverable_type": "3x Integrated Videos"},
    {"raw_handle": "@devika_circuits", "niche": "Tech", "tier": "Mid", "platform": "YouTube", "base_followers": 285000, "base_views": 102000, "base_er": 0.056, "conv_rate": 0.00072, "aov_inr": 2600, "trend_regime": "rising", "audit_regime": "spike_review", "full_package_fee_inr": 210000, "deliverable_type": "3x Tech Reviews"},
    {"raw_handle": "@nikhil_gadgets", "niche": "Tech", "tier": "Macro", "platform": "YouTube", "base_followers": 890000, "base_views": 115000, "base_er": 0.024, "conv_rate": 0.00028, "aov_inr": 2300, "trend_regime": "fading", "audit_regime": "verified", "full_package_fee_inr": 390000, "deliverable_type": "3x Dedicated Integrations"},
    {"raw_handle": "@tanya_ai_notes", "niche": "Tech", "tier": "Nano", "platform": "Instagram", "base_followers": 38000, "base_views": 26000, "base_er": 0.082, "conv_rate": 0.00105, "aov_inr": 2100, "trend_regime": "rising", "audit_regime": "verified", "full_package_fee_inr": 66000, "deliverable_type": "3x Reels + Stories"},
    # Beauty (4)
    {"raw_handle": "@meera_glowguide", "niche": "Beauty", "tier": "Micro", "platform": "Instagram", "base_followers": 115000, "base_views": 62000, "base_er": 0.074, "conv_rate": 0.00110, "aov_inr": 1650, "trend_regime": "rising", "audit_regime": "verified", "full_package_fee_inr": 126000, "deliverable_type": "3x Reels + 6x Stories"},
    {"raw_handle": "@ria_skincare_diary", "niche": "Beauty", "tier": "Mid", "platform": "Instagram", "base_followers": 320000, "base_views": 108000, "base_er": 0.061, "conv_rate": 0.00080, "aov_inr": 1700, "trend_regime": "rising", "audit_regime": "spike_review", "full_package_fee_inr": 225000, "deliverable_type": "3x Routine Reels"},
    {"raw_handle": "@simran_luxe_looks", "niche": "Beauty", "tier": "Macro", "platform": "Instagram", "base_followers": 960000, "base_views": 130000, "base_er": 0.022, "conv_rate": 0.00030, "aov_inr": 1800, "trend_regime": "stable", "audit_regime": "verified", "full_package_fee_inr": 405000, "deliverable_type": "3x Hero Reels"},
    {"raw_handle": "@ananya_cleanbeauty", "niche": "Beauty", "tier": "Nano", "platform": "Instagram", "base_followers": 42000, "base_views": 28000, "base_er": 0.088, "conv_rate": 0.00115, "aov_inr": 1550, "trend_regime": "stable", "audit_regime": "verified", "full_package_fee_inr": 72000, "deliverable_type": "3x Tutorial Reels"},
    # Finance (4)
    {"raw_handle": "@kabir_wealthcraft", "niche": "Finance", "tier": "Micro", "platform": "YouTube", "base_followers": 108000, "base_views": 56000, "base_er": 0.064, "conv_rate": 0.00090, "aov_inr": 3100, "trend_regime": "rising", "audit_regime": "verified", "full_package_fee_inr": 150000, "deliverable_type": "3x Explainer Shorts + Video"},
    {"raw_handle": "@pooja_rupeewise", "niche": "Finance", "tier": "Mid", "platform": "Multi", "base_followers": 270000, "base_views": 78000, "base_er": 0.052, "conv_rate": 0.00075, "aov_inr": 2950, "trend_regime": "stable", "audit_regime": "verified", "full_package_fee_inr": 195000, "deliverable_type": "3x Multi-Platform Breakdowns"},
    {"raw_handle": "@rohan_marketpulse", "niche": "Finance", "tier": "Macro", "platform": "YouTube", "base_followers": 780000, "base_views": 98000, "base_er": 0.025, "conv_rate": 0.00034, "aov_inr": 2800, "trend_regime": "fading", "audit_regime": "brand_fit_review", "full_package_fee_inr": 360000, "deliverable_type": "3x Sponsored Segments"},
    {"raw_handle": "@isha_taxsmart", "niche": "Finance", "tier": "Nano", "platform": "Instagram", "base_followers": 34000, "base_views": 22000, "base_er": 0.079, "conv_rate": 0.00100, "aov_inr": 2850, "trend_regime": "rising", "audit_regime": "verified", "full_package_fee_inr": 63000, "deliverable_type": "3x Carousel + Reels"},
    # Lifestyle (4)
    {"raw_handle": "@zoya_citystride", "niche": "Lifestyle", "tier": "Micro", "platform": "Instagram", "base_followers": 128000, "base_views": 60000, "base_er": 0.067, "conv_rate": 0.00082, "aov_inr": 1850, "trend_regime": "stable", "audit_regime": "verified", "full_package_fee_inr": 117000, "deliverable_type": "3x Lifestyle Reels"},
    {"raw_handle": "@vikram_minimal_living", "niche": "Lifestyle", "tier": "Mid", "platform": "Multi", "base_followers": 310000, "base_views": 96000, "base_er": 0.058, "conv_rate": 0.00070, "aov_inr": 1900, "trend_regime": "rising", "audit_regime": "spike_review", "full_package_fee_inr": 204000, "deliverable_type": "3x Reels + 3x Shorts"},
    {"raw_handle": "@natasha_weekend_edit", "niche": "Lifestyle", "tier": "Macro", "platform": "Instagram", "base_followers": 840000, "base_views": 108000, "base_er": 0.021, "conv_rate": 0.00026, "aov_inr": 1950, "trend_regime": "fading", "audit_regime": "verified", "full_package_fee_inr": 345000, "deliverable_type": "3x Campaign Reels"},
    {"raw_handle": "@kiran_campuslife", "niche": "Lifestyle", "tier": "Nano", "platform": "Instagram", "base_followers": 45000, "base_views": 25500, "base_er": 0.081, "conv_rate": 0.00095, "aov_inr": 1600, "trend_regime": "rising", "audit_regime": "verified", "full_package_fee_inr": 69000, "deliverable_type": "3x Campus Reels"},
    # Food (4)
    {"raw_handle": "@sana_spicecraft", "niche": "Food", "tier": "Micro", "platform": "Instagram", "base_followers": 102000, "base_views": 52000, "base_er": 0.073, "conv_rate": 0.00088, "aov_inr": 1450, "trend_regime": "rising", "audit_regime": "verified", "full_package_fee_inr": 105000, "deliverable_type": "3x Recipe Reels"},
    {"raw_handle": "@arjun_streetbites", "niche": "Food", "tier": "Mid", "platform": "Multi", "base_followers": 295000, "base_views": 88000, "base_er": 0.055, "conv_rate": 0.00068, "aov_inr": 1500, "trend_regime": "stable", "audit_regime": "verified", "full_package_fee_inr": 180000, "deliverable_type": "3x Tasting Reels + Shorts"},
    {"raw_handle": "@maya_homekitchen", "niche": "Food", "tier": "Nano", "platform": "Instagram", "base_followers": 39000, "base_views": 23500, "base_er": 0.084, "conv_rate": 0.00100, "aov_inr": 1400, "trend_regime": "stable", "audit_regime": "verified", "full_package_fee_inr": 60000, "deliverable_type": "3x Quick-Cook Reels"},
    {"raw_handle": "@chetan_gourmet_in", "niche": "Food", "tier": "Macro", "platform": "YouTube", "base_followers": 720000, "base_views": 92000, "base_er": 0.023, "conv_rate": 0.00028, "aov_inr": 1650, "trend_regime": "fading", "audit_regime": "brand_fit_review", "full_package_fee_inr": 315000, "deliverable_type": "3x Kitchen Feature Videos"},
    # Gaming (4)
    {"raw_handle": "@rohit_fps_arena", "niche": "Gaming", "tier": "Micro", "platform": "YouTube", "base_followers": 135000, "base_views": 64000, "base_er": 0.069, "conv_rate": 0.00080, "aov_inr": 1950, "trend_regime": "rising", "audit_regime": "verified", "full_package_fee_inr": 129000, "deliverable_type": "3x Stream Integrations + Shorts"},
    {"raw_handle": "@naina_indieplay", "niche": "Gaming", "tier": "Mid", "platform": "YouTube", "base_followers": 260000, "base_views": 81000, "base_er": 0.054, "conv_rate": 0.00068, "aov_inr": 2000, "trend_regime": "stable", "audit_regime": "verified", "full_package_fee_inr": 174000, "deliverable_type": "3x Gameplay Spotlights"},
    {"raw_handle": "@varun_esports_hq", "niche": "Gaming", "tier": "Macro", "platform": "YouTube", "base_followers": 910000, "base_views": 112000, "base_er": 0.020, "conv_rate": 0.00024, "aov_inr": 2050, "trend_regime": "fading", "audit_regime": "verified", "full_package_fee_inr": 375000, "deliverable_type": "3x Tournament Pre-Rolls"},
    {"raw_handle": "@kunal_console_craft", "niche": "Gaming", "tier": "Nano", "platform": "Multi", "base_followers": 44000, "base_views": 24500, "base_er": 0.078, "conv_rate": 0.00095, "aov_inr": 1800, "trend_regime": "rising", "audit_regime": "verified", "full_package_fee_inr": 66000, "deliverable_type": "3x Setup Shorts"},
]

TOPICS_BY_NICHE: dict[str, list[str]] = {
    "Tech": ["ai_workflows", "budget_smartphones", "audio_gear"],
    "Beauty": ["barrier_skincare", "monsoon_makeup", "sunscreen_tests"],
    "Finance": ["sip_compounding", "tax_saving", "upi_credit"],
    "Lifestyle": ["desk_setups", "weekend_escapes", "capsule_wardrobe"],
    "Food": ["high_protein_tiffin", "regional_street_food", "airfryer_hacks"],
    "Gaming": ["mobile_esports", "indie_cozy_games", "budget_peripherals"],
}


def generate_raw_datasets(raw_dir: Path, seed: int = 2027) -> tuple[Path, Path]:
    """Write deterministic public creator post history and simulated fee cards to data/raw/."""
    raw_dir.mkdir(parents=True, exist_ok=True)
    rng = np.random.default_rng(seed)
    start_date = date(2026, 1, 5)
    num_weeks = 32  # 32 weekly posts per creator = 768 rows

    rows: list[dict[str, object]] = []
    fee_cards: list[dict[str, object]] = []

    for profile in PROFILES:
        handle = profile["raw_handle"]
        niche = profile["niche"]
        topics = TOPICS_BY_NICHE[niche]
        followers = float(profile["base_followers"])

        fee_cards.append(
            {
                "raw_handle": handle,
                "deliverable_type": profile["deliverable_type"],
                "baseline_posts": 3,
                "quoted_fee_inr": profile["full_package_fee_inr"],
                "test_post_fee_inr": round(profile["full_package_fee_inr"] / 3.0 / 1000.0) * 1000,
                "fee_band_inr": [
                    round(profile["full_package_fee_inr"] * 0.9 / 1000.0) * 1000,
                    round(profile["full_package_fee_inr"] * 1.12 / 1000.0) * 1000,
                ],
                "is_simulated": True,
                "simulation_source": "synthetic_benchmark_rate_card_v1",
                "fee_disclosure": "Simulated benchmark fee card (not a live creator quote)",
            }
        )

        for w in range(num_weeks):
            post_date = start_date + timedelta(days=7 * w + int(rng.integers(0, 3)))
            progress = w / (num_weeks - 1)

            # Follower evolution strictly before post
            weekly_growth = {"rising": 0.011, "stable": 0.004, "fading": 0.001}[profile["trend_regime"]]
            if w > 0:
                followers *= 1.0 + weekly_growth + float(rng.normal(0.0, 0.002))

            # Pre-post topic momentum index (4w vs 12w macro topic wave)
            if profile["trend_regime"] == "rising":
                trend_mult = 0.92 + 0.42 * (progress ** 1.4)
                topic_trend_index = 1.0 + 0.28 * (progress ** 1.2) + float(rng.normal(0.0, 0.03))
            elif profile["trend_regime"] == "fading":
                trend_mult = 1.14 - 0.34 * (progress ** 1.3)
                topic_trend_index = 1.06 - 0.22 * progress + float(rng.normal(0.0, 0.03))
            else:
                trend_mult = 1.0 + 0.04 * math.sin(w * 0.5)
                topic_trend_index = 1.0 + 0.03 * math.sin(w * 0.4) + float(rng.normal(0.0, 0.025))

            is_sponsored = int(rng.random() < 0.28)
            post_format = (
                "Dedicated Video"
                if profile["platform"] == "YouTube" and w % 2 == 0
                else ("Short" if profile["platform"] == "YouTube" else ("Carousel" if w % 3 == 0 else "Reel"))
            )
            format_mult = {
                "Dedicated Video": 1.18,
                "Reel": 1.14,
                "Short": 0.86,
                "Carousel": 0.82,
            }[post_format]
            sponsor_mult = 0.82 if is_sponsored else 1.07

            # Brand safety score
            if profile["audit_regime"] == "brand_fit_review" and w >= num_weeks - 5:
                brand_safety = float(np.clip(0.54 + rng.normal(0.0, 0.05), 0.35, 0.72))
            else:
                brand_safety = float(np.clip(0.89 + rng.normal(0.0, 0.04), 0.72, 0.99))

            # Expected log views & realistic log-normal dispersion
            noise_sigma = 0.16 if profile["tier"] in ("Nano", "Micro") else 0.15
            mean_views = profile["base_views"] * trend_mult * format_mult * sponsor_mult * (0.9 + 0.12 * topic_trend_index)
            log_views = math.log1p(mean_views) + float(rng.normal(0.0, noise_sigma))

            # Inject deterministic outlier bursts in recent weeks for spike_review creators
            is_spike_post = (
                profile["audit_regime"] == "spike_review" and w in (num_weeks - 3, num_weeks - 1)
            )
            if is_spike_post:
                log_views += 1.45  # ~4.2x view spike

            views = max(500, round(math.expm1(log_views)))

            # Engagement components (authentic vs spike low-comment-depth signature)
            er = max(0.008, profile["base_er"] * (0.95 + 0.1 * topic_trend_index) + float(rng.normal(0.0, 0.004)))
            if is_spike_post:
                likes = round(views * er * 0.72)
                comments = round(views * 0.0005)  # unusually thin comment depth on spike
                shares = round(views * 0.0008)
            else:
                likes = round(views * er * 0.80)
                comments = round(views * er * 0.11)
                shares = round(views * er * 0.09)

            # Attributed conversions & revenue for ₹10,00,000 backtest
            eff_views_for_conv = views * (0.35 if is_spike_post else 1.0)
            expected_conv = eff_views_for_conv * profile["conv_rate"] * (0.85 if profile["audit_regime"] == "brand_fit_review" else 1.0)
            conversions = max(1, rng.poisson(max(1.0, expected_conv)))
            revenue_inr = round(conversions * profile["aov_inr"], 2)

            rows.append(
                {
                    "post_id": f"post_{handle.lstrip('@')}_{w:02d}",
                    "raw_handle": handle,
                    "published_at": post_date.isoformat(),
                    "niche": niche,
                    "tier": profile["tier"],
                    "platform": profile["platform"],
                    "followers_at_post": round(followers),
                    "topic_tag": topics[w % len(topics)],
                    "topic_trend_index": round(topic_trend_index, 4),
                    "post_format": post_format,
                    "is_sponsored": is_sponsored,
                    "caption_brand_safety_score": round(brand_safety, 4),
                    "views": views,
                    "likes": likes,
                    "comments": comments,
                    "shares": shares,
                    "conversions_attributed": conversions,
                    "revenue_attributed_inr": revenue_inr,
                }
            )

    posts_df = pd.DataFrame(rows).sort_values(["published_at", "raw_handle", "post_id"]).reset_index(drop=True)
    posts_path = raw_dir / "public_creator_posts.csv"
    fees_path = raw_dir / "simulated_fee_cards.json"

    posts_df.to_csv(posts_path, index=False)
    fees_path.write_text(json.dumps({"fee_cards": fee_cards}, indent=2), encoding="utf-8")
    return posts_path, fees_path


if __name__ == "__main__":
    p_path, f_path = generate_raw_datasets(Path(__file__).resolve().parent.parent / "data" / "raw")
    print(f"Generated {p_path} and {f_path}")
