"""LightGBM Quantile Regression (alpha = 0.1, 0.5, 0.9) with train-only TimeSeriesSplit CV & CQR."""

from __future__ import annotations

from dataclasses import dataclass, field
from typing import Final

import lightgbm as lgb
import numpy as np
import pandas as pd
from sklearn.model_selection import TimeSeriesSplit

from data_loader import FEATURE_COLUMNS

QUANTILES: Final[tuple[float, float, float]] = (0.1, 0.5, 0.9)

# Compact candidate hyperparameter grid tuned strictly inside train_df via TimeSeriesSplit
PARAM_GRID: Final[list[dict[str, float | int]]] = [
    {"num_leaves": 7, "learning_rate": 0.04, "min_data_in_leaf": 24, "num_boost_round": 90},
    {"num_leaves": 12, "learning_rate": 0.04, "min_data_in_leaf": 20, "num_boost_round": 110},
    {"num_leaves": 15, "learning_rate": 0.03, "min_data_in_leaf": 18, "num_boost_round": 130},
    {"num_leaves": 7, "learning_rate": 0.05, "min_data_in_leaf": 30, "num_boost_round": 80},
]


@dataclass(frozen=True)
class QuantileIntelBundle:
    models: dict[float, lgb.Booster]
    cqr_low_offset: float
    cqr_high_offset: float
    feature_columns: list[str]
    best_params: dict[str, float | int]
    calibration_diagnostics: dict[str, float | int | str] = field(default_factory=dict)


