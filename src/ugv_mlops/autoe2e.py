"""AutoE2E（Autoware auto_e2e / Reactive）のオフロード微調整を Catalog のパイプラインに載せる。

    ROS2 bag ──build_dataset(task=autoe2e)──► scene zip (SeaweedFS datasets, format autoe2e-scenes-v1)
                                                   │
                                      train ◄──────┘  (GPU ホストワーカー)
                                         │
              MLflow run ◄── 指標 ──► training_run ── gate ── model_version ── package

実体の切出し（tools/rosbag2_autoe2e）と学習（tools/auto_e2e_finetune_offroad.py）は
Autoware_e2e リポジトリにあり、ここからは **サブプロセスで呼ぶだけ**（コードは複製しない）。
CUDA が要るため compose の docker worker では動かない。runner=host のジョブとして
`python -m ugv_mlops.host_worker` が拾う（jobs.runner_for 参照）。
"""
from __future__ import annotations

import json
import os
import shlex
import shutil
import subprocess
import sys
import time
import uuid
from pathlib import Path
from typing import Callable

from ugv_mlops.settings import settings

TASK = "autoe2e"
FORMAT = "autoe2e-scenes-v1"
ARTIFACT_KIND = "full_weights"
ALLOWED_STAGES = {"S3", "S4"}  # artifact_policy.yaml: full_weights は S3/S4 のみ
EXTRACT_REL = Path("tools") / "rosbag2_autoe2e" / "cli.py"
TRAINER_REL = Path("tools") / "auto_e2e_finetune_offroad.py"

Log = Callable[[str], None]


def _log(line: str) -> None:
    print(line, flush=True)


# ---------------------------------------------------------------- environment


def autoware_root() -> Path:
    root = Path(settings.autoware_e2e_root).expanduser()
    if not (root / TRAINER_REL).is_file():
        raise RuntimeError(
            f"Autoware_e2e が見つかりません: {root}（{TRAINER_REL} がない）。"
            ".env の AUTOWARE_E2E_ROOT を Autoware_e2e の実体に合わせてください。"
        )
    return root.resolve()


def python_exe(root: Path) -> Path:
    """AutoE2E venv。Linux コンテナが Windows マウントを見る場合もあるので両方探す。"""
    if settings.autoe2e_python:
        py = Path(settings.autoe2e_python)
        if not py.is_file():
            raise RuntimeError(f"AUTOE2E_PYTHON がありません: {py}")
        return py
    candidates = [
        root / ".venv-autoe2e" / "Scripts" / "python.exe",
        root / ".venv-autoe2e" / "bin" / "python",
        root / ".venv-autoe2e" / "bin" / "python3",
    ]
    # 実行ホスト優先（host worker=Windows なら exe を先に）
    if os.name != "nt":
        candidates = candidates[1:] + candidates[:1]
    for py in candidates:
        if py.is_file():
            return py
    raise RuntimeError(
        f"AutoE2E 用 Python が見つかりません（探した: {', '.join(str(c) for c in candidates)}）。"
        "Autoware_e2e/docs/reference/AUTO_E2E_OFFROAD.md の Stage 0 で .venv-autoe2e を作ってください。"
    )


def rig_path(root: Path) -> Path:
    if settings.autoe2e_rig:
        rig = Path(settings.autoe2e_rig)
        if not rig.is_file():
            raise RuntimeError(f"AUTOE2E_RIG がありません: {rig}")
        return rig
    base = root / "config" / "rosbag2_autoe2e"
    for name in ("rig.yaml", "rig.carla.yaml", "rig.outdoor01.yaml", "rig.example.yaml"):
        cand = base / name
        if cand.is_file():
            return cand
    raise RuntimeError(
        f"rig 設定がありません（{base}）。"
        "rig.example.yaml をコピーするか、CARLA 用の rig.carla.yaml を用意してください。"
    )


