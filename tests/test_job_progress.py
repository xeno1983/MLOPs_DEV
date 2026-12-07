"""GET /jobs/{id}/progress と AutoE2E train progress 読み取り。"""
from __future__ import annotations

import json
from pathlib import Path

from ugv_mlops.autoe2e import read_train_progress
from ugv_mlops.settings import settings


def test_read_train_progress_from_history(tmp_path, monkeypatch):
    monkeypatch.setattr(settings, "work_dir", str(tmp_path))
    dv = "autoe2e-demo-v1"
    work = Path(tmp_path) / "train" / dv
    (work / "out").mkdir(parents=True)
    (work / "progress.json").write_text(
        json.dumps({"phase": "train", "epochs_target": 3, "started_at": 1_700_000_000.0}),
        encoding="utf-8",
    )
    (work / "out" / "history.json").write_text(
        json.dumps(
            [
                {"epoch": 0, "val": {"ade_6p4s_m": 0.9, "fde_6p4s_m": 2.0}},
                {"epoch": 1, "val": {"ade_6p4s_m": 0.8, "fde_6p4s_m": 1.9}},
                {"epoch": 2, "val": {"ade_6p4s_m": 0.7, "fde_6p4s_m": 1.7}},
            ]
        ),
        encoding="utf-8",
    )
    (work / "train.log").write_text("line1\nline2\nepoch 2 done\n", encoding="utf-8")
    got = read_train_progress(dv)
    assert got is not None
    assert got["epochs_done"] == 2
    assert got["latest_epoch"] == 2
    assert abs(float(got["latest_ade"]) - 0.7) < 1e-9
    assert got["epochs_target"] == 3
    assert got["log_tail"][-1] == "epoch 2 done"


def test_read_train_progress_missing_dir(tmp_path, monkeypatch):
    monkeypatch.setattr(settings, "work_dir", str(tmp_path))
    assert read_train_progress("no-such") is None
