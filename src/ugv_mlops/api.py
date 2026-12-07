from __future__ import annotations

import time
from contextlib import asynccontextmanager
from datetime import datetime, timezone
from pathlib import Path

from fastapi import FastAPI, HTTPException
from fastapi.encoders import jsonable_encoder
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import HTMLResponse, PlainTextResponse, Response
from prometheus_client import CONTENT_TYPE_LATEST, Counter, generate_latest
from pydantic import BaseModel
from sqlalchemy import text

from ugv_mlops.db import connect, ensure_schema
from ugv_mlops.jobs import enqueue
from ugv_mlops.settings import settings
from ugv_mlops.storage import ensure_buckets


@asynccontextmanager
async def lifespan(_app: FastAPI):
    ensure_schema()
    ensure_buckets()
    yield


app = FastAPI(
    title="UGV MLOps Catalog",
    description="On-prem dataset catalog, training jobs, promotion gates, and edge sync",
    version="0.1.0",
    lifespan=lifespan,
)
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)

JOBS_ENQUEUED = Counter("ugv_jobs_enqueued_total", "Jobs enqueued", ["kind"])


class IngestReq(BaseModel):
    path: str
    source_type: str = "dropzone"


class DatasetReq(BaseModel):
    dataset_id: str
    name: str | None = None
    task: str = "obstacle_cls"
    mission_id: str | None = None
    # 登録済みミッション／サンプルから絞って版切り（UI の選択結果）
    mission_ids: list[str] | None = None
    sample_ids: list[str] | None = None
    # task=autoe2e: 車両 bag 用 rig パス（空なら work/autoe2e/rigs/<mission>.yaml → AUTOE2E_RIG）
    autoe2e_rig: str | None = None
    # GNSS のみの bag なら /autoe2e/odometry を自動合成してから切出し
    prepare_pose: bool = True


class TrainReq(BaseModel):
    dataset_version_id: str
    stage: str | None = None
    # task=autoe2e のみ: {"epochs": 3, "stride": 5, "accum_steps": 8, "extra": "--val-scenes X"}
    params: dict | None = None


class GateReq(BaseModel):
    run_id: str
    gate_name: str = "staging"
    target_status: str = "staging"
    mission_mode: str = "training"


class SimEvalReq(BaseModel):
    run_id: str
    mode: str = "closedloop"  # openloop | closedloop
    launch_carla: bool = True
    map_name: str = "Town01"
    duration_sec: int = 60


class PackageReq(BaseModel):
    model_id: str
    target_stage: str = "S3"


class SyncReq(BaseModel):
    package_id: str
    vehicle_id: str = "UGV-01"


class LakeFsPublishReq(BaseModel):
    mission_id: str | None = None
    dataset_version_id: str | None = None
    object_uri: str | None = None


class MissionImportReq(BaseModel):
    source_path: str
    mission_id: str = ""


class AnnotateInitReq(BaseModel):
    mission_id: str
    kind: str = "auto"
    limit: int = 200
    tool: str = "labelstudio"


class AnnotateImportReq(BaseModel):
    session: str
    masks_dir: str = ""
    tool: str = "sam-freespace"


class AnnotateJsonlReq(BaseModel):
    path: str
    tool: str = "salt"


class DataQaReq(BaseModel):
    mission_id: str
    confirm: bool = True
    note: str = ""


class LabelReviewReq(BaseModel):
    mission_id: str
    confirm: bool = True
    note: str = ""


class SimGenerateAckReq(BaseModel):
    note: str = ""
    mission_id: str | None = None
    action: str = "ack"  # ack | import
    source: str | None = None  # CARLA bag path (relpath under Autoware or absolute)


class CarlaImportReq(BaseModel):
    source: str
    mission_id: str | None = None
    note: str = ""


class CarlaLaunchReq(BaseModel):
    components: list[str] | None = None  # server | mining_sim | stack
    dry_run: bool = False
    wait_ready_sec: float = 0
    sync: bool = False  # True かつホスト上なら job せず直接起動（開発用）


class CarlaStopReq(BaseModel):
    components: list[str] | None = None
    sync: bool = False


class LightenReq(BaseModel):
    model_id: str
    kind: str = "onnx"
    target_stage: str | None = None


class IssueCreateReq(BaseModel):
    model_id: str
    title: str
    description: str = ""
    category: str = "other"
    severity: str = "medium"
    source: str = "operator"
    package_id: str | None = None
    vehicle_id: str | None = None
    related_sample_id: str | None = None
    related_run_id: str | None = None
    opened_by: str | None = None
    assignee: str | None = None


class IssuePatchReq(BaseModel):
    status: str | None = None
    assignee: str | None = None
    resolution: str | None = None
    vehicle_id: str | None = None
    package_id: str | None = None
    note: str | None = None
    actor: str | None = None


class IssueCommentReq(BaseModel):
    note: str
    actor: str | None = None


@app.get("/", response_class=HTMLResponse, include_in_schema=False)
def root() -> str:
    return """<!DOCTYPE html>
<html lang="ja">
<head>
  <meta charset="utf-8" />
  <title>UGV MLOps Catalog</title>
  <style>
    body { font-family: "Segoe UI", "Yu Gothic UI", sans-serif; background:#0e1418; color:#e7eef4; margin:48px; }
    a { color:#3dd6c6; }
    p { line-height:1.6; }
  </style>
</head>
<body>
  <h1>Catalog API</h1>
  <p>このポートは API です。画面はポータルを開いてください。</p>
  <p><a href="http://localhost:8080/">http://localhost:8080/</a> — ダッシュボード / 8工程 / 課題</p>
  <p><a href="/docs">/docs</a> — OpenAPI</p>
  <p><a href="/health">/health</a> — 疎通確認</p>
</body>
</html>
"""


@app.get("/favicon.ico", include_in_schema=False)
def favicon() -> Response:
    return Response(status_code=204)


@app.get("/health")
def health() -> dict:
    try:
        with connect() as conn:
            conn.execute(text("SELECT 1"))
        db = "ok"
    except Exception as exc:
        db = f"error: {exc}"
    return {"status": "ok" if db == "ok" else "degraded", "db": db, "stage": settings.default_learning_stage}


@app.get("/metrics")
def metrics() -> PlainTextResponse:
    return PlainTextResponse(generate_latest().decode(), media_type=CONTENT_TYPE_LATEST)