def _train_quantile_booster(
    x_train: pd.DataFrame,
    y_train: np.ndarray,
    alpha: float,
    hp: dict[str, float | int],
    random_state: int = 2027,
) -> lgb.Booster:
    params: dict[str, object] = {
        "objective": "quantile",
        "alpha": alpha,
        "learning_rate": float(hp["learning_rate"]),
        "num_leaves": int(hp["num_leaves"]),
        "max_depth": 4,
        "min_data_in_leaf": int(hp["min_data_in_leaf"]),
        "lambda_l2": 2.5,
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
    return lgb.train(params=params, train_set=dataset, num_boost_round=int(hp["num_boost_round"]))


def _select_hyperparameters_ts_cv(
    x_train: pd.DataFrame,
    y_train: np.ndarray,
    random_state: int,
) -> dict[str, float | int]:
    """Tune hyperparameters strictly on chronological folds inside train_df."""
    if len(x_train) < 120:
        return dict(PARAM_GRID[0])

    tscv = TimeSeriesSplit(n_splits=3)
    best_hp = dict(PARAM_GRID[0])
    best_mae = float("inf")

    for hp in PARAM_GRID:
        fold_maes: list[float] = []
        for tr_idx, val_idx in tscv.split(x_train):
            model = _train_quantile_booster(
                x_train.iloc[tr_idx], y_train[tr_idx], alpha=0.5, hp=hp, random_state=random_state
            )
            preds = np.asarray(model.predict(x_train.iloc[val_idx]), dtype=float)
            fold_maes.append(float(np.mean(np.abs(y_train[val_idx] - preds))))
        mean_mae = float(np.mean(fold_maes))
        if mean_mae < best_mae:
            best_mae = mean_mae
            best_hp = dict(hp)
    return best_hp


def _split_chronological_calibration_slice(ordered_train: pd.DataFrame) -> tuple[pd.DataFrame, pd.DataFrame]:
    """Carve out a strict chronological calibration slice from the tail of train_df."""
    cal_split = max(20, int(len(ordered_train) * 0.80))
    if "published_at_dt" in ordered_train.columns:
        pub_days = pd.to_datetime(ordered_train["published_at_dt"], utc=True).dt.normalize()
        cutoff_day = pub_days.iloc[cal_split]
        proper = ordered_train[pub_days < cutoff_day]
        cal = ordered_train[pub_days >= cutoff_day]
        if len(proper) >= 40 and len(cal) >= 24:
            return proper, cal
    return ordered_train.iloc[:cal_split], ordered_train.iloc[cal_split:]


def train_quantile_intel(
    train_df: pd.DataFrame,
    feature_columns: list[str] | None = None,
    target_col: str = "log_views",
    random_state: int = 2027,
) -> QuantileIntelBundle:
    """Train LightGBM quantile boosters (0.1, 0.5, 0.9) predicting log(views) with train-only CV & Split CQR."""
    cols = feature_columns if feature_columns is not None else list(FEATURE_COLUMNS)
    ordered_train = train_df.sort_values(["published_at_dt", "creator_id", "post_id"]).reset_index(drop=True)

    x_full = ordered_train[cols]
    y_full = ordered_train[target_col].to_numpy(dtype=float)
    best_hp = _select_hyperparameters_ts_cv(x_full, y_full, random_state=random_state)

    proper_train, cal_slice = _split_chronological_calibration_slice(ordered_train)
    cqr_low_offset = 0.0
    cqr_high_offset = 0.0
    cal_diag: dict[str, float | int | str] = {
        "cal_slice_rows": len(cal_slice),
        "proper_train_rows": len(proper_train),
        "cal_slice_start": pd.Timestamp(cal_slice["published_at_dt"].min()).strftime("%Y-%m-%d") if len(cal_slice) else "",
        "cal_slice_end": pd.Timestamp(cal_slice["published_at_dt"].max()).strftime("%Y-%m-%d") if len(cal_slice) else "",
        "raw_cal_coverage_pct": 0.0,
        "calibrated_cal_coverage_pct": 0.0,
    }

    if len(cal_slice) >= 24 and len(proper_train) >= 40:
        x_proper = proper_train[cols]
        y_proper = proper_train[target_col].to_numpy(dtype=float)
        cal_models = {
            alpha: _train_quantile_booster(x_proper, y_proper, alpha=alpha, hp=best_hp, random_state=random_state)
            for alpha in QUANTILES
        }

        x_cal = cal_slice[cols]
        y_cal = cal_slice[target_col].to_numpy(dtype=float)
        q10_cal = np.asarray(cal_models[0.1].predict(x_cal), dtype=float)
        q90_cal = np.asarray(cal_models[0.9].predict(x_cal), dtype=float)
        raw_cov = float(np.mean((y_cal >= q10_cal) & (y_cal <= q90_cal)))

        # Asymmetric Split CQR on log(views) residuals for lower (alpha=0.10) & upper viral tail (alpha=0.90)
        n_cal = len(y_cal)
        tail_level = min(1.0, 0.90 * (1.0 + 1.0 / n_cal))
        s_low = q10_cal - y_cal
        s_high = y_cal - q90_cal
        cqr_low_offset = float(np.clip(np.quantile(s_low, tail_level), -0.35, 0.60))
        cqr_high_offset = float(np.clip(np.quantile(s_high, tail_level), -0.35, 0.60))
        cal_cov = float(np.mean((y_cal >= (q10_cal - cqr_low_offset)) & (y_cal <= (q90_cal + cqr_high_offset))))
        cal_diag["raw_cal_coverage_pct"] = round(raw_cov * 100.0, 2)
        cal_diag["calibrated_cal_coverage_pct"] = round(cal_cov * 100.0, 2)

    final_models = {
        alpha: _train_quantile_booster(x_full, y_full, alpha=alpha, hp=best_hp, random_state=random_state)
        for alpha in QUANTILES
    }
    return QuantileIntelBundle(
        models=final_models,
        cqr_low_offset=round(cqr_low_offset, 4),
        cqr_high_offset=round(cqr_high_offset, 4),
        feature_columns=cols,
        best_params=best_hp,
        calibration_diagnostics=cal_diag,
    )


def predict_quantile_intel(bundle: QuantileIntelBundle, df: pd.DataFrame, apply_cqr: bool = True) -> pd.DataFrame:
    """Predict P10/P50/P90 log_views, views, and engagement lift vs. each creator's rolling baseline."""
    x = df[bundle.feature_columns]
    low_adj = bundle.cqr_low_offset if apply_cqr else 0.0
    high_adj = bundle.cqr_high_offset if apply_cqr else 0.0
    raw_q10 = np.asarray(bundle.models[0.1].predict(x), dtype=float) - low_adj
    raw_q50 = np.asarray(bundle.models[0.5].predict(x), dtype=float)
    raw_q90 = np.asarray(bundle.models[0.9].predict(x), dtype=float) + high_adj

    # Enforce strict quantile monotonicity P10 <= P50 <= P90
    sorted_q = np.sort(np.vstack([raw_q10, raw_q50, raw_q90]), axis=0)
    log_q10, log_q50, log_q90 = sorted_q[0], sorted_q[1], sorted_q[2]

    baseline_log = df["rolling_baseline_log_views_12"].to_numpy(dtype=float)
    lift_q10 = log_q10 - baseline_log
    lift_q50 = log_q50 - baseline_log
    lift_q90 = log_q90 - baseline_log

    return pd.DataFrame(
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
            "engagement_lift_p10": np.exp(np.clip(lift_q10, -4.0, 4.0)),
            "engagement_lift_p50": np.exp(np.clip(lift_q50, -4.0, 4.0)),
            "engagement_lift_p90": np.exp(np.clip(lift_q90, -4.0, 4.0)),
        },
        index=df.index,
    )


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
    confidence_tier = "High" if (post_count >= 16 and rel_spread < 1.35) else ("Medium" if post_count >= 10 else "Low")

    return {
        "predicted_log_views": {
            "p10": round(float(preds["pred_log_views_p10"]), 4),
            "p50": round(float(preds["pred_log_views_p50"]), 4),
            "p90": round(float(preds["pred_log_views_p90"]), 4),
        },
        "expected_views": {"p10": round(v10), "p50": round(v50), "p90": round(v90)},
        "engagement_lift": {
            "p10": round(float(preds["engagement_lift_p10"]), 3),
            "p50": round(float(preds["engagement_lift_p50"]), 3),
            "p90": round(float(preds["engagement_lift_p90"]), 3),
        },
        "expected_conversions": {"p10": conv10, "p50": conv50, "p90": conv90, "is_simulated": True},
        "expected_revenue_inr": {"p10": rev10, "p50": rev50, "p90": rev90, "is_simulated": True},
        "expected_roi_multiple": {"p10": roi10, "p50": roi50, "p90": roi90, "is_simulated": True},
        "rolling_baseline_views": round(float(np.expm1(latest["rolling_baseline_log_views_12"].iloc[0]))),
        "historical_campaigns_count": post_count,
        "confidence_tier": confidence_tier,
    }
