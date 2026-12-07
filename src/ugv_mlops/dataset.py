from __future__ import annotations

import json
import shutil
from collections import Counter
from pathlib import Path

from sqlalchemy import text

from ugv_mlops import storage
from ugv_mlops.db import audit, connect
from ugv_mlops.hashing import sha256_file
from ugv_mlops.settings import settings
from ugv_mlops.storage import parse_s3_uri


def next_version(dataset_id: str) -> int:
    with connect() as conn:
        current = conn.execute(
            text("SELECT COALESCE(MAX(version), 0) FROM dataset_version WHERE dataset_id = :d"),
            {"d": dataset_id},
        ).scalar_one()
    return int(current) + 1


def _normalize_ids(values: list[str] | None, single: str | None = None) -> list[str]:
    out: list[str] = []
    seen: set[str] = set()
    for raw in list(values or []) + ([single] if single else []):
        v = str(raw or "").strip()
        if not v or v in seen:
            continue
        seen.add(v)
        out.append(v)
    return out


def _sql_in(column: str, values: list[str], prefix: str) -> tuple[str, dict]:
    if not values:
        return "", {}
    params = {f"{prefix}{i}": v for i, v in enumerate(values)}
    keys = ", ".join(f":{prefix}{i}" for i in range(len(values)))
    return f" AND {column} IN ({keys})", params


def _scope_clause(
    sample_ids: list[str],
    mission_ids: list[str],
    *,
    sample_col: str = "s.sample_id",
    mission_col: str = "s.mission_id",
    sample_prefix: str = "sid",
    mission_prefix: str = "mid",
) -> tuple[str, dict]:
    """Whole missions and explicit samples are both included.

    sample_ids must not replace mission_ids. A checked version is the whole
    mission; sample_ids are only the files picked inside other versions.
    """
    parts: list[str] = []
    params: dict = {}
    if mission_ids:
        clause, extra = _sql_in(mission_col, mission_ids, mission_prefix)
        parts.append(clause[5:])
        params.update(extra)
    if sample_ids:
        clause, extra = _sql_in(sample_col, sample_ids, sample_prefix)
        parts.append(clause[5:])
        params.update(extra)
    if not parts:
        return "", params
    if len(parts) == 1:
        return " AND " + parts[0], params
    return " AND (" + " OR ".join(parts) + ")", params


def _cap_per_mission(inner_sql: str) -> str:
    """Keep up to :lim files on every mission. A single global LIMIT fills the
    first missions and leaves later ready missions with an empty file list.
    """
    return f"""
        SELECT capped.sample_id, capped.mission_id, capped.modality, capped.object_uri,
               capped.ts, capped.meta_json, capped.label_type, capped.label
        FROM (
            SELECT base.*,
                   ROW_NUMBER() OVER (
                       PARTITION BY base.mission_id
                       ORDER BY base.ts NULLS LAST, base.sample_id
                   ) AS _rn
            FROM (
                {inner_sql}
            ) AS base
        ) AS capped
        WHERE capped._rn <= :lim
    """