@app.get("/status")
def status() -> dict:
    with connect() as conn:
        samples = conn.execute(text("SELECT count(*) FROM learning_sample")).scalar_one()
        datasets = conn.execute(text("SELECT count(*) FROM dataset_version")).scalar_one()
        models = conn.execute(text("SELECT count(*) FROM model_version")).scalar_one()
        jobs = conn.execute(
            text("SELECT status, count(*) AS n FROM job GROUP BY status")
        ).mappings().all()
        syncs = conn.execute(
            text("SELECT status, count(*) AS n FROM sync_transaction GROUP BY status")
        ).mappings().all()
    return {
        "samples": samples,
        "dataset_versions": datasets,
        "models": models,
        "jobs": {r["status"]: r["n"] for r in jobs},
        "sync": {r["status"]: r["n"] for r in syncs},
        "host": _host_runtime(),
    }


def _count(conn, sql: str) -> int:
    return int(conn.execute(text(sql)).scalar_one() or 0)


@app.get("/pipeline")
def pipeline() -> dict:
    """One-screen flow: counts, next action, and latest job for the portal."""
    ensure_schema()
    with connect() as conn:
        missions = _count(conn, "SELECT count(*) FROM mission")
        samples = _count(conn, "SELECT count(*) FROM learning_sample")
        labeled = _count(conn, "SELECT count(DISTINCT sample_id) FROM annotation")
        datasets = _count(conn, "SELECT count(*) FROM dataset_version")
        runs = _count(conn, "SELECT count(*) FROM training_run")
        models = _count(conn, "SELECT count(*) FROM model_version")
        passed = _count(
            conn,
            "SELECT count(*) FROM model_version WHERE status IN ('staging','canary','production')",
        )
        packages = _count(conn, "SELECT count(*) FROM update_package")
        acked = _count(conn, "SELECT count(*) FROM sync_transaction WHERE status = 'acked'")
        latest_job = conn.execute(
            text(
                """
                SELECT job_id, kind, status, error, created_at, finished_at
                FROM job
                ORDER BY created_at DESC
                LIMIT 1
                """
            )
        ).mappings().first()
        latest_model = conn.execute(
            text(
                """
                SELECT model_id, status, stage, metrics_json, created_at
                FROM model_version
                ORDER BY created_at DESC
                LIMIT 1
                """
            )
        ).mappings().first()
        issues_open = _count(
            conn,
            "SELECT count(*) FROM model_issue WHERE status IN ('open', 'in_progress')",
        )
        actions = _count(
            conn, "SELECT count(*) FROM learning_sample WHERE modality IN ('action', 'cmd_vel')"
        )

    from ugv_mlops.pipeline_qa import count_audit, count_light_models

    sim_acks = count_audit("pipeline.sim_generate")
    data_qa_n = count_audit("data_qa.passed")
    label_rev_n = count_audit("label_review.passed")
    light_n = count_light_models()
    e2e_ready = actions > 0 and labeled == 0

    steps = [
        {
            "id": "sim_generate",
            "n": 1,
            "title": "シミュレータでデータを作る",
            "tool": "CARLA / Autoware_e2e（compose 外）",
            "phase": "取得",
            "count": sim_acks,
            "unit": "確認済",
            "optional": True,
            "how": "CARLA などで rosbag2 を録画し data/inbox へ置きます。実機データだけの場合はスキップ可。",
        },
        {
            "id": "collect",
            "n": 2,
            "title": "走行データを受け渡しフォルダへ置く",
            "tool": "data/inbox",
            "phase": "取得",
            "count": missions,
            "unit": "ミッション",
            "how": "data/inbox/<mission>/ に bag または画像をコピーします。実機・シミュ・公開サンプルは同じ入口です。",
        },
        {
            "id": "ingest",
            "n": 3,
            "title": "走行データをカタログに登録する",
            "tool": "Catalog / SeaweedFS raw",
            "phase": "取得",
            "count": samples,
            "unit": "サンプル",
            "how": "追跡・パース・保管を行い、cameras / lidar / cmd_vel を SeaweedFS と LakeFS へ入れます。",
        },
        {
            "id": "data_qa",
            "n": 4,
            "title": "取込データを確認する",
            "tool": "データタブ / data-qa",
            "phase": "取得",
            "count": data_qa_n,
            "unit": "確認済",
            "how": "カメラ・action・トピックを確認し、合格を記録します。空の bag のままデータセットは作らないでください。",
        },
        {
            "id": "annotate",
            "n": 5,
            "title": "ラベルを付ける",
            "tool": "Label Studio / SALT / SAM",
            "phase": "ラベル",
            "count": labeled,
            "unit": "ラベル済み",
            "optional": e2e_ready,
            "how": "画像は Label Studio、点群は SALT、Freespace は SAM。E2E（cmd_vel）ではスキップ可。",
        },
        {
            "id": "label_review",
            "n": 6,
            "title": "ラベルとセンサを照合する",
            "tool": "Xtreme1 :8190",
            "phase": "ラベル",
            "count": label_rev_n,
            "unit": "確認済",
            "optional": e2e_ready,
            "how": "Xtreme1 でカメラと点群を見比べ、合格を記録します。Freespace マスク作成には使いません。",
        },
        {
            "id": "dataset",
            "n": 7,
            "title": "学習用データセットを作る",
            "tool": "SeaweedFS datasets + LakeFS",
            "phase": "学習",
            "count": datasets,
            "unit": "データセット版",
            "how": "obstacle_cls / detection / e2e / autoe2e。知覚はラベル必須。autoe2e は bag から scene を切り出します。",
        },
        {
            "id": "train",
            "n": 8,
            "title": "学習する",
            "tool": "MLflow",
            "phase": "学習",
            "count": runs,
            "unit": "実験",
            "how": "分類は精度、検出は mAP@0.5、E2E は MAE、AutoE2E は ADE/FDE。指標は MLflow で確認できます。",
        },
        {
            "id": "gate",
            "n": 9,
            "title": "学習結果を評価して合格にする",
            "tool": "オフライン指標 + CARLA 閉ループ + 署名",
            "phase": "学習",
            "count": passed,
            "unit": "合格モデル",
            "how": (
                "オフライン指標のゲートに加え、e2e/autoe2e では CARLA 閉ループ評価（POST /sim-eval）を推奨します。"
                "合格したものだけ署名されます。"
            ),
        },
        {
            "id": "lighten",
            "n": 10,
            "title": "モデルを軽量化する",
            "tool": "ONNX export",
            "phase": "配備",
            "count": light_n,
            "unit": "軽量モデル",
            "optional": True,
            "how": "合格モデルから ONNX などを書き出します。既に小さい成果物ならスキップ可。TensorRT は車載側です。",
        },
        {
            "id": "package_sync",
            "n": 11,
            "title": "パッケージを UGV へ送る",
            "tool": "SeaweedFS packages + chunk",
            "phase": "配備",
            "count": acked,
            "unit": "配送完了",
            "how": "パッケージを作成し、車両へチャンク同期します。S1 は小さい成果物のみ対象です。",
        },
    ]
    for step in steps:
        step["done"] = int(step["count"] or 0) > 0

    if samples == 0:
        hint = "シミュレータ（工程1）か実機データを data/inbox（受け渡しフォルダ）に置き、工程2〜3でカタログ登録してください。"
        hint_step = "collect" if missions == 0 else "ingest"
    elif data_qa_n == 0:
        hint = "カタログ登録済みです。工程4でデータの中身を確認してください。"
        hint_step = "data_qa"
    elif labeled == 0 and actions == 0:
        hint = "工程5で Label Studio / SALT によりラベルを付けるか、E2E 用に cmd_vel 付き bag を入れてください。"
        hint_step = "annotate"
    elif labeled == 0 and actions > 0 and label_rev_n == 0 and data_qa_n > 0:
        # E2E path: allow skip annotate; nudge dataset after QA
        if datasets == 0:
            hint = "E2E（cmd_vel が教師）なら工程5–6をスキップして、データセットを作成できます。"
            hint_step = "dataset"
        elif runs == 0:
            hint = "データセットがあります。学習を実行してください。"
            hint_step = "train"
        elif passed == 0:
            hint = "学習済みです。工程9で数値を見て合格判定し、通過したら署名してください。"
            hint_step = "gate"
        elif light_n == 0 and packages == 0:
            hint = "合格モデルがあります。工程10で軽量化するか、工程11で車両へ送ってください。"
            hint_step = "lighten"
        elif acked == 0:
            hint = "パッケージを作り、車両へ送ってください。"
            hint_step = "package_sync"
        else:
            hint = "一連の流れが一巡しました。新しい走行データを受け渡しフォルダ（data/inbox）に追加すると、次の学習用データ版を作れます。"
            hint_step = "package_sync"
    elif labeled > 0 and label_rev_n == 0:
        hint = "ラベルがあります。工程6で Xtreme1 による照合を行ってください。"
        hint_step = "label_review"
    elif datasets == 0:
        hint = "確認済みです。学習用データセットを作成してください。"
        hint_step = "dataset"
    elif runs == 0:
        hint = "データセットがあります。学習を実行してください。"
        hint_step = "train"
    elif passed == 0:
        hint = "学習済みです。工程9で数値を見て合格判定し、通過したら署名してください。"
        hint_step = "gate"
    elif light_n == 0 and packages == 0:
        hint = "合格モデルがあります。工程10で軽量化するか、既に小さければ工程11へ進んでください。"
        hint_step = "lighten"
    elif acked == 0:
        hint = "パッケージを作り、車両へ送ってください（工程11）。"
        hint_step = "package_sync"
    else:
        hint = "一連の流れが一巡しました。新しい走行データを受け渡しフォルダ（data/inbox）に追加すると、次の学習用データ版を作れます。"
        hint_step = "package_sync"
    if issues_open > 0:
        hint = f"未解決の課題が {issues_open} 件あります。ポータルの「課題」タブでモデルに紐づけて追跡してください。"

    return {
        "learning_stage": settings.default_learning_stage,
        "cost": {
            "software_jpy": 0,
            "cloud_api_jpy": 0,
            "note": "OSS オンプレのため利用料・API課金は発生しません。電気・ディスク・GPU・作業工数のみです。",
        },
        "hint": hint,
        "hint_step": hint_step,
        "steps": steps,
        "phases": ["取得", "ラベル", "学習", "配備"],
        "totals": {
            "missions": missions,
            "samples": samples,
            "labeled": labeled,
            "datasets": datasets,
            "runs": runs,
            "models": models,
            "packages": packages,
            "acked": acked,
            "issues_open": issues_open,
            "data_qa": data_qa_n,
            "label_review": label_rev_n,
            "light_models": light_n,
            "sim_acks": sim_acks,
            "actions": actions,
        },
        "latest_job": dict(latest_job) if latest_job else None,
        "latest_model": dict(latest_model) if latest_model else None,
        "integrations": _integrations_status(),
        "host": _host_runtime(),
    }