def host_runtime_status(max_age_sec: float = 20.0) -> dict:
    """ポータル用: GPU host worker の心拍と host ジョブ件数。"""
    from sqlalchemy import text

    from ugv_mlops.db import connect

    hb = settings.work_path / "host_worker.heartbeat"
    age: float | None = None
    if hb.is_file():
        try:
            age = time.time() - hb.stat().st_mtime
        except OSError:
            age = None
    queued = 0
    running = 0
    try:
        with connect() as conn:
            row = conn.execute(
                text(
                    """
                    SELECT
                      count(*) FILTER (
                        WHERE status = 'queued'
                          AND coalesce(payload_json->>'_runner', '') = 'host'
                      )::int AS queued,
                      count(*) FILTER (
                        WHERE status = 'running'
                          AND coalesce(payload_json->>'_runner', '') = 'host'
                      )::int AS running
                    FROM job
                    """
                )
            ).mappings().first()
            if row:
                queued = int(row["queued"] or 0)
                running = int(row["running"] or 0)
    except Exception:  # noqa: BLE001 — DB 不通でも heartbeat で判定する
        pass
    alive = running > 0 or (age is not None and age <= max_age_sec)
    if running > 0:
        detail = f"host ジョブ実行中（{running}）"
    elif age is not None and age <= max_age_sec:
        detail = f"heartbeat OK（{age:.0f}s 前）"
    elif age is not None:
        detail = f"heartbeat が古い（{age:.0f}s 前）。launcher/MLOPS_gpu_worker.bat を起動"
    else:
        detail = "heartbeat なし。launcher/MLOPS_gpu_worker.bat を起動"
    return {
        "alive": alive,
        "detail": detail,
        "heartbeat_age_sec": None if age is None else round(age, 1),
        "queued_host_jobs": queued,
        "running_host_jobs": running,
        "fix": "" if alive else "launcher/MLOPS_gpu_worker.bat を起動",
    }


def _host_worker_alive(max_age_sec: float = 20.0) -> tuple[bool, str]:
    """heartbeat ファイル、または runner=host の running ジョブで生存判定。"""
    st = host_runtime_status(max_age_sec=max_age_sec)
    return bool(st["alive"]), str(st["detail"])


def readiness() -> dict:
    """ホスト側の AutoE2E 前提（ポータル／CLI 用）。"""
    checks: list[dict] = []

    def add(name: str, ok: bool, detail: str, fix: str = "") -> None:
        checks.append({"name": name, "ok": bool(ok), "detail": detail, "fix": fix})

    root_ok = False
    root: Path | None = None
    try:
        root = autoware_root()
        root_ok = True
        add("autoware_e2e", True, str(root))
    except Exception as exc:  # noqa: BLE001
        add("autoware_e2e", False, str(exc), ".env の AUTOWARE_E2E_ROOT")

    py_ok = False
    if root_ok and root is not None:
        try:
            py = python_exe(root)
            py_ok = True
            add("venv_python", True, str(py))
        except Exception as exc:  # noqa: BLE001
            add("venv_python", False, str(exc), "Autoware_e2e で .venv-autoe2e を作成")
        try:
            rig = rig_path(root)
            add("rig", True, str(rig))
        except Exception as exc:  # noqa: BLE001
            add("rig", False, str(exc), "config/rosbag2_autoe2e/rig.carla.yaml を参照")
        extract = root / EXTRACT_REL
        train = root / TRAINER_REL
        add("extract_cli", extract.is_file(), str(extract))
        add("trainer", train.is_file(), str(train))

    hw_ok, hw_detail = _host_worker_alive()
    add(
        "host_worker",
        hw_ok,
        hw_detail,
        "" if hw_ok else "launcher/MLOPS_gpu_worker.bat を起動（heartbeat または host ジョブ実行中で判定）",
    )
    ok = all(c["ok"] for c in checks)
    return {
        "ok": ok,
        "task": TASK,
        "format": FORMAT,
        "checks": checks,
        "next": [
            "自前 bag: python -m ugv_mlops.cli autoe2e-inspect --mission-id <id>",
            "  → autoe2e-prepare（GNSS のみなら odom 合成 + rig 下書き）",
            "CARLA Town01: scripts/start-carla.ps1 + _record_town01_drive.py",
            "ポータル工程1 import → 工程3 ingest → 工程7 task=autoe2e（mission 必須・rig 指定）",
            "launcher/MLOPS_gpu_worker.bat で版切り・学習ジョブを消化",
            "工程9 gate → 工程11 package",
        ],
    }


