"""val/test が空のデータセットで学習しても、n_val / n_test を水増ししないことの検査。

学習は train で代用評価して続行するが、件数は実数（0）のまま記録する。
ゲートの require_holdout はこの n_test を見るので、水増しすると holdout 無しのモデルが通る。
S3 / Postgres / MLflow サーバは使わない（差し替え）。sklearn・mlflow が無い環境では skip。
"""
from __future__ import annotations

import shutil
from contextlib import contextmanager
from pathlib import Path

import pytest
from PIL import Image

try:
    from ugv_mlops import train
except ImportError as exc:  # ホスト python に sklearn / mlflow / minio が無い場合
    pytest.skip(f"ugv_mlops.train を import できません: {exc}", allow_module_level=True)


class _Conn:
    def execute(self, *args, **kwargs):
        return self

    def mappings(self):
        return self

    def one(self):
        return {"object_uri": "s3://datasets/ds/ds-v1.zip", "dataset_id": "ds"}


@contextmanager
def _fake_connect():
    yield _Conn()


def _dataset_zip(tmp_path: Path, layout: dict[str, dict[str, int]]) -> Path:
    root = tmp_path / "src"
    shade = 0
    for split, classes in layout.items():
        for name, count in classes.items():
            folder = root / split / name
            folder.mkdir(parents=True)
            for i in range(count):
                shade += 23
                color = (shade % 255, 40, 40) if name == "clear" else (40, shade % 255, 200)
                Image.new("RGB", (32, 24), color).save(folder / f"{i}.jpg")
    return Path(shutil.make_archive(str(tmp_path / "ds"), "zip", root_dir=root))


def _train(tmp_path: Path, monkeypatch: pytest.MonkeyPatch, layout: dict[str, dict[str, int]]) -> dict:
    archive = _dataset_zip(tmp_path, layout)
    monkeypatch.setattr(train.settings, "work_dir", str(tmp_path / "work"))
    # MLflow はテスト用の sqlite に向ける。成果物の既定置き場は cwd 配下なので cwd も tmp に移す。
    monkeypatch.chdir(tmp_path)
    monkeypatch.setattr(train.settings, "mlflow_tracking_uri", "sqlite:///" + (tmp_path / "mlflow.db").as_posix())
    monkeypatch.setattr(train, "connect", _fake_connect)
    monkeypatch.setattr(train, "audit", lambda *a, **k: None)
    monkeypatch.setattr(train, "parse_s3_uri", lambda uri: ("datasets", "ds/ds-v1.zip"))
    monkeypatch.setattr(train.storage, "get_file", lambda bucket, key, dest: shutil.copy(archive, dest))
    monkeypatch.setattr(train.storage, "put_file", lambda *a, **k: "s3://models/x/model.joblib")
    return train.train_obstacle_classifier("ds-v1", "S3")["metrics"]


def test_train_only_dataset_reports_zero_holdout(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    metrics = _train(tmp_path, monkeypatch, {"train": {"clear": 2, "obstacle": 2}})
    assert metrics["n_train"] == 4
    assert metrics["n_val"] == 0 and metrics["n_test"] == 0  # 以前は 4 / 4 と記録されていた
    assert metrics["eval_split"] == "train"
    assert "accuracy" in metrics  # 代用評価そのものは続ける


def test_val_only_dataset_reports_zero_test(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    metrics = _train(
        tmp_path, monkeypatch, {"train": {"clear": 2, "obstacle": 2}, "val": {"clear": 1, "obstacle": 1}}
    )
    assert metrics["n_val"] == 2 and metrics["n_test"] == 0
    assert metrics["eval_split"] == "val"


def test_full_split_dataset_is_unchanged(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    layout = {
        "train": {"clear": 3, "obstacle": 3},
        "val": {"clear": 1, "obstacle": 1},
        "test": {"clear": 2, "obstacle": 1},
    }
    metrics = _train(tmp_path, monkeypatch, layout)
    assert (metrics["n_train"], metrics["n_val"], metrics["n_test"]) == (6, 2, 3)
    assert metrics["eval_split"] == "test"
