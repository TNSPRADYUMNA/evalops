"""Real wine data with duplicate-aware, deterministic holdout preparation."""
import hashlib
import json
from pathlib import Path

import numpy as np
import pandas as pd
from sklearn.model_selection import train_test_split

from .store import ROOT, canonical


def fingerprint(value):
    return hashlib.sha256(canonical(value).encode()).hexdigest()


def file_sha(path):
    return hashlib.sha256(Path(path).read_bytes()).hexdigest()


def dataset():
    path = ROOT / "data/winequality-red.csv"
    expected = json.loads((ROOT / "data/source.json").read_text(encoding="utf-8"))["csv_sha256"]
    if file_sha(path) != expected:
        raise ValueError("Bundled Kaggle CSV fingerprint changed")
    raw = pd.read_csv(path)
    features = [c for c in raw if c != "quality"]
    if len(features) != 11 or not np.isfinite(raw.to_numpy()).all():
        raise ValueError("Dataset schema or numeric values changed")
    table = raw.copy()
    table["label"] = (table.quality >= 6).astype(int)
    table["row_id"] = np.arange(len(table))
    # Remove feature groups with contradictory binary labels; never split duplicates across partitions.
    conflicts = table.groupby(features, dropna=False).label.transform("nunique") > 1
    table = table.loc[~conflicts].drop_duplicates(subset=features).reset_index(drop=True)
    train, test = train_test_split(np.arange(len(table)), test_size=.3, random_state=23, stratify=table.label)
    manifest = {"train_rows": table.iloc[train].row_id.astype(int).tolist(), "test_rows": table.iloc[test].row_id.astype(int).tolist(),
                "seed": 23, "target": "quality >= 6", "raw_rows": len(raw), "unique_rows": len(table),
                "conflicting_rows_removed": int(conflicts.sum()), "features": features}
    return {"x_train": table.iloc[train][features].to_numpy(dtype=np.float64), "y_train": table.iloc[train].label.to_numpy(),
            "x_test": table.iloc[test][features].to_numpy(dtype=np.float64), "y_test": table.iloc[test].label.to_numpy(),
            "row_ids": table.iloc[test].row_id.astype(int).to_numpy(), "scale": table.iloc[train][features].std().to_numpy(),
            "manifest": manifest, "dataset_sha256": file_sha(path), "split_sha256": fingerprint(manifest)}
