"""Catalog delete helpers for portal admin (metadata + best-effort object cleanup)."""

from __future__ import annotations

import shutil
from pathlib import Path

from fastapi import HTTPException
from sqlalchemy import bindparam, text

from ugv_mlops.db import audit, connect
from ugv_mlops.settings import settings
from ugv_mlops.storage import try_remove_uri


def _delete_where_in(conn, table_sql: str, column: str, ids: list[str]) -> None:
    if not ids:
        return
    stmt = text(f"DELETE FROM {table_sql} WHERE {column} IN :ids").bindparams(
        bindparam("ids", expanding=True)
    )
    conn.execute(stmt, {"ids": ids})


def _try_rm_tree(path: Path) -> bool:
    if not path.exists():
        return False
    try:
        shutil.rmtree(path)
        return True
    except OSError:
        return False


def delete_sample(sample_id: str) -> dict:
    with connect() as conn:
        row = conn.execute(
            text("SELECT sample_id, object_uri, mission_id FROM learning_sample WHERE sample_id = :id"),
            {"id": sample_id},
        ).mappings().first()
        if not row:
            raise HTTPException(404, "sample not found")
        # Detach from datasets before delete (FK without CASCADE on sample side).
        conn.execute(text("DELETE FROM dataset_item WHERE sample_id = :id"), {"id": sample_id})
        conn.execute(text("DELETE FROM learning_sample WHERE sample_id = :id"), {"id": sample_id})
        audit(conn, "delete", "learning_sample", sample_id, {"mission_id": row.get("mission_id")})
    removed = try_remove_uri(row.get("object_uri"))
    return {"ok": True, "sample_id": sample_id, "object_removed": removed}


def delete_mission(mission_id: str) -> dict:
    with connect() as conn:
        exists = conn.execute(
            text("SELECT mission_id FROM mission WHERE mission_id = :id"),
            {"id": mission_id},
        ).first()
        if not exists:
            raise HTTPException(404, "mission not found")
        samples = conn.execute(
            text("SELECT sample_id, object_uri FROM learning_sample WHERE mission_id = :id"),
            {"id": mission_id},
        ).mappings().all()
        sample_ids = [r["sample_id"] for r in samples]
        if sample_ids:
            _delete_where_in(conn, "dataset_item", "sample_id", sample_ids)
            conn.execute(
                text("DELETE FROM learning_sample WHERE mission_id = :id"),
                {"id": mission_id},
            )
        conn.execute(text("DELETE FROM ingest_session WHERE mission_id = :id"), {"id": mission_id})
        conn.execute(text("DELETE FROM mission WHERE mission_id = :id"), {"id": mission_id})
        audit(conn, "delete", "mission", mission_id, {"samples": len(sample_ids)})

    objects_removed = sum(1 for r in samples if try_remove_uri(r.get("object_uri")))
    disk = {
        "inbox": _try_rm_tree(settings.inbox_path / mission_id),
        "raw": _try_rm_tree(Path("data/dvc/raw/missions") / mission_id),
    }
    return {
        "ok": True,
        "mission_id": mission_id,
        "samples_deleted": len(sample_ids),
        "objects_removed": objects_removed,
        "disk": disk,
    }


def delete_dataset_version(dataset_version_id: str) -> dict:
    with connect() as conn:
        row = conn.execute(
            text(
                """
                SELECT dataset_version_id, dataset_id, object_uri, version
                FROM dataset_version WHERE dataset_version_id = :id
                """
            ),
            {"id": dataset_version_id},
        ).mappings().first()
        if not row:
            raise HTTPException(404, "dataset version not found")
        conn.execute(
            text("UPDATE training_run SET dataset_version_id = NULL WHERE dataset_version_id = :id"),
            {"id": dataset_version_id},
        )
        conn.execute(
            text("DELETE FROM dataset_version WHERE dataset_version_id = :id"),
            {"id": dataset_version_id},
        )
        remaining = conn.execute(
            text("SELECT count(*) FROM dataset_version WHERE dataset_id = :d"),
            {"d": row["dataset_id"]},
        ).scalar_one()
        dataset_deleted = False
        if int(remaining or 0) == 0:
            conn.execute(text("DELETE FROM dataset WHERE dataset_id = :d"), {"d": row["dataset_id"]})
            dataset_deleted = True
        audit(
            conn,
            "delete",
            "dataset_version",
            dataset_version_id,
            {"dataset_id": row["dataset_id"], "dataset_deleted": dataset_deleted},
        )
    removed = try_remove_uri(row.get("object_uri"))
    return {
        "ok": True,
        "dataset_version_id": dataset_version_id,
        "dataset_id": row["dataset_id"],
        "dataset_deleted": dataset_deleted,
        "object_removed": removed,
    }


