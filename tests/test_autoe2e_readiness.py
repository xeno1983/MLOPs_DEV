"""AutoE2E 切出しの事前判定（bag / DB 不要。inspect_bags の結果 dict だけを使う）。"""
from __future__ import annotations

from ugv_mlops.autoe2e_vehicle import (
    AUTOE2E_MIN_SCENE_FRAMES,
    AUTOE2E_SLOTS,
    autoe2e_readiness,
    rig_extract_params,
)


def _inspection(duration_s: float, cameras: list[str], *, odom: bool = True, gnss: bool = False, extra=None) -> dict:
    topics = [
        {
            "topic": f"/carla/ego_vehicle/rgb/{slot}/image",
            "msgtype": "sensor_msgs/msg/Image",
            "kind": "image",
            "suggested_slot": slot,
        }
        for slot in cameras
    ]
    if odom:
        topics.append({"topic": "/carla/ego_vehicle/odometry", "msgtype": "nav_msgs/msg/Odometry", "kind": "odom"})
    if gnss:
        topics.append({"topic": "/gnss/fix", "msgtype": "sensor_msgs/msg/NavSatFix", "kind": "gnss"})
    topics.extend(extra or [])
    return {
        "duration_s": duration_s,
        "topics": topics,
        "summary": {"cameras": len(cameras), "pose_ready": odom, "needs_pose_synth": (not odom) and gnss},
    }


def test_min_frames_matches_autoware_extract() -> None:
    # Autoware_e2e tools/rosbag2_autoe2e/extract.py: HISTORY_FRAMES(64) + FUTURE_FRAMES(64) + 1
    assert AUTOE2E_MIN_SCENE_FRAMES == 129


def test_short_bag_is_not_ready() -> None:
    # 2026-11-21 の Town01 録画（160 tick = 7.95 秒）で scene 0 / too_short になったケース
    got = autoe2e_readiness(_inspection(7.95, list(AUTOE2E_SLOTS)))
    assert got["ready"] is False and got["too_short"] is True
    assert got["frames"] == 80 and got["min_frames"] == 129
    assert got["min_duration_s"] == 12.8 and got["max_samples"] == 0
    assert got["too_short_reason"] in got["reasons"]
    assert "7.95 秒" in got["too_short_reason"] and "12.80 秒" in got["too_short_reason"]
    assert "下げても変わりません" in got["too_short_reason"]


def test_long_six_camera_bag_is_ready() -> None:
    got = autoe2e_readiness(_inspection(60.0, list(AUTOE2E_SLOTS)))
    assert got["ready"] is True and got["reasons"] == [] and got["too_short_reason"] is None
    assert got["slots"] == sorted(AUTOE2E_SLOTS) and got["missing_slots"] == []
    assert got["pose"] == "odom"
    # 601 フレーム − (履歴 64 + 未来 64)
    assert got["frames"] == 601 and got["max_samples"] == 473


def test_boundary_is_129_frames() -> None:
    # フレーム数は floor(区間長 × rate) + 1。12.8 秒でちょうど 129 フレーム
    ok = autoe2e_readiness(_inspection(12.8, ["front"]))
    assert ok["frames"] == 129 and ok["ready"] is True and ok["max_samples"] == 1
    short = autoe2e_readiness(_inspection(12.79, ["front"]))
    assert short["frames"] == 128 and short["ready"] is False


def test_rig_min_frames_above_floor_is_binding_and_says_so() -> None:
    # draft_rig の既定 min_frames=180 だと 15 秒の bag は切れない（129 まで下げれば切れる）
    got = autoe2e_readiness(_inspection(15.0, ["front"]), min_frames=180)
    assert got["ready"] is False and got["min_frames"] == 180 and got["min_duration_s"] == 17.9
    assert "129 まで下げられます" in got["too_short_reason"]
    assert autoe2e_readiness(_inspection(15.0, ["front"]), min_frames=129)["ready"] is True


def test_rig_min_frames_below_floor_is_ignored() -> None:
    got = autoe2e_readiness(_inspection(7.95, ["front"]), min_frames=30)
    assert got["min_frames"] == 129 and got["ready"] is False


def test_rate_changes_required_duration() -> None:
    got = autoe2e_readiness(_inspection(10.0, ["front"]), rate_hz=20.0)
    assert got["min_duration_s"] == 6.4 and got["frames"] == 201 and got["ready"] is True


def test_single_camera_is_ready_with_note() -> None:
    got = autoe2e_readiness(_inspection(30.0, ["front"]))
    assert got["ready"] is True
    assert got["missing_slots"] == [s for s in AUTOE2E_SLOTS if s != "front"]
    assert any("fill_missing_slots" in n for n in got["notes"])


def test_gnss_only_pose_is_ready_with_note() -> None:
    got = autoe2e_readiness(_inspection(30.0, ["front"], odom=False, gnss=True))
    assert got["ready"] is True and got["pose"] == "gnss_synth"
    assert any("合成" in n for n in got["notes"])


def test_tf_pose_is_not_reported_as_missing() -> None:
    tf = [{"topic": "/tf", "msgtype": "tf2_msgs/msg/TFMessage", "kind": "tf"}]
    got = autoe2e_readiness(_inspection(30.0, ["front"], odom=False, extra=tf))
    assert got["ready"] is True and got["pose"] == "tf_or_pose_stamped"
    static = [{"topic": "/tf_static", "msgtype": "tf2_msgs/msg/TFMessage", "kind": "tf"}]
    assert autoe2e_readiness(_inspection(30.0, ["front"], odom=False, extra=static))["pose"] == "none"


def test_no_camera_or_no_pose_is_not_ready() -> None:
    no_cam = autoe2e_readiness(_inspection(30.0, []))
    assert no_cam["ready"] is False and any("カメラ" in r for r in no_cam["reasons"])
    no_pose = autoe2e_readiness(_inspection(30.0, ["front"], odom=False))
    assert no_pose["ready"] is False and no_pose["pose"] == "none"
    assert no_pose["too_short"] is False


def test_empty_inspection_is_not_ready() -> None:
    got = autoe2e_readiness({})
    assert got["ready"] is False and got["frames"] == 0 and got["too_short"] is True


def test_rig_extract_params(tmp_path) -> None:
    rig = tmp_path / "rig.yaml"
    rig.write_text("extract:\n  rate_hz: 5\n  min_frames: 180\n", encoding="utf-8")
    assert rig_extract_params(rig) == (5.0, 180)
    rig.write_text("extract:\n  rate_hz: 10\n  min_frames: 30\n", encoding="utf-8")
    assert rig_extract_params(rig) == (10.0, 129)
    rig.write_text("cameras: {}\n", encoding="utf-8")
    assert rig_extract_params(rig) == (10.0, 129)
    assert rig_extract_params(tmp_path / "missing.yaml") == (10.0, 129)