def _row(row) -> dict | None:
    if row is None:
        return None
    return jsonable_encoder(dict(row))


@app.get("/dashboard")
def dashboard() -> dict:
    """Aggregated KPIs, breakdowns, and recent activity for the portal dashboard."""
    ensure_schema()
    with connect() as conn:
        missions = _count(conn, "SELECT count(*) FROM mission")
        samples = _count(conn, "SELECT count(*) FROM learning_sample")
        labeled = _count(conn, "SELECT count(DISTINCT sample_id) FROM annotation")
        datasets = _count(conn, "SELECT count(*) FROM dataset_version")
        runs = _count(conn, "SELECT count(*) FROM training_run")
        models = _count(conn, "SELECT count(*) FROM model_version")
        passed = _count(
            conn,
            "SELECT count(*) FROM model_version WHERE status IN ('staging','canary','production')",
        )
        rejected = _count(conn, "SELECT count(*) FROM model_version WHERE status = 'rejected'")
        packages = _count(conn, "SELECT count(*) FROM update_package")
        vehicles = _count(conn, "SELECT count(*) FROM vehicle")
        jobs_total = _count(conn, "SELECT count(*) FROM job")
        jobs_failed = _count(conn, "SELECT count(*) FROM job WHERE status = 'failed'")
        sync_acked = _count(conn, "SELECT count(*) FROM sync_transaction WHERE status = 'acked'")
        sync_pending = _count(
            conn,
            "SELECT count(*) FROM sync_transaction WHERE status IN ('pending','sending','partial')",
        )
        modalities = conn.execute(
            text(
                """
                SELECT modality, count(*) AS n
                FROM learning_sample
                GROUP BY modality
                ORDER BY n DESC
                """
            )
        ).mappings().all()
        classifications = conn.execute(
            text(
                """
                SELECT classification, count(*) AS n
                FROM learning_sample
                GROUP BY classification
                ORDER BY n DESC
                """
            )
        ).mappings().all()
        tasks = conn.execute(
            text(
                """
                SELECT COALESCE(task, 'unknown') AS task, count(*) AS n
                FROM dataset
                GROUP BY task
                ORDER BY n DESC
                """
            )
        ).mappings().all()
        jobs_by_status = conn.execute(
            text("SELECT status, count(*) AS n FROM job GROUP BY status ORDER BY n DESC")
        ).mappings().all()
        models_by_status = conn.execute(
            text("SELECT status, count(*) AS n FROM model_version GROUP BY status ORDER BY n DESC")
        ).mappings().all()
        sync_by_status = conn.execute(
            text("SELECT status, count(*) AS n FROM sync_transaction GROUP BY status ORDER BY n DESC")
        ).mappings().all()
        activity = conn.execute(
            text(
                """
                SELECT to_char(date_trunc('day', created_at), 'YYYY-MM-DD') AS day, count(*) AS n
                FROM learning_sample
                GROUP BY 1
                ORDER BY 1 DESC
                LIMIT 14
                """
            )
        ).mappings().all()
        mission_rows = conn.execute(
            text(
                """
                SELECT m.mission_id, m.vehicle_id, m.classification, m.theater, m.created_at,
                       (SELECT count(*) FROM learning_sample s WHERE s.mission_id = m.mission_id) AS samples
                FROM mission m
                ORDER BY m.created_at DESC
                LIMIT 15
                """
            )
        ).mappings().all()
        run_rows = conn.execute(
            text(
                """
                SELECT run_id, dataset_version_id, task, stage, status, metrics_json, created_at
                FROM training_run
                ORDER BY created_at DESC
                LIMIT 15
                """
            )
        ).mappings().all()
        model_rows = conn.execute(
            text(
                """
                SELECT model_id, name, version, stage, status, artifact_kind, metrics_json, created_at
                FROM model_version
                ORDER BY created_at DESC
                LIMIT 15
                """
            )
        ).mappings().all()
        job_rows = conn.execute(
            text(
                """
                SELECT job_id, kind, status, error, created_at, started_at, finished_at
                FROM job
                ORDER BY created_at DESC
                LIMIT 20
                """
            )
        ).mappings().all()
        dataset_rows = conn.execute(
            text(
                """
                SELECT d.dataset_id, d.name, d.task, v.dataset_version_id, v.version, v.stats_json, v.created_at
                FROM dataset d
                LEFT JOIN LATERAL (
                    SELECT * FROM dataset_version dv
                    WHERE dv.dataset_id = d.dataset_id
                    ORDER BY dv.version DESC
                    LIMIT 1
                ) v ON TRUE
                ORDER BY d.created_at DESC
                LIMIT 15
                """
            )
        ).mappings().all()
        ingest_rows = conn.execute(
            text(
                """
                SELECT session_id, mission_id, source_type, status, files_count, bytes_total, started_ts, error
                FROM ingest_session
                ORDER BY started_ts DESC
                LIMIT 10
                """
            )
        ).mappings().all()
        issues_open = _count(conn, "SELECT count(*) FROM model_issue WHERE status = 'open'")
        issues_in_progress = _count(
            conn, "SELECT count(*) FROM model_issue WHERE status = 'in_progress'"
        )
        issues_resolved = _count(conn, "SELECT count(*) FROM model_issue WHERE status = 'resolved'")
        issues_by_status = conn.execute(
            text("SELECT status, count(*) AS n FROM model_issue GROUP BY status ORDER BY n DESC")
        ).mappings().all()
        issue_rows = conn.execute(
            text(
                """
                SELECT i.issue_id, i.title, i.severity, i.status, i.category, i.model_id,
                       i.assignee, i.created_at, i.updated_at, m.name AS model_name
                FROM model_issue i
                JOIN model_version m ON m.model_id = i.model_id
                ORDER BY
                  CASE i.status WHEN 'open' THEN 0 WHEN 'in_progress' THEN 1 ELSE 2 END,
                  CASE i.severity WHEN 'critical' THEN 0 WHEN 'high' THEN 1 WHEN 'medium' THEN 2 ELSE 3 END,
                  i.created_at DESC
                LIMIT 12
                """
            )
        ).mappings().all()

    return {
        "learning_stage": settings.default_learning_stage,
        "updated_at": datetime.now(timezone.utc).isoformat(),
        "kpis": {
            "vehicles": vehicles,
            "missions": missions,
            "samples": samples,
            "labeled": labeled,
            "datasets": datasets,
            "runs": runs,
            "models": models,
            "passed": passed,
            "rejected": rejected,
            "packages": packages,
            "jobs": jobs_total,
            "jobs_failed": jobs_failed,
            "sync_acked": sync_acked,
            "sync_pending": sync_pending,
            "issues_open": issues_open,
            "issues_in_progress": issues_in_progress,
            "issues_resolved": issues_resolved,
        },
        "breakdowns": {
            "modalities": [_row(r) for r in modalities],
            "classifications": [_row(r) for r in classifications],
            "tasks": [_row(r) for r in tasks],
            "jobs": [_row(r) for r in jobs_by_status],
            "models": [_row(r) for r in models_by_status],
            "sync": [_row(r) for r in sync_by_status],
            "issues": [_row(r) for r in issues_by_status],
            "activity": list(reversed([_row(r) for r in activity])),
        },
        "recent": {
            "missions": [_row(r) for r in mission_rows],
            "runs": [_row(r) for r in run_rows],
            "models": [_row(r) for r in model_rows],
            "jobs": [_row(r) for r in job_rows],
            "datasets": [_row(r) for r in dataset_rows],
            "ingests": [_row(r) for r in ingest_rows],
            "issues": [_row(r) for r in issue_rows],
        },
        "integrations": _integrations_status(),
        "host": _host_runtime(),
    }


