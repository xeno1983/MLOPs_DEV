from __future__ import annotations

from typing import Any

import yaml
from pathlib import Path

from ugv_mlops.settings import settings

# 学習ジョブの stage は S0–S4 のみ。smoke/staging/production はゲート名であり学習段ではない。
LEARNING_STAGES = frozenset({"S0", "S1", "S2", "S3", "S4"})


def load_policy(path: str | None = None) -> dict[str, Any]:
    policy_path = Path(path or settings.artifact_policy_path)
    with policy_path.open(encoding="utf-8") as fh:
        return yaml.safe_load(fh)


def assert_learning_stage(stage: str | None) -> str:
    """学習ジョブ用。gate 名（smoke 等）を stage に渡したら拒否する。"""
    if stage is None:
        s = (settings.default_learning_stage or "").strip()
    else:
        s = str(stage).strip()
    if s not in LEARNING_STAGES:
        raise ValueError(
            f"train stage は {sorted(LEARNING_STAGES)} のみです。"
            f" got {stage!r}（smoke/staging/production はゲート名であり学習段ではありません）"
        )
    return s


def allowed_artifacts(stage: str, policy: dict[str, Any] | None = None) -> set[str]:
    policy = policy or load_policy()
    stage_cfg = policy.get("stages", {}).get(stage, {})
    return set(stage_cfg.get("allowed_artifacts") or [])


def max_bytes(stage: str, policy: dict[str, Any] | None = None) -> int:
    policy = policy or load_policy()
    return int(policy.get("stages", {}).get(stage, {}).get("max_bytes") or 0)


def gate_thresholds(gate_name: str, policy: dict[str, Any] | None = None) -> dict[str, Any]:
    policy = policy or load_policy()
    return dict(policy.get("gates", {}).get(gate_name, {}))


def assert_gate_target(gate_name: str, target_status: str, policy: dict[str, Any] | None = None) -> None:
    """ゲート名と昇格先 status の組をポリシーで検査する（fail-closed）。

    未定義のゲート名は閾値が空になり何でも通ってしまうので拒否する。
    昇格先は gates.<name>.allowed_target_status に載っているものだけ。
    """
    policy = policy or load_policy()
    gates = policy.get("gates") or {}
    if gate_name not in gates:
        raise ValueError(f"gate_name {gate_name!r} は未定義です。使えるゲート: {sorted(gates)}")
    allowed = list((gates[gate_name] or {}).get("allowed_target_status") or [])
    if target_status not in allowed:
        raise ValueError(
            f"ゲート {gate_name!r} では status {target_status!r} に昇格できません。"
            f" 許可されている昇格先: {allowed}"
        )


def assert_artifact_allowed(stage: str, kind: str, size_bytes: int) -> None:
    allowed = allowed_artifacts(stage)
    if kind not in allowed:
        raise PermissionError(
            f"artifact kind '{kind}' is not allowed at stage {stage}; allowed={sorted(allowed)}"
        )
    limit = max_bytes(stage)
    if limit and size_bytes > limit:
        raise PermissionError(
            f"artifact size {size_bytes} exceeds stage {stage} limit {limit}"
        )
