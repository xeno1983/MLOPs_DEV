"""host GPU worker 生存判定と CARLA host job の fail-closed。"""
from __future__ import annotations

import os
import time
from pathlib import Path

from ugv_mlops import autoe2e, jobs
from ugv_mlops.autoe2e import _host_worker_alive, host_runtime_status
from ugv_mlops.jobs import _carla_host_job, touch_host_heartbeat
from ugv_mlops.settings import settings


def test_touch_heartbeat_marks_alive(tmp_path, monkeypatch):
    monkeypatch.setattr(settings, "work_dir", str(tmp_path))
    assert _host_worker_alive(max_age_sec=5)[0] is False
    touch_host_heartbeat()
    ok, detail = _host_worker_alive(max_age_sec=5)
    assert ok is True
    assert "heartbeat OK" in detail
    st = host_runtime_status(max_age_sec=5)
    assert st["alive"] is True
    assert st["queued_host_jobs"] == 0 or isinstance(st["queued_host_jobs"], int)


def test_stale_heartbeat_is_not_alive(tmp_path, monkeypatch):
    monkeypatch.setattr(settings, "work_dir", str(tmp_path))
    hb = Path(tmp_path) / "host_worker.heartbeat"
    hb.write_text("2000-01-01T00:00:00+00:00", encoding="utf-8")
    old = time.time() - 120
    os.utime(hb, (old, old))
    ok, detail = _host_worker_alive(max_age_sec=20)
    assert ok is False
    assert "古い" in detail


def test_carla_host_job_raises_on_failed_request(tmp_path, monkeypatch):
    monkeypatch.setattr(settings, "work_dir", str(tmp_path))
    req = Path(tmp_path) / "carla" / "request.json"
    req.parent.mkdir(parents=True)
    req.write_text(
        '{"action":"launch","status":"failed","result":{"error":"boom"}}',
        encoding="utf-8",
    )
    try:
        _carla_host_job("launch", {}, fallback=lambda: {"ok": True})
        raised = False
    except RuntimeError as exc:
        raised = True
        assert "boom" in str(exc)
    assert raised


def test_carla_host_job_returns_done_without_relaunch(tmp_path, monkeypatch):
    monkeypatch.setattr(settings, "work_dir", str(tmp_path))
    req = Path(tmp_path) / "carla" / "request.json"
    req.parent.mkdir(parents=True)
    req.write_text(
        '{"action":"launch","status":"done","result":{"started":true}}',
        encoding="utf-8",
    )
    called = {"n": 0}

    def fallback():
        called["n"] += 1
        return {"ok": True, "launched": True}

    out = _carla_host_job("launch", {}, fallback=fallback)
    assert out["ok"] is True and out["via"] == "host_request"
    assert called["n"] == 0