def delete_dataset(dataset_id: str) -> dict:
    with connect() as conn:
        versions = conn.execute(
            text(
                """
                SELECT dataset_version_id, object_uri
                FROM dataset_version WHERE dataset_id = :d
                """
            ),
            {"d": dataset_id},
        ).mappings().all()
        if not versions:
            exists = conn.execute(
                text("SELECT dataset_id FROM dataset WHERE dataset_id = :d"),
                {"d": dataset_id},
            ).first()
            if not exists:
                raise HTTPException(404, "dataset not found")
        version_ids = [v["dataset_version_id"] for v in versions]
        if version_ids:
            stmt = text(
                "UPDATE training_run SET dataset_version_id = NULL WHERE dataset_version_id IN :ids"
            ).bindparams(bindparam("ids", expanding=True))
            conn.execute(stmt, {"ids": version_ids})
            conn.execute(
                text("DELETE FROM dataset_version WHERE dataset_id = :d"),
                {"d": dataset_id},
            )
        conn.execute(text("DELETE FROM dataset WHERE dataset_id = :d"), {"d": dataset_id})
        audit(conn, "delete", "dataset", dataset_id, {"versions": len(version_ids)})
    objects_removed = sum(1 for v in versions if try_remove_uri(v.get("object_uri")))
    return {
        "ok": True,
        "dataset_id": dataset_id,
        "versions_deleted": len(version_ids),
        "objects_removed": objects_removed,
    }


def delete_model(model_id: str) -> dict:
    with connect() as conn:
        row = conn.execute(
            text("SELECT model_id, artifact_uri FROM model_version WHERE model_id = :id"),
            {"id": model_id},
        ).mappings().first()
        if not row:
            raise HTTPException(404, "model not found")
        packages = conn.execute(
            text("SELECT package_id, object_uri FROM update_package WHERE model_id = :id"),
            {"id": model_id},
        ).mappings().all()
        package_ids = [p["package_id"] for p in packages]
        if package_ids:
            _delete_where_in(conn, "sync_transaction", "package_id", package_ids)
            stmt = text(
                "UPDATE model_issue SET package_id = NULL WHERE package_id IN :ids"
            ).bindparams(bindparam("ids", expanding=True))
            conn.execute(stmt, {"ids": package_ids})
            conn.execute(
                text("DELETE FROM update_package WHERE model_id = :id"),
                {"id": model_id},
            )
        # Issues reference model_id without CASCADE.
        issue_ids = [
            r[0]
            for r in conn.execute(
                text("SELECT issue_id FROM model_issue WHERE model_id = :id"),
                {"id": model_id},
            ).all()
        ]
        if issue_ids:
            _delete_where_in(conn, "model_issue_event", "issue_id", issue_ids)
            conn.execute(text("DELETE FROM model_issue WHERE model_id = :id"), {"id": model_id})
        conn.execute(text("DELETE FROM promotion_event WHERE model_id = :id"), {"id": model_id})
        conn.execute(text("DELETE FROM model_version WHERE model_id = :id"), {"id": model_id})
        audit(conn, "delete", "model_version", model_id, {"packages": len(package_ids), "issues": len(issue_ids)})

    removed = try_remove_uri(row.get("artifact_uri"))
    pkg_removed = sum(1 for p in packages if try_remove_uri(p.get("object_uri")))
    return {
        "ok": True,
        "model_id": model_id,
        "packages_deleted": len(package_ids),
        "issues_deleted": len(issue_ids),
        "object_removed": removed,
        "package_objects_removed": pkg_removed,
    }


def delete_job(job_id: str) -> dict:
    with connect() as conn:
        row = conn.execute(
            text("SELECT job_id, status, kind FROM job WHERE job_id = :id"),
            {"id": job_id},
        ).mappings().first()
        if not row:
            raise HTTPException(404, "job not found")
        if row["status"] in ("queued", "running"):
            raise HTTPException(409, "実行中 / 待機中のジョブは削除できません")
        conn.execute(text("DELETE FROM job WHERE job_id = :id"), {"id": job_id})
        audit(conn, "delete", "job", job_id, {"kind": row["kind"], "status": row["status"]})
    return {"ok": True, "job_id": job_id}


def delete_sync(tx_id: str) -> dict:
    with connect() as conn:
        row = conn.execute(
            text("SELECT tx_id, status FROM sync_transaction WHERE tx_id = :id"),
            {"id": tx_id},
        ).mappings().first()
        if not row:
            raise HTTPException(404, "sync transaction not found")
        if row["status"] in ("pending", "sending", "partial"):
            raise HTTPException(409, "進行中の配送は削除できません")
        conn.execute(text("DELETE FROM sync_transaction WHERE tx_id = :id"), {"id": tx_id})
        audit(conn, "delete", "sync_transaction", tx_id, {"status": row["status"]})
    return {"ok": True, "tx_id": tx_id}