def _write_train_progress(work: Path, payload: dict) -> None:
    path = work / "progress.json"
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(payload, ensure_ascii=False, indent=2, default=str), encoding="utf-8")


def read_train_progress(dataset_version_id: str) -> dict | None:
    """ポータル用: 実行中 AutoE2E 学習の epoch / ADE を work ディレクトリから読む。"""
    work = settings.work_path / "train" / dataset_version_id
    if not work.is_dir():
        return None
    base: dict = {"dataset_version_id": dataset_version_id, "work_dir": str(work)}
    prog_path = work / "progress.json"
    if prog_path.is_file():
        try:
            base.update(json.loads(prog_path.read_text(encoding="utf-8")))
        except (OSError, json.JSONDecodeError):
            pass
    hist_path = work / "out" / "history.json"
    history: list = []
    if hist_path.is_file():
        try:
            history = json.loads(hist_path.read_text(encoding="utf-8")) or []
        except (OSError, json.JSONDecodeError):
            history = []
    trained = [e for e in history if isinstance(e, dict) and int(e.get("epoch") or 0) > 0]
    latest = trained[-1] if trained else None
    val = (latest or {}).get("val") or {}
    base.update(
        {
            "epochs_done": len(trained),
            "latest_epoch": int(latest["epoch"]) if latest else 0,
            "latest_ade": val.get("ade_6p4s_m"),
            "latest_fde": val.get("fde_6p4s_m"),
            "history_n": len(history),
        }
    )
    log_path = work / "train.log"
    if log_path.is_file():
        try:
            lines = log_path.read_text(encoding="utf-8", errors="replace").splitlines()
            base["log_tail"] = lines[-8:]
            base["log_bytes"] = log_path.stat().st_size
        except OSError:
            pass
    if "started_at" in base and isinstance(base["started_at"], (int, float)):
        base["elapsed_sec"] = round(time.time() - float(base["started_at"]), 1)
    return base


def _run(cmd: list[str], cwd: Path, log_file: Path | None = None) -> int:
    """子プロセスの出力を流しつつ（任意で）ファイルにも残す。"""
    _log("$ " + " ".join(cmd))
    sink = log_file.open("w", encoding="utf-8") if log_file else None
    proc = subprocess.Popen(
        cmd,
        cwd=cwd,
        stdout=subprocess.PIPE,
        stderr=subprocess.STDOUT,
        text=True,
        encoding="utf-8",
        errors="replace",
        env={**os.environ, "PYTHONUNBUFFERED": "1", "PYTHONIOENCODING": "utf-8"},
    )
    assert proc.stdout is not None
    try:
        for line in proc.stdout:
            line = line.rstrip()
            _log(line)
            if sink:
                sink.write(line + "\n")
                sink.flush()
        return proc.wait()
    finally:
        if sink:
            sink.close()


# -------------------------------------------------------------------- dataset


def _bags_for(mission_id: str) -> list[Path]:
    from ugv_mlops.bag_pipeline import raw_dir
    from ugv_mlops.rosbag import discover_bags

    for base in (raw_dir(mission_id), settings.inbox_path / mission_id):
        if base.exists():
            bags = [b for b in discover_bags(base) if b.is_dir() or b.suffix == ".mcap"]
            if bags:
                return bags
    raise RuntimeError(
        f"{mission_id}: rosbag2（metadata.yaml のあるフォルダか .mcap）が data/dvc/raw/missions にも data/inbox にもありません。"
        "AutoE2E は展開済み JPEG ではなく bag 原本から切り出します。"
    )


def _scene_dirs(base: Path) -> list[Path]:
    return sorted(p.parent for p in base.rglob("meta.json") if (p.parent / "poses.txt").is_file())


