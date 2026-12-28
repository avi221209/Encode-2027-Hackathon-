"""Trend Scout (4w vs 12w momentum) and Campaign Auditor (z-score/IQR + brand-fit)."""

from __future__ import annotations

import numpy as np
import pandas as pd


def run_trend_scout(creator_history_df: pd.DataFrame) -> dict[str, object]:
    """Compare 4-week vs. 12-week rolling view & topic momentum -> Rising / Stable / Fading."""
    if creator_history_df.empty:
        raise ValueError("creator_history_df must not be empty")
    ordered = creator_history_df.sort_values(["published_at_dt", "post_id"])
    recent_4 = ordered.tail(4)
    recent_12 = ordered.tail(12)

    avg_views_4w = float(recent_4["views"].mean())
    avg_views_12w = max(float(recent_12["views"].mean()), 1.0)
    view_velocity_pct = ((avg_views_4w - avg_views_12w) / avg_views_12w) * 100.0

    topic_4w = float(recent_4["topic_trend_index"].mean())
    topic_12w = max(float(recent_12["topic_trend_index"].mean()), 1e-6)
    topic_velocity_pct = ((topic_4w - topic_12w) / topic_12w) * 100.0

    # Combined momentum weighted toward observed 4w vs 12w topic & view dynamics
    combined_velocity_pct = 0.70 * view_velocity_pct + 0.30 * topic_velocity_pct
    momentum_score = float(np.clip(50.0 + combined_velocity_pct * 1.4, 5.0, 98.0))

    if combined_velocity_pct >= 9.0:
        momentum_label = "Rising"
    elif combined_velocity_pct <= -7.0:
        momentum_label = "Fading"
    else:
        momentum_label = "Stable"

    signals = [
        f"4-week avg views {view_velocity_pct:+.1f}% vs. 12-week rolling baseline",
        f"Topic momentum index {topic_4w:.2f} ({topic_velocity_pct:+.1f}% 4w vs. 12w)",
    ]

    return {
        "momentum_score": round(momentum_score, 1),
        "momentum_label": momentum_label,
        "velocity_pct": round(combined_velocity_pct, 1),
        "rolling_4w_avg_views": round(avg_views_4w),
        "rolling_12w_avg_views": round(avg_views_12w),
        "signals": signals,
    }


def run_campaign_auditor(creator_history_df: pd.DataFrame) -> dict[str, object]:
    """Detect z-score/IQR engagement spikes and score brand fit using neutral, non-accusatory framing."""
    if creator_history_df.empty:
        raise ValueError("creator_history_df must not be empty")
    ordered = creator_history_df.sort_values(["published_at_dt", "post_id"])
    views = ordered["views"].to_numpy(dtype=float)
    log_views = np.log1p(views)

    # Positive-tail z-score check across creator's log-view distribution (view spikes only)
    mean_lv = float(np.mean(log_views))
    std_lv = max(float(np.std(log_views, ddof=1)) if len(log_views) > 1 else 0.1, 0.08)
    z_scores = (log_views - mean_lv) / std_lv
    z_score_max = float(np.max(z_scores))

    # IQR spike check on raw views
    q1 = float(np.quantile(views, 0.25))
    q3 = float(np.quantile(views, 0.75))
    iqr = max(q3 - q1, 1.0)
    upper_fence = q3 + 1.5 * iqr
    iqr_spike_mask = views > upper_fence
    iqr_outlier_count = int(np.sum(iqr_spike_mask))

    # Check comment+share depth directly on the IQR spike posts vs baseline
    comment_share_rate = (
        ordered["comments"].to_numpy(dtype=float) + ordered["shares"].to_numpy(dtype=float)
    ) / np.maximum(views, 1.0)
    baseline_csr = float(np.median(comment_share_rate[:-4])) if len(comment_share_rate) > 4 else float(np.median(comment_share_rate))
    if iqr_outlier_count > 0:
        spike_min_csr = float(np.min(comment_share_rate[iqr_spike_mask]))
        thin_discussion_on_spike = spike_min_csr < 0.45 * max(baseline_csr, 1e-6)
    else:
        thin_discussion_on_spike = False

    # Brand-fit tagger
    recent_safety = float(ordered["caption_brand_safety_score"].tail(5).mean())
    min_recent_safety = float(ordered["caption_brand_safety_score"].tail(5).min())
    if recent_safety >= 0.82 and min_recent_safety >= 0.72:
        brand_fit_tag = "Strong Brand Fit"
    elif recent_safety >= 0.68:
        brand_fit_tag = "Moderate Brand Fit"
    else:
        brand_fit_tag = "Brand-Fit Check"

    anomaly_flags: list[str] = []
    if z_score_max >= 2.5 and (iqr_outlier_count >= 1 or thin_discussion_on_spike):
        anomaly_flags.append(f"view_spike_z_{z_score_max:.1f}_above_iqr_fence")
    if thin_discussion_on_spike:
        anomaly_flags.append("lower_comment_share_depth_during_spike")
    if brand_fit_tag == "Brand-Fit Check":
        anomaly_flags.append("recent_caption_brand_fit_below_0.68")

    needs_review = len(anomaly_flags) > 0
    if needs_review:
        trust_status = "Needs Review"
        trust_score = round(float(np.clip(72.0 - 9.5 * len(anomaly_flags) - max(0.0, z_score_max - 2.5) * 4.0, 35.0, 74.0)), 1)
        reason_bits = []
        if iqr_outlier_count >= 1 and z_score_max >= 2.5:
            reason_bits.append(f"{iqr_outlier_count} post(s) exceeded the IQR band (max z={z_score_max:.1f})")
        if thin_discussion_on_spike:
            reason_bits.append("comment/share depth was thinner than this creator's usual baseline")
        if brand_fit_tag == "Brand-Fit Check":
            reason_bits.append(f"recent caption brand-fit score averaged {recent_safety:.2f}")
        detail = "; ".join(reason_bits)
        auditor_summary = f"Needs Review — something to check, not an accusation: {detail}."
    else:
        trust_status = "Verified"
        trust_score = round(float(np.clip(84.0 + (recent_safety - 0.80) * 60.0 - max(0.0, z_score_max - 1.5) * 3.0, 78.0, 97.0)), 1)
        auditor_summary = (
            f"Verified — consistent engagement cadence (max z={z_score_max:.1f}, "
            f"IQR spikes={iqr_outlier_count}) and {brand_fit_tag.lower()}."
        )

    return {
        "trust_status": trust_status,
        "trust_score": trust_score,
        "z_score_max": round(z_score_max, 2),
        "iqr_outlier_count": iqr_outlier_count,
        "brand_fit_tag": brand_fit_tag,
        "brand_safety_score": round(recent_safety, 3),
        "anomaly_flags": anomaly_flags,
        "eligible_for_auto_allocation": True,
        "auditor_summary": auditor_summary,
    }
