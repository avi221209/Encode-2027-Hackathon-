"""LightGBM Quantile Regression (alpha = 0.1, 0.5, 0.9) for Influencer Intel."""

from __future__ import annotations

from dataclasses import dataclass
from typing import Final

import lightgbm as lgb
import numpy as np
import pandas as pd

from data_loader import FEATURE_COLUMNS

QUANTILES: Final[tuple[float, float, float]] = (0.1, 0.5, 0.9)


@dataclass(frozen=True)
class QuantileIntelBundle:
    models: dict[float, lgb.Booster]
    cqr_margin: float
    feature_columns: list[str]


def _train_quantile_booster(
    x_train: pd.DataFrame,
    y_train: np.ndarray,
    alpha: float,
    random_state: int = 2027,
) -> lgb.Booster:
    params: dict[str, object] = {
        "objective": "quantile",
        "alpha": alpha,
        "learning_rate": 0.04,
        "num_leaves": 7,
        "max_depth": 3,
        "min_data_in_leaf": 24,
        "lambda_l2": 2.0,
        "bagging_fraction": 0.85,
        "bagging_freq": 1,
        "feature_fraction": 0.85,
        "seed": random_state,
        "deterministic": True,
        "force_row_wise": True,
        "num_threads": 1,
        "verbose": -1,
    }
    dataset = lgb.Dataset(x_train, label=y_train, free_raw_data=True)
    return lgb.train(params=params, train_set=dataset, num_boost_round=95)


def train_quantile_intel(
    train_df: pd.DataFrame,
    feature_columns: list[str] | None = None,
    target_col: str = "target_log_view_lift",
    random_state: int = 2027,
) -> QuantileIntelBundle:
    """Train LightGBM quantile boosters (0.1, 0.5, 0.9) with chronological CQR calibration on train_df only."""
    cols = feature_columns if feature_columns is not None else list(FEATURE_COLUMNS)
    ordered_train = train_df.sort_values(["published_at_dt", "creator_id", "post_id"]).reset_index(drop=True)

    # Split train_df chronologically (80% proper train, 20% internal calibration) to calibrate 80% interval
    cal_split = max(20, int(len(ordered_train) * 0.80))
    proper_train = ordered_train.iloc[:cal_split]
    cal_slice = ordered_train.iloc[cal_split:]

    x_proper = proper_train[cols]
    y_proper = proper_train[target_col].to_numpy(dtype=float)

    cqr_margin = 0.0
    if len(cal_slice) >= 24:
        cal_models: dict[float, lgb.Booster] = {}
        for alpha in QUANTILES:
            cal_models[alpha] = _train_quantile_booster(x_proper, y_proper, alpha=alpha, random_state=random_state)

        x_cal = cal_slice[cols]
        y_cal = cal_slice[target_col].to_numpy(dtype=float)
        q10_cal = np.asarray(cal_models[0.1].predict(x_cal), dtype=float)
        q90_cal = np.asarray(cal_models[0.9].predict(x_cal), dtype=float)
        # Conformalized Quantile Regression nonconformity score for 80% nominal coverage (alpha=0.20)
        scores = np.maximum(q10_cal - y_cal, y_cal - q90_cal)
        n_cal = len(scores)
        q_level = min(1.0, (1.0 - 0.20) * (1.0 + 1.0 / n_cal))
        cqr_margin = float(max(0.0, np.quantile(scores, q_level)))

    # Refit final quantile models on full train_df
    x_full = ordered_train[cols]
    y_full = ordered_train[target_col].to_numpy(dtype=float)
    final_models: dict[float, lgb.Booster] = {}
    for alpha in QUANTILES:
        final_models[alpha] = _train_quantile_booster(x_full, y_full, alpha=alpha, random_state=random_state)

    return QuantileIntelBundle(models=final_models, cqr_margin=cqr_margin, feature_columns=cols)