def _scene_stats(scenes: list[Path]) -> dict:
    frames = samples = 0
    rows = []
    for d in scenes:
        meta = json.loads((d / "meta.json").read_text(encoding="utf-8"))
        frames += int(meta.get("frames", 0))
        samples += max(0, int(meta.get("valid_samples", 0)))
        rows.append({"scene": d.name, "frames": int(meta.get("frames", 0)), "valid_samples": int(meta.get("valid_samples", 0))})
    return {"scenes": len(scenes), "frames": frames, "samples": samples, "scene_list": rows}


def build_autoe2e_dataset(
    dataset_id: str,
    name: str,
    mission_id: str | None = None,
    *,
    rig_override: str | Path | None = None,
    prepare_pose: bool = True,
) -> dict:
    """bag → AutoE2E scene → zip → SeaweedFS datasets → dataset_version。"""
    from sqlalchemy import text

    from ugv_mlops import storage
    from ugv_mlops.dataset import next_version
    from ugv_mlops.db import audit, connect
    from ugv_mlops.hashing import sha256_file

    if not mission_id:
        raise RuntimeError("task=autoe2e には mission_id が必要です（切り出す bag のミッション）。")
    root = autoware_root()
    py = python_exe(root)

    mission_rig: Path | None = None
    if prepare_pose:
        from ugv_mlops.autoe2e_vehicle import extract_bags_for_mission

        bags, mission_rig = extract_bags_for_mission(mission_id, prepare_pose=True)
    else:
        bags = _bags_for(mission_id)

    if rig_override:
        rig = Path(rig_override)
        if not rig.is_file():
            raise RuntimeError(f"rig_override がありません: {rig}")
    elif mission_rig and mission_rig.is_file():
        rig = mission_rig
    else:
        from ugv_mlops.autoe2e_vehicle import mission_rig_path

        local = mission_rig_path(mission_id)
        rig = local if local.is_file() else rig_path(root)

    # 長さが足りない bag は切出しを回しても必ず scene 0 で終わる。先に理由付きで止める。
    from ugv_mlops.autoe2e_vehicle import autoe2e_readiness, inspect_bags, rig_extract_params

    rate_hz, min_frames = rig_extract_params(Path(rig))
    pre = autoe2e_readiness(inspect_bags([Path(b) for b in bags]), rate_hz=rate_hz, min_frames=min_frames)
    if pre["too_short"]:
        raise RuntimeError(f"{mission_id}: AutoE2E の scene を切れません。{pre['too_short_reason']} rig: {rig}")

    work = settings.work_path / "datasets" / dataset_id
    if work.exists():
        shutil.rmtree(work)
    scenes_dir = work / "scenes" / mission_id
    scenes_dir.mkdir(parents=True)

    # extract は Autoware ルートで cwd するため、bag/rig/out は絶対パスにする
    bags_abs = [Path(b).resolve() for b in bags]
    rig_abs = Path(rig).resolve()
    out_abs = scenes_dir.resolve()

    cmd = [
        str(py), str(root / EXTRACT_REL), "extract",
        *[str(b) for b in bags_abs],
        "--rig", str(rig_abs), "--prefix", mission_id, "--out", str(out_abs), "--force",
    ]
    code = _run(cmd, root)
    if code != 0:
        raise RuntimeError(f"AutoE2E 切出しに失敗しました（exit {code}）")
    scenes = _scene_dirs(scenes_dir)
    if not scenes:
        raise RuntimeError(
            "scene が 1 つも出ませんでした（短すぎる・停止が長い・pose/camera が足りない）。"
            "先に `python -m ugv_mlops.cli autoe2e-inspect --mission-id …` と "
            "`autoe2e-prepare` で rig / GNSS→odom を確認してください。"
        )

    stats = {
        "task": TASK,
        "format": FORMAT,
        "mission_id": mission_id,
        "bags": [str(b) for b in bags],
        "rig": str(rig),
        **_scene_stats(scenes),
    }
    stats["rig_sha256"] = sha256_file(rig)
    (work / "dataset.json").write_text(json.dumps(stats, indent=2, ensure_ascii=False), encoding="utf-8")

    # JPEG は既に圧縮済みなので zip は格納のみ（速度優先）。
    import zipfile

    archive = work.parent / f"{dataset_id}.zip"
    with zipfile.ZipFile(archive, "w", zipfile.ZIP_STORED) as zf:
        for f in sorted(work.rglob("*")):
            if f.is_file():
                zf.write(f, f.relative_to(work).as_posix())
    digest = sha256_file(archive)
    version = next_version(dataset_id)
    version_id = f"{dataset_id}-v{version}"
    uri = storage.put_file("datasets", f"{dataset_id}/{version_id}.zip", archive, "application/zip")
    archive.unlink(missing_ok=True)

    with connect() as conn:
        conn.execute(
            text(
                """
                INSERT INTO dataset (dataset_id, name, task, description)
                VALUES (:id, :name, :task, :desc)
                ON CONFLICT (dataset_id) DO UPDATE SET name = EXCLUDED.name, task = EXCLUDED.task
                """
            ),
            {"id": dataset_id, "name": name, "task": TASK, "desc": "AutoE2E scenes cut from rosbag2 (6 cams + native front + poses)"},
        )
        conn.execute(
            text(
                """
                INSERT INTO dataset_version (dataset_version_id, dataset_id, version, format, object_uri, sha256, stats_json)
                VALUES (:id, :ds, :ver, :fmt, :uri, :sha, CAST(:stats AS jsonb))
                """
            ),
            {"id": version_id, "ds": dataset_id, "ver": version, "fmt": FORMAT, "uri": uri, "sha": digest, "stats": json.dumps(stats)},
        )
        # dataset_item は learning_sample（ingest のファイル単位）への FK なので scene では作らない。
        audit(conn, "dataset.built", "dataset_version", version_id, {k: stats[k] for k in ("task", "scenes", "frames", "samples")})

    result = {
        "dataset_id": dataset_id,
        "dataset_version_id": version_id,
        "version": version,
        "object_uri": uri,
        "sha256": digest,
        "stats": {k: v for k, v in stats.items() if k != "scene_list"},
    }
    from ugv_mlops.integrations import attach_dataset_remotes

    result.update(attach_dataset_remotes(version_id, uri))
    return result


