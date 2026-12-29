"""Unit tests for ml/data_loader.py: anonymization, simulated fee flags, and chronological split."""

from __future__ import annotations

import re
from pathlib import Path

from data_loader import FEATURE_COLUMNS, load_and_prepare_data

ROOT = Path(__file__).resolve().parents[2]
RAW_DIR = ROOT / "data" / "raw"


def test_anonymization_and_no_pii(tmp_path: Path) -> None:
    ds = load_and_prepare_data(RAW_DIR, processed_dir=tmp_path)
    creator_ids = sorted(ds.full_df["creator_id"].unique().tolist())
    assert 24 <= len(creator_ids) <= 40
    assert all(re.match(r"^Creator_\d{2,}$", cid) for cid in creator_ids)

    # Ensure no raw handle '@' or real channel name leaks anywhere in anonymized dataframes or processed outputs
    assert not ds.full_df["post_id"].astype(str).str.contains("@").any()
    processed_text = "\n".join(p.read_text(encoding="utf-8") for p in tmp_path.glob("*") if p.is_file())
    assert "@" not in processed_text
    for leaked_name in ("Linus Tech Tips", "Marques Brownlee", "MrBeast", "ESPN", "Tati", "Bon Appétit"):
        assert leaked_name not in processed_text
    for cid, card in ds.fee_cards_by_creator.items():
        assert re.match(r"^Creator_\d{2,}$", cid)
        assert card["is_simulated"] is True
        assert isinstance(card["fee_disclosure"], str) and len(card["fee_disclosure"]) >= 10


def test_strict_chronological_split_and_features() -> None:
    ds = load_and_prepare_data(RAW_DIR, processed_dir=None, test_fraction=0.25)
    assert len(ds.train_df) > 0
    assert len(ds.test_df) > 0
    assert ds.train_df["published_at_dt"].max() < ds.test_df["published_at_dt"].min()

    # All required pre-post features must exist cleanly, excluding removed synthetic/constant columns
    assert "shares" not in ds.full_df.columns
    for removed_col in ("is_sponsored", "format_code", "platform_code", "log_followers_at_post", "tier_code", "prior_brand_safety_mean_4"):
        assert removed_col not in FEATURE_COLUMNS
    assert "prior_approval_proxy_mean_4" in FEATURE_COLUMNS
    for col in FEATURE_COLUMNS:
        assert "share" not in col
        assert col in ds.train_df.columns
        assert not ds.train_df[col].isna().any()
        assert not ds.test_df[col].isna().any()

    # Spot-check strict strictly-prior history (no current-row or future leakage) on first 3 creators
    for cid in sorted(ds.full_df["creator_id"].unique())[:3]:
        cdf = ds.full_df[ds.full_df["creator_id"] == cid].sort_values("published_at_dt")
        if len(cdf) >= 2:
            assert (cdf["days_since_last_post"].iloc[1:] > 0).all()
            assert (cdf["prior_post_count"].diff().dropna() == 1).all()