def _host_runtime() -> dict:
    from ugv_mlops.autoe2e import host_runtime_status

    return host_runtime_status()


def _integrations_status() -> dict:
    from ugv_mlops.integrations import probe

    return probe()


@app.get("/jobs")
def list_jobs(limit: int = 10) -> list[dict]:
    with connect() as conn:
        rows = conn.execute(
            text(
                """
                SELECT job_id, kind, status, error, created_at, finished_at
                FROM job
                ORDER BY created_at DESC
                LIMIT :n
                """
            ),
            {"n": limit},
        ).mappings().all()
    return [dict(r) for r in rows]


@app.get("/samples")
def list_samples(limit: int = 50) -> list[dict]:
    with connect() as conn:
        rows = conn.execute(
            text(
                """
                SELECT sample_id, mission_id, vehicle_id, modality, classification, object_uri, created_at
                FROM learning_sample
                ORDER BY created_at DESC
                LIMIT :n
                """
            ),
            {"n": limit},
        ).mappings().all()
    return [dict(r) for r in rows]


@app.delete("/samples/{sample_id}")
def samples_delete(sample_id: str) -> dict:
    from ugv_mlops.catalog_admin import delete_sample

    return delete_sample(sample_id)


@app.get("/datasets")
def list_datasets() -> list[dict]:
    with connect() as conn:
        rows = conn.execute(
            text(
                """
                SELECT d.dataset_id, d.name, d.task, v.dataset_version_id, v.version, v.stats_json, v.created_at
                FROM dataset d
                LEFT JOIN dataset_version v ON v.dataset_id = d.dataset_id
                ORDER BY d.created_at DESC, v.version DESC
                """
            )
        ).mappings().all()
    return [dict(r) for r in rows]


