"""CARLA 録画スクリプトのカメラ配置と、AutoE2E 切出し用 rig の一致を検査する（CARLA / DB 不要）。

録画側（scripts/carla_offroad_collect.py の CAMERA_SPECS）は CARLA の左手系
（+y が右、yaw は時計回りが正）。rig は ROS の base_link（+y が左、反時計回りが正）で書く。
符号を直さずに写すと左右のカメラが入れ替わる。
"""
from __future__ import annotations

import ast
import math
from pathlib import Path

import pytest
import yaml

ROOT = Path(__file__).resolve().parents[1]
RIG = ROOT / "configs" / "autoe2e" / "rig.carla-town01.yaml"
COLLECT = ROOT / "scripts" / "carla_offroad_collect.py"
RECORD = ROOT / "scripts" / "_record_town01_drive.py"


def _literal(path: Path, name: str):
    """モジュールを import せずに（carla / pygame が要るため）トップレベルの定数を読む。"""
    for node in ast.parse(path.read_text(encoding="utf-8")).body:
        targets = []
        if isinstance(node, ast.Assign):
            targets = [t.id for t in node.targets if isinstance(t, ast.Name)]
        elif isinstance(node, ast.AnnAssign) and isinstance(node.target, ast.Name):
            targets = [node.target.id]
        if name in targets:
            return ast.literal_eval(node.value)
    raise AssertionError(f"{name} not found in {path}")


SPECS = {s["id"]: s for s in _literal(COLLECT, "CAMERA_SPECS")}
CAMERAS = yaml.safe_load(RIG.read_text(encoding="utf-8"))["cameras"]


def _optical_axis(cam: dict) -> tuple[float, float, float]:
    """rig の 1 カメラについて、光軸が base_link のどちらを向くか（Autoware 側 rig.py と同じ規約）。"""
    roll, pitch, yaw = cam["extrinsic"]["rpy"]
    assert roll == 0.0 and pitch == 0.0, "この検査は yaw だけの配置を前提にしている"
    if cam["convention"] == "body":  # 筐体の x 軸が光軸
        return (math.cos(yaw), math.sin(yaw), 0.0)
    return (0.0, 0.0, 1.0)  # optical で rpy=0 なら光軸は base の z（真上）


def test_rig_has_exactly_the_recorded_cameras() -> None:
    assert set(CAMERAS) == set(SPECS)
    for slot, cam in CAMERAS.items():
        assert cam["topic"] == f"/carla/ego_vehicle/rgb/{slot}/image"


@pytest.mark.parametrize("slot", sorted(SPECS))
def test_extrinsics_are_camera_specs_in_ros_convention(slot: str) -> None:
    spec, cam = SPECS[slot], CAMERAS[slot]
    x, y, z = cam["extrinsic"]["xyz"]
    assert (x, y, z) == pytest.approx((spec["x"], -spec["y"], spec["z"]))
    yaw = cam["extrinsic"]["rpy"][2]
    want = -math.radians(spec["yaw"])
    assert math.atan2(math.sin(yaw - want), math.cos(yaw - want)) == pytest.approx(0.0, abs=1e-4)


@pytest.mark.parametrize(
    "slot,side",
    [("front_left", +1), ("rear_left", +1), ("front_right", -1), ("rear_right", -1)],
)
def test_left_cameras_sit_and_look_left(slot: str, side: int) -> None:
    cam = CAMERAS[slot]
    assert cam["extrinsic"]["xyz"][1] * side > 0  # ROS: +y が左
    assert _optical_axis(cam)[1] * side > 0


def test_front_and_rear_look_along_the_vehicle_axis() -> None:
    assert _optical_axis(CAMERAS["front"]) == pytest.approx((1.0, 0.0, 0.0), abs=1e-4)
    assert _optical_axis(CAMERAS["rear"]) == pytest.approx((-1.0, 0.0, 0.0), abs=1e-4)


@pytest.mark.parametrize("slot", sorted(SPECS))
def test_intrinsics_match_recorded_resolution_and_fov(slot: str) -> None:
    width, height = _recorded_size()
    intr = CAMERAS[slot]["intrinsics"]
    assert (intr["width"], intr["height"]) == (width, height)
    fx = (width / 2.0) / math.tan(math.radians(float(SPECS[slot]["fov"])) / 2.0)
    assert intr["fx"] == pytest.approx(fx) and intr["fy"] == pytest.approx(fx)
    assert (intr["cx"], intr["cy"]) == pytest.approx((width / 2.0, height / 2.0))


def _recorded_size() -> tuple[int, int]:
    """録画スクリプトの `WIDTH, HEIGHT = 640, 360`。"""
    for node in ast.parse(RECORD.read_text(encoding="utf-8")).body:
        if isinstance(node, ast.Assign) and isinstance(node.targets[0], ast.Tuple):
            names = [e.id for e in node.targets[0].elts if isinstance(e, ast.Name)]
            if names == ["WIDTH", "HEIGHT"]:
                w, h = ast.literal_eval(node.value)
                return int(w), int(h)
    raise AssertionError("WIDTH, HEIGHT not found in the recorder")
