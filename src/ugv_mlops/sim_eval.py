"""学習済みモデルのシミュ評価（工程9の閉ループ側）。

オフライン指標ゲート（gate.py）とは別に、CARLA 上での評価を起こす。
- openloop: 学習時 holdout / val 指標の再確認（ライブ CARLA 不要）
- closedloop: CARLA 起動確認 + Autoware_e2e 側デモ／評価スクリプトの起動（host）
"""
from __future__ import annotations

import json
import subprocess
from datetime import datetime, timezone
from pathlib import Path

from sqlalchemy import text

from ugv_mlops.db import audit, connect
from ugv_mlops.settings import settings

AUTOE2E_TASKS = {"autoe2e", "auto_e2e", "autoe2e_finetune"}
E2E_TASKS = {"e2e", "e2e_sequence", "end_to_end", *AUTOE2E_TASKS}


def _autoware_root() -> Path:
    from ugv_mlops.carla_bridge import resolve_autoware_root

    return resolve_autoware_root()


def _work_dir(run_id: str) -> Path:
    root = settings.work_path / "sim_eval" / run_id
    root.mkdir(parents=True, exist_ok=True)
    return root


def _load_run(run_id: str) -> dict:
    with connect() as conn:
        row = conn.execute(
            text("SELECT * FROM training_run WHERE run_id = :id"),
            {"id": run_id},
        ).mappings().first()
    if not row:
        raise FileNotFoundError(f"learning run がありません: {run_id}")
    metrics = row["metrics_json"] or {}
    if isinstance(metrics, str):
        metrics = json.loads(metrics)
    return {
        "run_id": run_id,
        "task": row["task"],
        "stage": row["stage"],
        "status": row["status"],
        "metrics": metrics,
        "artifact_uri": row.get("artifact_uri"),
        "dataset_version_id": row.get("dataset_version_id"),
    }


def _find_closedloop_entry(root: Path) -> dict:
    """Autoware_e2e 側の閉ループ入口を探す（あれば実行、無ければ手順だけ返す）。"""
    candidates = [
        root / "autoware.off-road" / "Simulation" / "CARLA" / "scripts" / "vad_mining_demo.py",
        root / "tools" / "vad_mining_demo.py",
        root / "tools" / "eval_openloop_hybrid.py",
    ]
    found = [str(p) for p in candidates if p.is_file()]
    docs = []
    for name in ("OFFROAD_EVAL.md", "OFFROAD_CARLA_HYBRID.md"):
        p = root / name
        if p.is_file():
            docs.append(str(p))
    return {"scripts": found, "docs": docs}


def _carla_alive() -> dict:
    try:
        from ugv_mlops.carla_launch import launch_status, probe_carla

        st = launch_status()
        probe = st.get("probe") or probe_carla()
        up = bool(probe.get("ok") or probe.get("reachable") or probe.get("up"))
        return {"ok": up, "detail": st}
    except Exception as exc:  # noqa: BLE001
        return {"ok": False, "detail": {"error": str(exc)}}