@app.delete("/datasets/versions/{dataset_version_id}")
def dataset_versions_delete(dataset_version_id: str) -> dict:
    from ugv_mlops.catalog_admin import delete_dataset_version

    return delete_dataset_version(dataset_version_id)


@app.delete("/datasets/{dataset_id}")
def datasets_delete(dataset_id: str) -> dict:
    from ugv_mlops.catalog_admin import delete_dataset

    return delete_dataset(dataset_id)


@app.get("/models")
def list_models() -> list[dict]:
    with connect() as conn:
        rows = conn.execute(
            text(
                """
                SELECT model_id, name, version, stage, status, artifact_kind, metrics_json, created_at
                FROM model_version
                ORDER BY created_at DESC
                """
            )
        ).mappings().all()
    return [dict(r) for r in rows]


@app.delete("/models/{model_id}")
def models_delete(model_id: str) -> dict:
    from ugv_mlops.catalog_admin import delete_model

    return delete_model(model_id)


@app.get("/models/deployed")
def deployed_models() -> list[dict]:
    from ugv_mlops.issues import list_deployed_models

    return jsonable_encoder(list_deployed_models())


@app.get("/issues")
def issues(
    status: str | None = None,
    model_id: str | None = None,
    severity: str | None = None,
    limit: int = 100,
) -> dict:
    from ugv_mlops.issues import list_issues

    return jsonable_encoder(list_issues(status, model_id, severity, limit))


@app.get("/issues/{issue_id}")
def issue_get(issue_id: str) -> dict:
    from ugv_mlops.issues import get_issue

    return jsonable_encoder(get_issue(issue_id))


@app.post("/issues")
def issue_create(req: IssueCreateReq) -> dict:
    from ugv_mlops.issues import create_issue

    return jsonable_encoder(create_issue(req.model_dump()))


@app.patch("/issues/{issue_id}")
def issue_patch(issue_id: str, req: IssuePatchReq) -> dict:
    from ugv_mlops.issues import update_issue

    return jsonable_encoder(update_issue(issue_id, req.model_dump(exclude_none=True)))


@app.post("/issues/{issue_id}/comments")
def issue_comment(issue_id: str, req: IssueCommentReq) -> dict:
    from ugv_mlops.issues import add_comment

    return jsonable_encoder(add_comment(issue_id, req.note, req.actor))


@app.get("/jobs/{job_id}")
def get_job(job_id: str) -> dict:
    with connect() as conn:
        row = conn.execute(text("SELECT * FROM job WHERE job_id = :id"), {"id": job_id}).mappings().first()
    if not row:
        raise HTTPException(404, "job not found")
    return jsonable_encoder(dict(row))


@app.delete("/jobs/{job_id}")
def jobs_delete(job_id: str) -> dict:
    from ugv_mlops.catalog_admin import delete_job

    return delete_job(job_id)


@app.get("/jobs/{job_id}/progress")
def job_progress(job_id: str) -> dict:
    """長時間ジョブ（主に AutoE2E 学習）の途中経過。ポータルのポーリング用。"""
    with connect() as conn:
        row = conn.execute(text("SELECT * FROM job WHERE job_id = :id"), {"id": job_id}).mappings().first()
    if not row:
        raise HTTPException(404, "job not found")
    payload = row.get("payload_json") or {}
    if isinstance(payload, str):
        import json as _json

        try:
            payload = _json.loads(payload)
        except Exception:  # noqa: BLE001
            payload = {}
    kind = str(row.get("kind") or "")
    status = str(row.get("status") or "")
    out: dict = {
        "job_id": str(row["job_id"]),
        "kind": kind,
        "status": status,
        "runner": (payload or {}).get("_runner"),
        "error": row.get("error"),
        "started_at": row.get("started_at"),
        "created_at": row.get("created_at"),
        "finished_at": row.get("finished_at"),
    }
    if row.get("started_at") is not None and status == "running":
        try:
            started = row["started_at"]
            if hasattr(started, "timestamp"):
                out["elapsed_sec"] = round(time.time() - started.timestamp(), 1)
        except Exception:  # noqa: BLE001
            pass
    if kind == "train" and payload.get("dataset_version_id"):
        from ugv_mlops.autoe2e import read_train_progress

        prog = read_train_progress(str(payload["dataset_version_id"]))
        if prog:
            out["train"] = prog
            # 表示用の一行
            bits = []
            if prog.get("epochs_target"):
                bits.append(f"epoch {prog.get('epochs_done') or 0}/{prog.get('epochs_target')}")
            if prog.get("latest_ade") is not None:
                bits.append(f"ADE {float(prog['latest_ade']):.3f}")
            if prog.get("elapsed_sec") is not None:
                bits.append(f"{float(prog['elapsed_sec']) / 60:.1f} min")
            out["summary"] = " · ".join(bits) if bits else "学習準備中…"
        else:
            out["summary"] = "学習ディレクトリ未作成（起動直後の可能性）"
    elif kind == "build_dataset" and payload.get("task") in {"autoe2e", "auto_e2e", "autoe2e_finetune"}:
        out["summary"] = "AutoE2E scene 切出し中…" if status == "running" else status
    else:
        out["summary"] = status
    return jsonable_encoder(out)


@app.get("/samples/{sample_id}/file")
def sample_file(sample_id: str):
    from fastapi.responses import StreamingResponse

    from ugv_mlops.storage import client, parse_s3_uri

    with connect() as conn:
        row = conn.execute(
            text("SELECT object_uri FROM learning_sample WHERE sample_id = :id"),
            {"id": sample_id},
        ).mappings().first()
    if not row:
        raise HTTPException(404, "sample not found")
    bucket, key = parse_s3_uri(row["object_uri"])
    obj = client().get_object(bucket, key)
    lower = key.lower()
    media = "application/octet-stream"
    if lower.endswith(".png"):
        media = "image/png"
    elif lower.endswith((".jpg", ".jpeg")):
        media = "image/jpeg"
    elif lower.endswith(".jsonl"):
        media = "application/jsonl"
    elif lower.endswith(".pcd"):
        media = "application/octet-stream"
    return StreamingResponse(obj.stream(32 * 1024), media_type=media)


