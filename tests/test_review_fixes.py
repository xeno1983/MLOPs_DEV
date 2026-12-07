"""Checks for the dataset scope, per-mission file cap, and E2E time alignment."""
from __future__ import annotations

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "src"))

from ugv_mlops.dataset import _cap_per_mission, _scope_clause  # noqa: E402
from ugv_mlops.e2e import _nearest, _series_mission_clause  # noqa: E402


def test_scope_keeps_whole_mission_when_other_samples_are_picked():
    clause, params = _scope_clause(["samp-b"], ["mission-a"])
    assert " OR " in clause
    assert "s.mission_id IN" in clause
    assert "s.sample_id IN" in clause
    assert params["mid0"] == "mission-a"
    assert params["sid0"] == "samp-b"


def test_scope_mission_only_does_not_require_sample_ids():
    clause, _params = _scope_clause([], ["mission-a"])
    assert " OR " not in clause
    assert "s.mission_id IN" in clause
    assert "sample_id" not in clause


def test_file_list_is_capped_per_mission():
    sql = _cap_per_mission("SELECT s.sample_id, s.mission_id FROM learning_sample s")
    assert "PARTITION BY base.mission_id" in sql
    assert "capped._rn <= :lim" in sql
    assert "LIMIT :lim" not in sql


def test_nearest_does_not_pair_another_mission_at_the_same_time():
    rows = [
        {"ts": 0.0, "steer": 1.0, "mission_id": "A"},
        {"ts": 0.0, "steer": 9.0, "mission_id": "B"},
    ]
    assert _nearest(rows, 0.0, 0.25, "A")["steer"] == 1.0
    assert _nearest(rows, 0.0, 0.25, "B")["steer"] == 9.0
    assert _nearest(rows, 1.0, 0.25, "A") is None


def test_series_follow_the_mission_that_owns_a_picked_camera():
    clause, params = _series_mission_clause(["mission-a"], ["cam-b"])
    assert " OR " in clause
    assert "mission_id IN (SELECT mission_id FROM learning_sample WHERE sample_id IN" in clause
    assert params["smid0"] == "mission-a"
    assert params["ssid0"] == "cam-b"