# ---------------------------------------------------------------------- train


def _read_json(path: Path) -> dict | list | None:
    return json.loads(path.read_text(encoding="utf-8")) if path.is_file() else None


def _collect(out: Path) -> dict:
    """トレーナーの成果（train_config.json / history.json / checkpoint）から Catalog 用の指標を組む。"""
    cfg = _read_json(out / "train_config.json") or {}
    hist = _read_json(out / "history.json") or []
    if not hist:
        raise RuntimeError("history.json がありません（学習が 1 epoch も完了していません）")
    base = next((e["val"] for e in hist if e["epoch"] == 0), None)
    trained = [e for e in hist if e["epoch"] > 0]
    if not trained:
        raise RuntimeError("学習 epoch が 0 です")
    best_ckpt = out / "best" / "checkpoint.pt"
    last_ckpt = out / "last" / "checkpoint.pt"
    if best_ckpt.is_file():
        tag, path = "best", best_ckpt
        # best/ は「親（または以前の best）より良かった epoch」。履歴上の最小 ADE がそれ。
        chosen = min(trained, key=lambda e: e["val"]["ade_6p4s_m"])
    elif last_ckpt.is_file():
        tag, path = "last", last_ckpt
        chosen = trained[-1]
    else:
        raise RuntimeError("checkpoint が出力されていません")
    val = chosen["val"]
    cv = cfg.get("constant_velocity_baseline") or {}
    n_val = int(cfg.get("val_samples") or 0)
    metrics: dict = {
        "ade_6p4s_m": float(val["ade_6p4s_m"]),
        "fde_6p4s_m": float(val["fde_6p4s_m"]),
        "n_train": int(cfg.get("train_samples") or 0),
        "n_val": n_val,
        "n_test": n_val,  # ゲートの holdout 判定用。AutoE2E の保留検証がそのまま holdout
        "eval_split": "val",  # 独立した test は無い（best epoch の選択も同じ val）
        "epochs_run": len(trained),
        "best_epoch": int(chosen["epoch"]),
        "artifact_tag": tag,
    }
    if base is not None:
        metrics["parent_ade_6p4s_m"] = float(base["ade_6p4s_m"])
        metrics["parent_fde_6p4s_m"] = float(base["fde_6p4s_m"])
        metrics["improved_over_parent"] = bool(val["ade_6p4s_m"] < base["ade_6p4s_m"])
    if cv.get("ade_6p4s_m") is not None:
        metrics["cv_ade_6p4s_m"] = float(cv["ade_6p4s_m"])
        metrics["cv_fde_6p4s_m"] = float(cv.get("fde_6p4s_m", 0.0))
    return {"metrics": metrics, "checkpoint": path, "tag": tag, "config": cfg, "history": hist}