@app.get("/data/missions")
def data_missions() -> dict:
    from ugv_mlops.preview import list_missions as preview_list

    return jsonable_encoder({"missions": preview_list()})


@app.get("/data/missions/{mission_id}")
def data_mission(mission_id: str) -> dict:
    from ugv_mlops.preview import mission_preview

    return jsonable_encoder(mission_preview(mission_id))


@app.get("/integrations")
def integrations() -> dict:
    from ugv_mlops.integrations import probe

    return probe()


@app.get("/lakefs")
def lakefs_status() -> dict:
    from ugv_mlops.bag_pipeline import list_missions
    from ugv_mlops.lakefs_sync import status as lakefs_status_fn

    st = lakefs_status_fn()
    st["missions"] = list_missions()
    return st


@app.get("/inbox")
def list_inbox() -> dict:
    """ホストの data/inbox とコンテナの /data/inbox は同じ。ポータルの取込フォーム用。"""
    root = settings.inbox_path
    items = []
    if root.exists():
        for path in sorted(root.iterdir()):
            if not path.is_dir():
                continue
            files = 0
            for child in path.rglob("*"):
                if child.is_file():
                    files += 1
                    if files >= 500:
                        break
            items.append(
                {
                    "mission_id": path.name,
                    "path": f"/data/inbox/{path.name}",
                    "files": files,
                }
            )
    return {"root": "/data/inbox", "missions": items}


@app.get("/flow-options")
def flow_options() -> dict:
    """ポータルの工程フォーム用。前工程の成果だけを次のドロップダウンに出す。"""
    inbox = list_inbox()["missions"]
    with connect() as conn:
        missions = conn.execute(
            text(
                """
                SELECT m.mission_id,
                       count(s.sample_id)::int AS samples,
                       count(s.sample_id) FILTER (WHERE starts_with(s.modality, 'camera'))::int AS cameras,
                       count(s.sample_id) FILTER (WHERE s.modality IN ('action', 'cmd_vel'))::int AS actions,
                       count(DISTINCT a.sample_id)::int AS labeled
                FROM mission m
                LEFT JOIN learning_sample s ON s.mission_id = m.mission_id
                LEFT JOIN annotation a ON a.sample_id = s.sample_id
                GROUP BY m.mission_id, m.created_at
                HAVING count(s.sample_id) > 0
                ORDER BY m.created_at DESC
                LIMIT 50
                """
            )
        ).mappings().all()
        label_rows = conn.execute(
            text("SELECT label_type, count(*)::int AS n FROM annotation GROUP BY label_type")
        ).mappings().all()
        label_types = {str(r["label_type"]): int(r["n"]) for r in label_rows}
        actions = _count(
            conn, "SELECT count(*) FROM learning_sample WHERE modality IN ('action', 'cmd_vel')"
        )
        datasets = conn.execute(
            text(
                """
                SELECT d.dataset_id, d.name, d.task, v.dataset_version_id, v.version, v.created_at
                FROM dataset d
                JOIN dataset_version v ON v.dataset_id = d.dataset_id
                ORDER BY v.created_at DESC
                LIMIT 50
                """
            )
        ).mappings().all()
        runs = conn.execute(
            text(
                """
                SELECT run_id, dataset_version_id, task, stage, status, metrics_json, created_at
                FROM training_run
                ORDER BY created_at DESC
                LIMIT 30
                """
            )
        ).mappings().all()
        models = conn.execute(
            text(
                """
                SELECT model_id, name, version, stage, status, artifact_kind, created_at
                FROM model_version
                WHERE status IN ('staging', 'canary', 'production')
                ORDER BY created_at DESC
                LIMIT 30
                """
            )
        ).mappings().all()
        packages = conn.execute(
            text(
                """
                SELECT package_id, model_id, target_stage, size_bytes, created_at
                FROM update_package
                ORDER BY created_at DESC
                LIMIT 30
                """
            )
        ).mappings().all()
    from ugv_mlops.annotate_io import ANNOTATE_TOOLS
    from ugv_mlops.stages import allowed_artifacts, load_policy

    # ポータル工程7用: configs/autoe2e と環境の既定 rig
    repo_root = Path(__file__).resolve().parents[2]
    autoe2e_rigs: list[dict] = []
    for p in sorted((repo_root / "configs" / "autoe2e").glob("*.yaml")):
        rel = str(p.relative_to(repo_root)).replace("\\", "/")
        label = p.name + ("（例）" if "example" in p.name else "")
        entry = {"id": rel, "label": label}
        if "carla-town01" in p.name:
            autoe2e_rigs.insert(0, entry)
        else:
            autoe2e_rigs.append(entry)
    if settings.autoe2e_rig:
        autoe2e_rigs.insert(0, {"id": settings.autoe2e_rig, "label": "AUTOE2E_RIG（.env）"})

    n_class = int(label_types.get("class") or 0)
    n_bbox = int(label_types.get("bbox") or 0)
    if n_bbox > n_class:
        suggested_task = "detection"
    elif n_class > 0:
        suggested_task = "obstacle_cls"
    elif actions > 0:
        suggested_task = "e2e"
    else:
        suggested_task = "obstacle_cls"
    policy = load_policy()
    stage_policy = {
        st: {
            "allowed_artifacts": sorted(allowed_artifacts(st, policy)),
            "max_bytes": int((policy.get("stages") or {}).get(st, {}).get("max_bytes") or 0),
        }
        for st in ("S1", "S2", "S3", "S4")
    }
    return jsonable_encoder(
        {
            "inbox": inbox,
            "missions": [dict(r) for r in missions],
            "datasets": [dict(r) for r in datasets],
            "runs": [dict(r) for r in runs],
            "models": [dict(r) for r in models],
            "packages": [dict(r) for r in packages],
            "label_types": label_types,
            "actions": actions,
            "suggested_task": suggested_task,
            "stage_policy": stage_policy,
            "annotate_tools": [
                {"id": tid, **spec} for tid, spec in ANNOTATE_TOOLS.items()
            ],
            "autoe2e_rigs": autoe2e_rigs,
            "host": _host_runtime(),
        }
    )


@app.get("/missions")
def missions() -> dict:
    from ugv_mlops.bag_pipeline import list_missions

    return {"missions": list_missions()}


@app.delete("/missions/{mission_id}")
def missions_delete(mission_id: str) -> dict:
    from ugv_mlops.catalog_admin import delete_mission

    return delete_mission(mission_id)