def list_eligible_sources(
    task: str = "obstacle_cls",
    mission_id: str | None = None,
    limit: int = 400,
) -> dict:
    """Catalog 登録済みデータのうち、指定タスクでデータセットに使えるもの。

    limit はミッションごとのファイル一覧上限。全体の先頭 N 件で切らない。
    """
    limit = max(1, min(int(limit or 400), 2000))
    task_key = (task or "obstacle_cls").strip().lower()
    mission_ids = _normalize_ids(None, mission_id)

    with connect() as conn:
        missions = conn.execute(
            text(
                """
                SELECT m.mission_id,
                       count(s.sample_id)::int AS samples,
                       count(s.sample_id) FILTER (WHERE starts_with(s.modality, 'camera'))::int AS cameras,
                       count(s.sample_id) FILTER (WHERE s.modality IN ('action', 'cmd_vel'))::int AS actions,
                       count(DISTINCT a.sample_id)::int AS labeled,
                       count(DISTINCT a.sample_id) FILTER (WHERE a.label_type = 'class')::int AS labeled_class,
                       count(DISTINCT a.sample_id) FILTER (WHERE a.label_type = 'bbox')::int AS labeled_bbox
                FROM mission m
                LEFT JOIN learning_sample s ON s.mission_id = m.mission_id
                LEFT JOIN annotation a ON a.sample_id = s.sample_id
                GROUP BY m.mission_id, m.created_at
                HAVING count(s.sample_id) > 0
                ORDER BY m.created_at DESC
                LIMIT 80
                """
            )
        ).mappings().all()

        sample_filter, sample_params = _sql_in("s.mission_id", mission_ids, "mid")
        if task_key in {"detection", "yolox", "yolox_nano"}:
            sample_sql = f"""
                SELECT DISTINCT ON (s.sample_id)
                       s.sample_id, s.mission_id, s.modality, s.object_uri, s.ts, s.meta_json,
                       'bbox' AS label_type,
                       COALESCE(a.label_json->>'class', a.label_json->'boxes'->0->>'class') AS label
                FROM learning_sample s
                JOIN annotation a ON a.sample_id = s.sample_id
                WHERE a.label_type = 'bbox'
                  AND s.modality LIKE 'camera%'
                  AND (s.declassified = TRUE OR s.classification = 'UNCLASSIFIED')
                  {sample_filter}
                ORDER BY s.sample_id, a.ts DESC, a.annotation_id DESC
            """
        elif task_key in {"e2e", "e2e_sequence", "end_to_end"}:
            sample_sql = f"""
                SELECT s.sample_id, s.mission_id, s.modality, s.object_uri, s.ts, s.meta_json,
                       NULL::text AS label_type, NULL::text AS label
                FROM learning_sample s
                WHERE s.modality LIKE 'camera%'
                  AND (s.declassified = TRUE OR s.classification = 'UNCLASSIFIED')
                  AND s.mission_id IN (
                    SELECT mission_id FROM learning_sample
                    WHERE modality IN ('action', 'cmd_vel')
                  )
                  {sample_filter}
                ORDER BY s.ts NULLS LAST, s.sample_id
            """
        elif task_key in {"autoe2e", "auto_e2e", "autoe2e_finetune"}:
            # シーン切出しは bag 単位。候補はミッション一覧のみ。
            sample_sql = None
        else:
            sample_sql = f"""
                SELECT DISTINCT ON (s.sample_id)
                       s.sample_id, s.mission_id, s.modality, s.object_uri, s.ts, s.meta_json,
                       'class' AS label_type,
                       a.label_json->>'class' AS label
                FROM learning_sample s
                JOIN annotation a ON a.sample_id = s.sample_id
                WHERE a.label_type = 'class'
                  AND (s.declassified = TRUE OR s.classification = 'UNCLASSIFIED')
                  {sample_filter}
                ORDER BY s.sample_id, a.ts DESC, a.annotation_id DESC
            """

        samples = []
        if sample_sql:
            samples = (
                conn.execute(
                    text(_cap_per_mission(sample_sql)),
                    {**sample_params, "lim": limit},
                ).mappings().all()
            )

    files_by_mission: dict[str, list[dict]] = {}
    flat_samples: list[dict] = []
    for row in samples:
        raw = dict(row)
        mid = str(raw.get("mission_id") or "")
        relpath = _sample_relpath(raw)
        rec = {
            "sample_id": raw.get("sample_id"),
            "mission_id": mid,
            "modality": raw.get("modality"),
            "object_uri": raw.get("object_uri"),
            "ts": raw.get("ts"),
            "label_type": raw.get("label_type"),
            "label": raw.get("label"),
            "relpath": relpath,
            "filename": Path(relpath).name if relpath else str(raw.get("sample_id") or ""),
        }
        files_by_mission.setdefault(mid, []).append(rec)
        flat_samples.append(rec)

    mission_rows = []
    versions: list[dict] = []
    for m in missions:
        mid = str(m["mission_id"])
        labeled_class = int(m["labeled_class"] or 0)
        labeled_bbox = int(m["labeled_bbox"] or 0)
        actions = int(m["actions"] or 0)
        cameras = int(m["cameras"] or 0)
        samples_n = int(m["samples"] or 0)
        if task_key in {"detection", "yolox", "yolox_nano"}:
            eligible_n = labeled_bbox
            ready = labeled_bbox > 0
            reason = "bbox ラベルあり" if ready else "bbox ラベルがありません"
        elif task_key in {"e2e", "e2e_sequence", "end_to_end"}:
            eligible_n = cameras if actions > 0 else 0
            ready = cameras > 0 and actions > 0
            reason = "カメラ＋操作系列あり" if ready else "カメラまたは cmd_vel が不足"
        elif task_key in {"autoe2e", "auto_e2e", "autoe2e_finetune"}:
            eligible_n = samples_n
            ready = samples_n > 0
            reason = "取込済み（bag 切出し）" if ready else "サンプルなし"
        else:
            eligible_n = labeled_class
            ready = labeled_class > 0
            reason = "class ラベルあり" if ready else "class ラベルがありません"
        mission_rec = {
            "mission_id": mid,
            "samples": samples_n,
            "cameras": cameras,
            "actions": actions,
            "labeled": int(m["labeled"] or 0),
            "labeled_class": labeled_class,
            "labeled_bbox": labeled_bbox,
            "eligible": eligible_n,
            "ready": ready,
            "reason": reason,
        }
        mission_rows.append(mission_rec)
        version_files = files_by_mission.get(mid, [])
        # ファイル一覧は ready な版を優先。autoe2e は bag 単位なので files 空で版だけ出す。
        # eligible は DB 上の件数。一覧はミッションごとの上限で切ることがある。
        if ready or version_files:
            versions.append(
                {
                    "version_id": mid,
                    "mission_id": mid,
                    "label": mid,
                    "ready": ready,
                    "reason": reason,
                    "eligible": eligible_n,
                    "files_truncated": eligible_n > len(version_files),
                    "samples": samples_n,
                    "files": version_files,
                }
            )

    return {
        "task": task_key,
        "missions": mission_rows,
        "samples": flat_samples,
        "versions": versions,
        "n_missions": len(mission_rows),
        "n_ready": sum(1 for m in mission_rows if m["ready"]),
        "n_samples": len(flat_samples),
        "n_versions": len(versions),
    }