def predict_quantile_intel(bundle: QuantileIntelBundle, df: pd.DataFrame) -> pd.DataFrame:
    """Predict P10/P50/P90 log_views, views, and engagement lift vs. each creator's rolling baseline."""
    x = df[bundle.feature_columns]
    raw_q10 = np.asarray(bundle.models[0.1].predict(x), dtype=float) - bundle.cqr_margin
    raw_q50 = np.asarray(bundle.models[0.5].predict(x), dtype=float)
    raw_q90 = np.asarray(bundle.models[0.9].predict(x), dtype=float) + bundle.cqr_margin

    # Enforce strict quantile monotonicity P10 <= P50 <= P90
    sorted_q = np.sort(np.vstack([raw_q10, raw_q50, raw_q90]), axis=0)
    lift_q10 = sorted_q[0]
    lift_q50 = sorted_q[1]
    lift_q90 = sorted_q[2]

    baseline_log = df["rolling_baseline_log_views_12"].to_numpy(dtype=float)
    log_q10 = baseline_log + lift_q10
    log_q50 = baseline_log + lift_q50
    log_q90 = baseline_log + lift_q90

    out = pd.DataFrame(
        {
            "pred_lift_p10": lift_q10,
            "pred_lift_p50": lift_q50,
            "pred_lift_p90": lift_q90,
            "pred_log_views_p10": log_q10,
            "pred_log_views_p50": log_q50,
            "pred_log_views_p90": log_q90,
            "pred_views_p10": np.maximum(1.0, np.expm1(log_q10)),
            "pred_views_p50": np.maximum(1.0, np.expm1(log_q50)),
            "pred_views_p90": np.maximum(1.0, np.expm1(log_q90)),
            "engagement_lift_p10": np.exp(lift_q10),
            "engagement_lift_p50": np.exp(lift_q50),
            "engagement_lift_p90": np.exp(lift_q90),
        },
        index=df.index,
    )
    return out


def build_creator_intel_summary(
    bundle: QuantileIntelBundle,
    creator_history_df: pd.DataFrame,
    fee_card: dict[str, object],
) -> dict[str, object]:
    """Produce forward campaign-level [P10, P50, P90] Influencer Intel summary for one creator."""
    if creator_history_df.empty:
        raise ValueError("creator_history_df must not be empty")
    ordered = creator_history_df.sort_values(["published_at_dt", "post_id"])
    latest = ordered.iloc[[-1]].copy()
    preds = predict_quantile_intel(bundle, latest).iloc[0]

    baseline_posts = int(fee_card["baseline_posts"])  # type: ignore[arg-type]
    quoted_fee_inr = int(fee_card["quoted_fee_inr"])  # type: ignore[arg-type]

    # Estimate conversion rate & AOV strictly from historical creator posts
    total_views = max(float(ordered["views"].sum()), 1.0)
    hist_conv_rate = float(ordered["conversions_attributed"].sum()) / total_views
    total_conv = max(float(ordered["conversions_attributed"].sum()), 1.0)
    hist_aov = float(ordered["revenue_attributed_inr"].sum()) / total_conv

    v10 = float(preds["pred_views_p10"])
    v50 = float(preds["pred_views_p50"])
    v90 = float(preds["pred_views_p90"])

    conv10 = max(1, round(v10 * baseline_posts * hist_conv_rate))
    conv50 = max(conv10, round(v50 * baseline_posts * hist_conv_rate))
    conv90 = max(conv50, round(v90 * baseline_posts * hist_conv_rate))

    rev10 = round(conv10 * hist_aov, 2)
    rev50 = round(conv50 * hist_aov, 2)
    rev90 = round(conv90 * hist_aov, 2)

    roi10 = round(rev10 / max(quoted_fee_inr, 1), 2)
    roi50 = round(rev50 / max(quoted_fee_inr, 1), 2)
    roi90 = round(rev90 / max(quoted_fee_inr, 1), 2)

    post_count = len(ordered)
    rel_spread = (v90 - v10) / max(v50, 1.0)
    confidence_tier = "High" if (post_count >= 16 and rel_spread < 0.95) else ("Medium" if post_count >= 10 else "Low")

    return {
        "predicted_log_views": {
            "p10": round(float(preds["pred_log_views_p10"]), 4),
            "p50": round(float(preds["pred_log_views_p50"]), 4),
            "p90": round(float(preds["pred_log_views_p90"]), 4),
        },
        "expected_views": {
            "p10": round(v10),
            "p50": round(v50),
            "p90": round(v90),
        },
        "engagement_lift": {
            "p10": round(float(preds["engagement_lift_p10"]), 3),
            "p50": round(float(preds["engagement_lift_p50"]), 3),
            "p90": round(float(preds["engagement_lift_p90"]), 3),
        },
        "expected_conversions": {
            "p10": conv10,
            "p50": conv50,
            "p90": conv90,
        },
        "expected_revenue_inr": {
            "p10": rev10,
            "p50": rev50,
            "p90": rev90,
        },
        "expected_roi_multiple": {
            "p10": roi10,
            "p50": roi50,
            "p90": roi90,
        },
        "rolling_baseline_views": round(float(np.expm1(latest["rolling_baseline_log_views_12"].iloc[0]))),
        "historical_campaigns_count": post_count,
        "confidence_tier": confidence_tier,
    }