@app.get("/missions/{mission_id}")
def get_mission(mission_id: str) -> dict:
    from ugv_mlops.bag_pipeline import mission_detail

    detail = mission_detail(mission_id)
    if not detail["raw_exists"] and not detail["parsed_exists"]:
        raise HTTPException(404, "ミッションが見つかりません")
    return detail


@app.get("/missions/{mission_id}/autoe2e")
def mission_autoe2e(mission_id: str) -> dict:
    """工程7向け: ミッション単位の AutoE2E 切出し可否（同期・軽量）。"""
    from ugv_mlops.autoe2e_vehicle import mission_autoe2e_readiness

    got = mission_autoe2e_readiness(mission_id)
    if got is None:
        return {
            "mission_id": mission_id,
            "ready": False,
            "reasons": ["このミッションに検査可能な bag 原本がありません"],
        }
    out = dict(got)
    out["mission_id"] = mission_id
    return jsonable_encoder(out)


@app.get("/missions/{mission_id}/topics")
def mission_topics(mission_id: str) -> dict:
    from ugv_mlops.bag_pipeline import mission_topics as topics_fn

    try:
        return topics_fn(mission_id)
    except FileNotFoundError:
        raise HTTPException(404, "ミッションがありません")


@app.post("/missions/import")
def mission_import(req: MissionImportReq) -> dict:
    from ugv_mlops.bag_pipeline import import_mission

    src = Path(req.source_path.strip().strip('"'))
    if not src.exists():
        raise HTTPException(400, f"パスが見つかりません: {src}")
    return import_mission(src, req.mission_id or None)


@app.post("/missions/{mission_id}/parse")
def mission_parse(mission_id: str) -> dict:
    JOBS_ENQUEUED.labels("bag_parse").inc()
    return {"job_id": enqueue("bag_parse", {"mission_id": mission_id})}


@app.post("/missions/{mission_id}/track")
def mission_track(mission_id: str) -> dict:
    JOBS_ENQUEUED.labels("bag_track").inc()
    return {"job_id": enqueue("bag_track", {"mission_id": mission_id})}


@app.post("/missions/{mission_id}/store")
def mission_store(mission_id: str, push: bool = True) -> dict:
    JOBS_ENQUEUED.labels("bag_store").inc()
    return {"job_id": enqueue("bag_store", {"mission_id": mission_id, "push": push})}


@app.post("/lakefs/publish")
def lakefs_publish(req: LakeFsPublishReq) -> dict:
    if not req.mission_id and not (req.dataset_version_id and req.object_uri):
        raise HTTPException(400, "mission_id か dataset_version_id+object_uri が必要です")
    JOBS_ENQUEUED.labels("lakefs_publish").inc()
    return {"job_id": enqueue("lakefs_publish", req.model_dump())}


@app.get("/annotate")
def annotate_status() -> dict:
    from ugv_mlops.annotate_io import status as annotate_status_fn

    return annotate_status_fn()


@app.post("/annotate/init")
def annotate_init(req: AnnotateInitReq) -> dict:
    JOBS_ENQUEUED.labels("annotate_init").inc()
    return {"job_id": enqueue("annotate_init", req.model_dump())}


@app.post("/annotate/import-masks")
def annotate_import(req: AnnotateImportReq) -> dict:
    JOBS_ENQUEUED.labels("annotate_import_masks").inc()
    return {"job_id": enqueue("annotate_import_masks", req.model_dump())}


@app.post("/annotate/import-jsonl")
def annotate_import_jsonl(req: AnnotateJsonlReq) -> dict:
    JOBS_ENQUEUED.labels("annotate_import_jsonl").inc()
    return {"job_id": enqueue("annotate_import_jsonl", req.model_dump())}


@app.get("/carla/status")
def carla_status() -> dict:
    from ugv_mlops.carla_bridge import status

    return jsonable_encoder(status())


@app.get("/autoe2e/status")
def autoe2e_status() -> dict:
    """AutoE2E（Autoware_e2e）連携の前提チェック。"""
    from ugv_mlops.autoe2e import readiness

    return jsonable_encoder(readiness())


@app.get("/carla/bags")
def carla_bags() -> dict:
    from ugv_mlops.carla_bridge import list_bags

    return jsonable_encoder(list_bags())


@app.get("/carla/record-hint")
def carla_record_hint(out_name: str = "mine_001") -> dict:
    from ugv_mlops.carla_bridge import record_command_hint

    return jsonable_encoder(record_command_hint(out_name))


@app.post("/carla/launch")
def carla_launch(req: CarlaLaunchReq) -> dict:
    """CARLA server / mining_sim を起動（compose 外・host agent / host job）。"""
    from ugv_mlops.carla_launch import in_container, launch, write_host_request

    payload = {
        "components": req.components or ["server"],
        "dry_run": req.dry_run,
        "wait_ready_sec": req.wait_ready_sec,
    }
    if req.sync and not in_container():
        return jsonable_encoder(launch(**payload))
    if req.dry_run and not in_container():
        return jsonable_encoder(launch(**payload))
    # 共有ボリュームへ依頼（carla-host-agent.ps1 が拾う）+ host job
    req_info = write_host_request("launch", payload["components"])
    JOBS_ENQUEUED.labels("carla_launch").inc()
    return {
        "job_id": enqueue("carla_launch", payload),
        "runner": "host",
        "request": req_info,
        "hint": (
            "ホストで scripts/carla-host-agent.ps1（または MLOPS_gpu_worker）を動かしてください。"
            "ポータルは TCP :2000 の応答を待ちます。"
        ),
    }


@app.post("/carla/stop")
def carla_stop(req: CarlaStopReq) -> dict:
    from ugv_mlops.carla_launch import in_container, stop, write_host_request

    payload = {"components": req.components}
    if req.sync and not in_container():
        return jsonable_encoder(stop(req.components))
    req_info = write_host_request("stop", req.components)
    JOBS_ENQUEUED.labels("carla_stop").inc()
    return {
        "job_id": enqueue("carla_stop", payload),
        "runner": "host",
        "request": req_info,
        "hint": "ホスト agent / host worker が stop を実行します",
    }


@app.post("/carla/import")
def carla_import(req: CarlaImportReq) -> dict:
    JOBS_ENQUEUED.labels("carla_import").inc()
    return {"job_id": enqueue("carla_import", req.model_dump())}