def _sample_relpath(row: dict) -> str:
    meta = row.get("meta_json")
    if isinstance(meta, str):
        try:
            meta = json.loads(meta)
        except json.JSONDecodeError:
            meta = None
    if isinstance(meta, dict):
        rel = str(meta.get("relpath") or "").strip()
        if rel:
            return rel.replace("\\", "/")
    uri = str(row.get("object_uri") or "")
    if uri.startswith("s3://"):
        # s3://bucket/mission/… → mission 以降
        parts = uri.split("/", 3)
        path = parts[3] if len(parts) > 3 else uri
        mid = str(row.get("mission_id") or "")
        if mid and path.startswith(f"{mid}/"):
            return path[len(mid) + 1 :]
        return path
    return str(row.get("sample_id") or "")


def build_dataset(
    dataset_id: str,
    name: str,
    task: str = "obstacle_cls",
    format_name: str = "imagefolder",
    train_ratio: float = 0.7,
    val_ratio: float = 0.15,
    mission_id: str | None = None,
    mission_ids: list[str] | None = None,
    sample_ids: list[str] | None = None,
    *,
    autoe2e_rig: str | None = None,
    prepare_pose: bool = True,
) -> dict:
    """Build a versioned dataset. task=obstacle_cls uses labels; task=e2e aligns bag sensors."""
    selected_missions = _normalize_ids(mission_ids, mission_id)
    selected_samples = _normalize_ids(sample_ids)
    primary_mission = selected_missions[0] if selected_missions else None

    if task in {"e2e", "e2e_sequence", "end_to_end"}:
        from ugv_mlops.e2e import build_e2e_dataset

        return build_e2e_dataset(
            dataset_id,
            name,
            train_ratio,
            val_ratio,
            mission_id=primary_mission,
            mission_ids=selected_missions or None,
            sample_ids=selected_samples or None,
        )
    if task in {"autoe2e", "auto_e2e", "autoe2e_finetune"}:
        from ugv_mlops.autoe2e import build_autoe2e_dataset

        if not primary_mission:
            raise RuntimeError("autoe2e には登録ミッションの選択が必要です")
        return build_autoe2e_dataset(
            dataset_id,
            name,
            mission_id=primary_mission,
            rig_override=autoe2e_rig,
            prepare_pose=prepare_pose,
        )
    if task in {"detection", "yolox", "yolox_nano"}:
        from ugv_mlops.detect_dataset import build_detection_dataset

        return build_detection_dataset(
            dataset_id,
            name,
            train_ratio,
            val_ratio,
            mission_ids=selected_missions or None,
            sample_ids=selected_samples or None,
        )

    labelstudio_pull: dict | None = None
    try:
        from ugv_mlops.integrations import pull_labelstudio_annotations

        labelstudio_pull = pull_labelstudio_annotations()
        labelstudio_pull["ok"] = True
    except Exception as exc:  # noqa: BLE001
        labelstudio_pull = {"ok": False, "error": str(exc)}

    work = settings.work_path / "datasets" / dataset_id
    if work.exists():
        shutil.rmtree(work)
    work.mkdir(parents=True, exist_ok=True)

    with connect() as conn:
        extra_filter, params = _scope_clause(selected_samples, selected_missions)
        # 同一 sample に複数 class ラベルがあっても最新1件だけ使う
        rows = conn.execute(
            text(
                f"""
                SELECT DISTINCT ON (s.sample_id)
                       s.sample_id, s.object_uri, s.modality, a.label_json
                FROM learning_sample s
                JOIN annotation a ON a.sample_id = s.sample_id
                WHERE a.label_type = 'class'
                  AND (s.declassified = TRUE OR s.classification = 'UNCLASSIFIED')
                  {extra_filter}
                ORDER BY s.sample_id, a.ts DESC, a.annotation_id DESC
                """
            ),
            params,
        ).mappings().all()
        if not rows:
            bits: list[str] = []
            if selected_missions:
                bits.append("missions " + ", ".join(selected_missions))
            if selected_samples:
                bits.append(f"samples ({len(selected_samples)})")
            scope = f" for {' and '.join(bits)}" if bits else ""
            raise RuntimeError("no labeled unclassified samples available" + scope)

        conn.execute(
            text(
                """
                INSERT INTO dataset (dataset_id, name, task, description)
                VALUES (:id, :name, :task, :desc)
                ON CONFLICT (dataset_id) DO UPDATE
                  SET name = EXCLUDED.name, task = EXCLUDED.task
                """
            ),
            {"id": dataset_id, "name": name, "task": task, "desc": "auto-built from catalog annotations"},
        )

    version = next_version(dataset_id)
    version_id = f"{dataset_id}-v{version}"
    labeled_rows: list[tuple[dict, str]] = []
    for row in rows:
        label = row["label_json"].get("class") if isinstance(row["label_json"], dict) else None
        if label is None:
            continue
        labeled_rows.append((row, str(label)))
    # クラスごとに層化。少数サンプルでも train に全クラスが残るようにする。
    by_class: dict[str, list[dict]] = {}
    for row, label in labeled_rows:
        by_class.setdefault(label, []).append(row)
    items = []
    for label, group in by_class.items():
        for idx, row in enumerate(group):
            split = _split_stratified(idx, len(group), train_ratio, val_ratio)
            split_dir = work / split / label
            split_dir.mkdir(parents=True, exist_ok=True)
            bucket, key = parse_s3_uri(row["object_uri"])
            dest = split_dir / f"{row['sample_id']}.jpg"
            storage.get_file(bucket, key, dest)
            items.append((row["sample_id"], split, label))

    stats = {
        "n": len(items),
        "splits": dict(Counter(s for _, s, _ in items)),
        "classes": dict(Counter(c for _, _, c in items)),
        "task": task,
        "format": format_name,
    }
    meta_path = work / "dataset.json"
    meta_path.write_text(json.dumps(stats, indent=2, ensure_ascii=False), encoding="utf-8")

    archive = shutil.make_archive(str(work), "zip", root_dir=work)
    archive_path = Path(archive)
    digest = sha256_file(archive_path)
    uri = storage.put_file("datasets", f"{dataset_id}/{version_id}.zip", archive_path, "application/zip")

    with connect() as conn:
        conn.execute(
            text(
                """
                INSERT INTO dataset_version (
                    dataset_version_id, dataset_id, version, format, object_uri, sha256, stats_json
                ) VALUES (
                    :id, :ds, :ver, :fmt, :uri, :sha, CAST(:stats AS jsonb)
                )
                """
            ),
            {
                "id": version_id,
                "ds": dataset_id,
                "ver": version,
                "fmt": format_name,
                "uri": uri,
                "sha": digest,
                "stats": json.dumps(stats),
            },
        )
        for sample_id, split, _label in items:
            conn.execute(
                text(
                    """
                    INSERT INTO dataset_item (dataset_version_id, sample_id, split)
                    VALUES (:dv, :sid, :split)
                    ON CONFLICT DO NOTHING
                    """
                ),
                {"dv": version_id, "sid": sample_id, "split": split},
            )
        audit(conn, "dataset.built", "dataset_version", version_id, stats)

    result = {
        "dataset_id": dataset_id,
        "dataset_version_id": version_id,
        "version": version,
        "object_uri": uri,
        "sha256": digest,
        "stats": stats,
        "labelstudio": labelstudio_pull,
    }
    if labelstudio_pull and not labelstudio_pull.get("ok", True):
        result.setdefault("warnings", []).append(
            "Label Studio からの取込に失敗: " + str(labelstudio_pull.get("error") or "")
        )
    from ugv_mlops.integrations import attach_dataset_remotes

    result.update(attach_dataset_remotes(version_id, uri))
    return result


def _split(idx: int, n: int, train_ratio: float, val_ratio: float) -> str:
    cut_train = int(n * train_ratio)
    cut_val = int(n * (train_ratio + val_ratio))
    if idx < cut_train:
        return "train"
    if idx < cut_val:
        return "val"
    return "test"


def _split_stratified(idx: int, n_in_class: int, train_ratio: float, val_ratio: float) -> str:
    """同一クラス内での分割。1件しか無いクラスは必ず train。"""
    if n_in_class <= 1:
        return "train"
    if n_in_class == 2:
        return "train" if idx == 0 else "test"
    return _split(idx, n_in_class, train_ratio, val_ratio)