def _end_mlflow(active: bool, status: str) -> None:
    """MLflow の後始末の失敗（コンソール文字コード等）で、完了した学習をジョブ失敗にしない。"""
    if not active:
        return
    import mlflow

    try:
        mlflow.end_run(status=status)
    except Exception as exc:
        _log(f"MLflow end_run に失敗（無視）: {exc}")


def train_autoe2e(dataset_version_id: str, stage: str | None = None, params: dict | None = None) -> dict:
    import mlflow
    from sqlalchemy import text

    from ugv_mlops import storage
    from ugv_mlops.db import audit, connect
    from ugv_mlops.hashing import sha256_file
    from ugv_mlops.storage import parse_s3_uri

    from ugv_mlops.stages import assert_learning_stage

    stage = assert_learning_stage(stage)
    if stage not in ALLOWED_STAGES:
        raise PermissionError(f"AutoE2E のフル重みは学習段 {sorted(ALLOWED_STAGES)} のみ（指定: {stage}）。artifact_policy.yaml を参照。")
    params = params or {}
    root = autoware_root()
    py = python_exe(root)

    work = settings.work_path / "train" / dataset_version_id
    if work.exists():
        shutil.rmtree(work)
    work.mkdir(parents=True)
    with connect() as conn:
        row = conn.execute(
            text("SELECT object_uri, format, stats_json FROM dataset_version WHERE dataset_version_id = :id"),
            {"id": dataset_version_id},
        ).mappings().one()
    if row["format"] != FORMAT:
        raise RuntimeError(f"データセット形式が違います: {row['format']}（{FORMAT} が必要）")
    archive = work / "dataset.zip"
    storage.get_file(*parse_s3_uri(row["object_uri"]), archive)
    shutil.unpack_archive(archive, work / "data")
    archive.unlink(missing_ok=True)
    scenes = _scene_dirs(work / "data")
    if not scenes:
        raise RuntimeError("データセットに scene がありません")

    epochs = int(params.get("epochs") or settings.autoe2e_epochs)
    stride = int(params.get("stride") or settings.autoe2e_stride)
    accum = int(params.get("accum_steps") or settings.autoe2e_accum_steps)
    extra = shlex.split(str(params.get("extra") or settings.autoe2e_extra_args), posix=(os.name != "nt"))
    out = work / "out"
    out.mkdir(parents=True, exist_ok=True)
    cmd = [
        str(py), str(root / TRAINER_REL),
        "--scenes", *[str(s) for s in scenes],
        "--out", str(out),
        "--epochs", str(epochs), "--stride", str(stride), "--accum-steps", str(accum),
        *extra,
    ]

    mlflow_ok = True
    try:
        mlflow.set_tracking_uri(settings.mlflow_tracking_uri)
        mlflow.set_experiment("ugv-autoe2e")
        run_ctx = mlflow.start_run(run_name=f"{dataset_version_id}-{stage}")
        run_id = run_ctx.info.run_id
    except Exception as exc:  # MLflow が落ちていても数時間の学習を無駄にしない
        mlflow_ok = False
        run_id = uuid.uuid4().hex
        _log(f"MLflow に接続できません（run は Catalog にだけ記録します）: {exc}")

    t0 = time.time()
    _write_train_progress(
        work,
        {
            "phase": "train",
            "task": TASK,
            "dataset_version_id": dataset_version_id,
            "stage": stage,
            "run_id": run_id,
            "epochs_target": epochs,
            "n_scenes": len(scenes),
            "started_at": time.time(),
            "status": "running",
        },
    )
    try:
        code = _run(cmd, root, work / "train.log")
        if code != 0:
            raise RuntimeError(f"AutoE2E 学習に失敗しました（exit {code}）。ログ: {work / 'train.log'}")
        got = _collect(out)
        metrics, ckpt = got["metrics"], got["checkpoint"]
        cfg = got["config"]
        args = cfg.get("args") or {}
        run_params = {
            "dataset_version_id": dataset_version_id, "stage": stage, "task": TASK, "recipe": "kitscenes_finetune_mapless_v1",
            "epochs": epochs, "stride": stride, "accum_steps": accum,
            "lr": args.get("lr"), "precision": cfg.get("precision"),
            "parent": args.get("parent"), "parent_sha256": args.get("parent_sha256"),
            "dataset_manifest_sha256": cfg.get("dataset_manifest_sha256"),
            "split": json.dumps(cfg.get("split")), "cmd": " ".join(cmd),
        }
        if mlflow_ok:
            try:
                mlflow.log_params({k: v for k, v in run_params.items() if v is not None})
                mlflow.log_metrics({k: v for k, v in metrics.items() if isinstance(v, float)})
                for e in got["history"]:
                    if e["epoch"] > 0:
                        mlflow.log_metrics(
                            {"val_ade": e["val"]["ade_6p4s_m"], "val_fde": e["val"]["fde_6p4s_m"],
                             **({"train_trajectory": e["train"]["trajectory"]} if e.get("train") else {})},
                            step=int(e["epoch"]),
                        )
                for small in ("train_config.json", "history.json"):  # 335MB の checkpoint は MLflow に載せない（SeaweedFS models）
                    if (out / small).is_file():
                        mlflow.log_artifact(str(out / small))
                if (work / "train.log").is_file():
                    mlflow.log_artifact(str(work / "train.log"))
            except Exception as exc:
                _log(f"MLflow への記録に一部失敗: {exc}")
                mlflow_ok = False
        digest = sha256_file(ckpt)
        metrics["checkpoint_sha256"] = digest
        metrics["train_seconds"] = round(time.time() - t0, 1)
        metrics["mlflow_ok"] = mlflow_ok
        uri = storage.put_file("models", f"{run_id}/checkpoint.pt", ckpt)
        storage.put_file("models", f"{run_id}/train_config.json", out / "train_config.json", "application/json")
        with connect() as conn:
            conn.execute(
                text(
                    """
                    INSERT INTO training_run (
                        run_id, dataset_version_id, task, stage, params_json, metrics_json, artifact_uri, status
                    ) VALUES (
                        :rid, :dv, :task, :stage, CAST(:params AS jsonb), CAST(:metrics AS jsonb), :uri, 'completed'
                    )
                    """
                ),
                {
                    "rid": run_id, "dv": dataset_version_id, "task": TASK, "stage": stage,
                    "params": json.dumps({k: v for k, v in run_params.items() if v is not None}, default=str),
                    "metrics": json.dumps(metrics), "uri": uri,
                },
            )
            audit(conn, "train.completed", "training_run", run_id, metrics)
        _end_mlflow(mlflow_ok, "FINISHED")
    except BaseException:
        _end_mlflow(mlflow_ok, "FAILED")
        raise

    return {
        "run_id": run_id,
        "dataset_version_id": dataset_version_id,
        "stage": stage,
        "artifact_uri": uri,
        "sha256": digest,
        "metrics": metrics,
        "artifact_kind": ARTIFACT_KIND,
        "task": TASK,
        "local_model_path": str(ckpt),
        "mlflow_ok": mlflow_ok,
        "warnings": ([] if mlflow_ok else ["MLflow に接続できなかったため指標は Catalog のみ"]),
    }