@app.post("/pipeline/sim-generate")
def pipeline_sim_generate(req: SimGenerateAckReq) -> dict:
    action = (req.action or "ack").strip().lower()
    if action == "import":
        if not req.source:
            raise HTTPException(400, "action=import には source（bag パス）が必要です")
        JOBS_ENQUEUED.labels("carla_import").inc()
        return {
            "job_id": enqueue(
                "carla_import",
                {"source": req.source, "mission_id": req.mission_id, "note": req.note},
            )
        }
    JOBS_ENQUEUED.labels("sim_generate_ack").inc()
    return {"job_id": enqueue("sim_generate_ack", req.model_dump())}


@app.post("/data-qa")
def data_qa(req: DataQaReq) -> dict:
    JOBS_ENQUEUED.labels("data_qa").inc()
    return {"job_id": enqueue("data_qa", req.model_dump())}


@app.post("/label-review")
def label_review(req: LabelReviewReq) -> dict:
    JOBS_ENQUEUED.labels("label_review").inc()
    return {"job_id": enqueue("label_review", req.model_dump())}


@app.post("/models/export")
def models_export(req: LightenReq) -> dict:
    JOBS_ENQUEUED.labels("lighten").inc()
    return {"job_id": enqueue("lighten", req.model_dump())}


@app.post("/ingest")
def ingest(req: IngestReq) -> dict:
    if not Path(req.path).exists():
        raise HTTPException(400, f"path not found: {req.path}")
    JOBS_ENQUEUED.labels("ingest").inc()
    return {"job_id": enqueue("ingest", req.model_dump())}


@app.get("/datasets/eligible")
def datasets_eligible(
    task: str = "obstacle_cls",
    mission_id: str | None = None,
    limit: int = 400,
) -> dict:
    """データセット生成用: Catalog 登録済みでタスクに使えるミッション／サンプル一覧。"""
    from ugv_mlops.dataset import list_eligible_sources

    return jsonable_encoder(list_eligible_sources(task=task, mission_id=mission_id, limit=limit))


@app.post("/datasets/build")
def build(req: DatasetReq) -> dict:
    JOBS_ENQUEUED.labels("build_dataset").inc()
    return {"job_id": enqueue("build_dataset", req.model_dump())}


@app.post("/train")
def train(req: TrainReq) -> dict:
    JOBS_ENQUEUED.labels("train").inc()
    return {"job_id": enqueue("train", req.model_dump())}


@app.post("/gate")
def gate(req: GateReq) -> dict:
    from ugv_mlops.stages import assert_gate_target

    # ジョブを積む前に弾く（未定義ゲート・smoke での production 昇格など）
    try:
        assert_gate_target(req.gate_name, req.target_status)
    except ValueError as exc:
        raise HTTPException(400, str(exc))
    JOBS_ENQUEUED.labels("gate").inc()
    return {"job_id": enqueue("gate", req.model_dump())}


@app.post("/sim-eval")
def sim_eval(req: SimEvalReq) -> dict:
    """学習済み run を CARLA 上で評価（工程9の閉ループ側）。host worker 必須。"""
    JOBS_ENQUEUED.labels("sim_eval").inc()
    return {"job_id": enqueue("sim_eval", req.model_dump()), "runner": "host"}


@app.get("/packages")
def list_packages() -> list[dict]:
    with connect() as conn:
        rows = conn.execute(
            text(
                """
                SELECT package_id, model_id, target_stage, size_bytes, created_at
                FROM update_package
                ORDER BY created_at DESC
                LIMIT 50
                """
            )
        ).mappings().all()
    return [dict(r) for r in rows]


@app.get("/sync")
def list_sync(limit: int = 80) -> dict:
    """UGV 配送（同期）の一覧。ダッシュボード KPI からの確認用。"""
    limit = max(1, min(int(limit or 80), 200))
    with connect() as conn:
        rows = conn.execute(
            text(
                """
                SELECT st.tx_id, st.package_id, st.vehicle_id, st.status,
                       st.bytes_sent, st.created_at, st.updated_at,
                       p.model_id, p.target_stage, p.size_bytes,
                       m.name AS model_name, m.status AS model_status
                FROM sync_transaction st
                LEFT JOIN update_package p ON p.package_id = st.package_id
                LEFT JOIN model_version m ON m.model_id = p.model_id
                ORDER BY st.updated_at DESC NULLS LAST, st.created_at DESC
                LIMIT :n
                """
            ),
            {"n": limit},
        ).mappings().all()
        counts = conn.execute(
            text("SELECT status, count(*)::int AS n FROM sync_transaction GROUP BY status")
        ).mappings().all()
    by_status = {str(r["status"]): int(r["n"]) for r in counts}
    return jsonable_encoder(
        {
            "items": [dict(r) for r in rows],
            "counts": {
                "acked": int(by_status.get("acked", 0)),
                "pending": int(by_status.get("pending", 0)),
                "sending": int(by_status.get("sending", 0)),
                "partial": int(by_status.get("partial", 0)),
                "failed": int(by_status.get("failed", 0)),
                "total": sum(by_status.values()),
            },
        }
    )


@app.post("/packages")
def packages(req: PackageReq) -> dict:
    JOBS_ENQUEUED.labels("package").inc()
    return {"job_id": enqueue("package", req.model_dump())}


@app.post("/sync")
def sync(req: SyncReq) -> dict:
    from ugv_mlops.sync import enqueue_sync

    return enqueue_sync(req.package_id, req.vehicle_id)


@app.post("/sync/{tx_id}/chunk")
def sync_chunk(tx_id: str, max_bytes: int = 8 * 1024 * 1024) -> dict:
    from ugv_mlops.sync import MAX_CHUNK_BYTES, send_chunk

    capped = max(1, min(int(max_bytes), MAX_CHUNK_BYTES))
    return send_chunk(tx_id, capped)


@app.delete("/sync/{tx_id}")
def sync_delete(tx_id: str) -> dict:
    from ugv_mlops.catalog_admin import delete_sync

    return delete_sync(tx_id)


@app.post("/demo")
def demo() -> dict:
    JOBS_ENQUEUED.labels("demo").inc()
    return {"job_id": enqueue("demo", {})}


@app.post("/demo-e2e")
def demo_e2e() -> dict:
    JOBS_ENQUEUED.labels("demo_e2e").inc()
    return {"job_id": enqueue("demo_e2e", {})}


@app.post("/demo-yolox")
def demo_yolox() -> dict:
    JOBS_ENQUEUED.labels("demo_yolox").inc()
    return {"job_id": enqueue("demo_yolox", {})}


@app.post("/demo-rosbag")
def demo_rosbag() -> dict:
    JOBS_ENQUEUED.labels("demo_rosbag").inc()
    return {"job_id": enqueue("demo_rosbag", {})}
