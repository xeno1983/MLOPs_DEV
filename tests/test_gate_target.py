"""ゲート名と昇格先 status の組をポリシーで縛る検査（DB 不要）。"""
from __future__ import annotations

from pathlib import Path

import pytest

from ugv_mlops.stages import assert_gate_target, load_policy

POLICY = load_policy(str(Path(__file__).resolve().parents[1] / "configs" / "artifact_policy.yaml"))


@pytest.mark.parametrize(
    "gate,target",
    [
        ("smoke", "staging"),  # ポータル・demo・workflow_audit が使う組
        ("staging", "staging"),
        ("production", "production"),
        ("production", "canary"),
        ("production", "staging"),
    ],
)
def test_allowed_pairs(gate: str, target: str) -> None:
    assert_gate_target(gate, target, POLICY)


@pytest.mark.parametrize(
    "gate,target",
    [
        ("smoke", "production"),  # 緩い閾値で本番昇格
        ("smoke", "canary"),
        ("staging", "production"),
        ("staging", "canary"),
        ("production", "retired"),
        ("production", "rejected"),
        ("smoke", ""),
    ],
)
def test_rejected_pairs(gate: str, target: str) -> None:
    with pytest.raises(ValueError, match="昇格できません"):
        assert_gate_target(gate, target, POLICY)


@pytest.mark.parametrize("gate", ["", "prod", "Staging", "none"])
def test_unknown_gate_is_rejected(gate: str) -> None:
    # 未定義ゲートは閾値が空になり何でも合格してしまうので、名前の時点で止める
    with pytest.raises(ValueError, match="未定義"):
        assert_gate_target(gate, "staging", POLICY)


def test_gate_without_allow_list_is_closed() -> None:
    policy = {"gates": {"legacy": {"min_accuracy": 0.9}}}
    with pytest.raises(ValueError, match="昇格できません"):
        assert_gate_target("legacy", "staging", policy)


def test_every_gate_in_policy_declares_targets() -> None:
    valid = {"staging", "canary", "production"}
    for name, cfg in POLICY["gates"].items():
        targets = cfg.get("allowed_target_status")
        assert targets, f"gate {name} has no allowed_target_status"
        assert set(targets) <= valid, f"gate {name}: {targets}"


def test_evaluate_and_promote_refuses_before_touching_db(monkeypatch: pytest.MonkeyPatch) -> None:
    try:
        from ugv_mlops import gate
    except ImportError as exc:  # ホスト python に cryptography が無い場合
        pytest.skip(f"ugv_mlops.gate を import できません: {exc}")

    def no_db():
        raise AssertionError("DB must not be opened for a refused gate/target pair")

    monkeypatch.setattr(gate, "connect", no_db)
    monkeypatch.setattr(gate, "assert_gate_target", lambda g, t: assert_gate_target(g, t, POLICY))
    with pytest.raises(ValueError, match="昇格できません"):
        gate.evaluate_and_promote("run-x", gate_name="smoke", target_status="production")
    with pytest.raises(ValueError, match="未定義"):
        gate.evaluate_and_promote("run-x", gate_name="nope", target_status="staging")
