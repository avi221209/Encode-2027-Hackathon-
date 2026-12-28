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
    assert len(creator_ids) == 24
    assert all(re.match(r"^Creator_\d{2,}$", cid) for cid in creator_ids)

    # Ensure no raw handle '@' appears anywhere in anonymized dataframes or fee cards
    assert not ds.full_df["post_id"].astype(str).str.contains("@").any()
    for cid, card in ds.fee_cards_by_creator.items():
        assert re.match(r"^Creator_\d{2,}$", cid)
        assert card["is_simulated"] is True
        assert isinstance(card["fee_disclosure"], str) and len(card["fee_disclosure"]) >= 10


def test_strict_chronological_split_and_features() -> None:
    ds = load_and_prepare_data(RAW_DIR, processed_dir=None, test_fraction=0.25)
    assert len(ds.train_df) > 0
    assert len(ds.test_df) > 0
    assert ds.train_df["published_at_dt"].max() < ds.test_df["published_at_dt"].min()

    # All required pre-post features must exist with zero NaNs
    for col in FEATURE_COLUMNS:
        assert col in ds.train_df.columns
        assert not ds.train_df[col].isna().any()
        assert not ds.test_df[col].isna().any()