def run_sim_eval(
    run_id: str,
    *,
    mode: str = "closedloop",
    launch_carla: bool = True,
    map_name: str = "Town01",
    duration_sec: int = 60,
) -> dict:
    run = _load_run(run_id)
    task = str(run["task"] or "")
    mode = (mode or "closedloop").strip().lower()
    if mode not in {"openloop", "closedloop"}:
        raise ValueError("mode は openloop / closedloop のみです")

    out_dir = _work_dir(run_id)
    ts = datetime.now(timezone.utc).isoformat()
    result: dict = {
        "ok": False,
        "run_id": run_id,
        "task": task,
        "mode": mode,
        "map": map_name,
        "evaluated_at": ts,
        "work_dir": str(out_dir),
    }

    if task not in E2E_TASKS:
        result.update(
            {
                "ok": True,
                "skipped": True,
                "reason": f"task={task} はオフライン指標ゲート（工程9）で十分。CARLA 閉ループは e2e/autoe2e 向け。",
                "next": "工程9で POST /gate",
            }
        )
        _audit(run_id, result)
        return result

    metrics = run["metrics"] or {}
    offline = {
        "ade_6p4s_m": metrics.get("ade_6p4s_m"),
        "fde_6p4s_m": metrics.get("fde_6p4s_m"),
        "eval_split": metrics.get("eval_split"),
        "n_test": metrics.get("n_test"),
        "n_val": metrics.get("n_val"),
    }
    result["offline_metrics"] = offline

    if mode == "openloop":
        if offline.get("ade_6p4s_m") is None and metrics.get("mae") is None and metrics.get("accuracy") is None:
            raise RuntimeError("オープンループ評価に使える指標が run にありません（先に工程8学習）")
        result.update(
            {
                "ok": True,
                "pass": True,
                "kind": "openloop_from_train",
                "summary": "学習時 holdout/val 指標を評価証跡として記録（ライブ CARLA なし）",
                "next": "問題なければ工程9でゲート署名。閉ループは mode=closedloop。",
            }
        )
        (out_dir / "openloop_report.json").write_text(
            json.dumps(result, indent=2, ensure_ascii=False), encoding="utf-8"
        )
        _audit(run_id, result)
        return result

    # ---- closedloop ----
    root = _autoware_root()
    entry = _find_closedloop_entry(root)
    carla = _carla_alive()
    result["carla"] = {"alive": carla["ok"], "detail": carla.get("detail")}
    result["autoware"] = {"root": str(root), **entry}

    launched = None
    if not carla["ok"] and launch_carla:
        try:
            from ugv_mlops.carla_launch import in_container, launch, write_host_request

            payload = {
                "components": ["server"],
                "dry_run": False,
                "wait_ready_sec": 0,
                "purpose": "sim_eval",
                "run_id": run_id,
            }
            if in_container():
                launched = write_host_request("launch", payload)
                result["carla_launch"] = {
                    "queued_host": True,
                    "request": launched,
                    "hint": "launcher\\MLOPS_gpu_worker.bat / carla-host-agent が起動を拾います",
                }
            else:
                launched = launch(["server"], dry_run=False, wait_ready_sec=0)
                result["carla_launch"] = launched
                carla = _carla_alive()
                result["carla"] = {"alive": carla["ok"], "detail": carla.get("detail")}
        except Exception as exc:  # noqa: BLE001
            result["carla_launch"] = {"ok": False, "error": str(exc)}

    session = {
        "run_id": run_id,
        "task": task,
        "map": map_name,
        "duration_sec": duration_sec,
        "artifact_uri": run.get("artifact_uri"),
        "dataset_version_id": run.get("dataset_version_id"),
        "offline_metrics": offline,
        "scripts": entry["scripts"],
        "docs": entry["docs"],
        "created_at": ts,
    }
    session_path = out_dir / "closedloop_session.json"
    session_path.write_text(json.dumps(session, indent=2, ensure_ascii=False), encoding="utf-8")
    result["session_path"] = str(session_path)

    ran = None
    # 自動実行できるスクリプトがあれば短時間試す（デモ入口）。失敗してもセッションは残す。
    demo = next((Path(p) for p in entry["scripts"] if p.endswith("vad_mining_demo.py")), None)
    if demo and carla["ok"]:
        try:
            py = settings.autoe2e_python.strip() or str(root / ".venv-autoe2e" / "Scripts" / "python.exe")
            if not Path(py).is_file():
                py = settings.autoe2e_python.strip() or str(root / ".venv-autoe2e" / "bin" / "python")
            cmd = [py if Path(py).is_file() else "python", str(demo), "--help"]
            proc = subprocess.run(cmd, capture_output=True, text=True, timeout=30, cwd=str(root))
            ran = {
                "command": cmd,
                "returncode": proc.returncode,
                "stdout_tail": (proc.stdout or "")[-500:],
                "stderr_tail": (proc.stderr or "")[-500:],
                "note": "入口確認のみ。本走行は Autoware_e2e の OFFROAD_EVAL Phase2 手順で実施。",
            }
        except Exception as exc:  # noqa: BLE001
            ran = {"ok": False, "error": str(exc)}
    result["demo_probe"] = ran

    ready = bool(carla["ok"] and entry["scripts"])
    if ready:
        warning = (
            "閉ループ走行は未実施です。vad_mining_demo.py --help は入口確認だけで、"
            "CARLA 上の走行結果ではありません。"
        )
        summary = "CARLA と評価スクリプトは見えていますが、走行テスト自体は終わっていません。"
    else:
        warning = "CARLA または評価スクリプトが未準備のため、閉ループ走行は実施していません。"
        summary = "CARLA または評価スクリプトが未準備です。host worker と CARLA を起動してください。"
    result.update(
        {
            "ok": False,
            "pass": False,
            "kind": "closedloop_session",
            "ready": ready,
            "warnings": [warning],
            "summary": summary,
            "howto": [
                "1. GPU host worker を起動（CARLA launch 用）",
                "2. 工程9から閉ループ評価を再実行、または start-carla.ps1",
                "3. Autoware_e2e の OFFROAD_EVAL.md Phase 2（vad_mining_demo --planner hybrid）",
                f"4. 結果 JSON を {out_dir} に置き、ゲート前の証跡にする",
            ],
            "next": "閉ループで問題なければ工程9ゲート署名 → 工程10/11",
            "paths": {"perception": False, "e2e": True, "autoe2e": task in AUTOE2E_TASKS},
        }
    )
    (out_dir / "closedloop_report.json").write_text(
        json.dumps(result, indent=2, ensure_ascii=False), encoding="utf-8"
    )
    _audit(run_id, result)
    return result


def _audit(run_id: str, result: dict) -> None:
    with connect() as conn:
        audit(
            conn,
            "pipeline.sim_eval",
            "training_run",
            run_id,
            {
                "mode": result.get("mode"),
                "ok": result.get("ok"),
                "ready": result.get("ready"),
                "skipped": result.get("skipped"),
                "work_dir": result.get("work_dir"),
                "summary": result.get("summary"),
            },
        )
