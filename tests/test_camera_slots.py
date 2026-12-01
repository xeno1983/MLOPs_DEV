"""カメラ位置の判定と、bag 展開時にカメラ同士が上書きされないことの検査（DB / Docker 不要）。"""
from __future__ import annotations

from pathlib import Path

import numpy as np
import pytest

from ugv_mlops import rosbag
from ugv_mlops.rosbag import (
    assign_camera_folders,
    camera_modality_from_relpath,
    camera_slot,
    topic_modality,
)

CARLA_TOPICS = {
    "/carla/ego_vehicle/rgb/front/image": "front",
    "/carla/ego_vehicle/rgb/front_left/image": "front_left",
    "/carla/ego_vehicle/rgb/front_right/image": "front_right",
    "/carla/ego_vehicle/rgb/rear/image": "rear",
    "/carla/ego_vehicle/rgb/rear_left/image": "rear_left",
    "/carla/ego_vehicle/rgb/rear_right/image": "rear_right",
}


@pytest.mark.parametrize("topic,slot", sorted(CARLA_TOPICS.items()))
def test_camera_slot_keeps_six_positions_apart(topic: str, slot: str) -> None:
    assert camera_slot(topic) == slot
    assert topic_modality(topic, "image") == f"camera_{slot}"


@pytest.mark.parametrize(
    "topic,slot",
    [
        ("/sensing/camera/camera0/image_rect_color", "front"),
        ("/camera/image_raw/compressed", "front"),
        ("/camera/left/image_raw", "left"),
        ("/camera/right/image_raw", "right"),
        ("/back_camera/image", "rear"),
        ("/camera/back_left/image", "rear_left"),
    ],
)
def test_camera_slot_other_names(topic: str, slot: str) -> None:
    assert camera_slot(topic) == slot


def test_topic_modality_non_image_is_unchanged() -> None:
    assert topic_modality("/lidar/rear_left/points", "lidar") == "lidar"


def test_assign_folders_are_unique_and_explicit_name_wins() -> None:
    topics = [*CARLA_TOPICS, "/carla/ego_vehicle/rgb/image"]
    got = assign_camera_folders(topics)
    assert len(set(got.values())) == len(topics)
    for topic, slot in CARLA_TOPICS.items():
        assert got[topic] == slot
    # 位置語の無い旧トピックは front と同じ位置に解決されるが、別フォルダになる
    assert got["/carla/ego_vehicle/rgb/image"] == "front_2"
    # 入力順に依らない
    assert assign_camera_folders(list(reversed(topics))) == got


def test_assign_folders_single_unnamed_topic_stays_front() -> None:
    assert assign_camera_folders(["/camera/image_raw"]) == {"/camera/image_raw": "front"}


@pytest.mark.parametrize(
    "rel,modality",
    [
        ("cameras/rear_left/123.jpg", "camera_rear_left"),
        ("cameras/front_2/123.jpg", "camera_front_2"),
        ("cameras/front/123.jpg", "camera_front"),
        ("cameras/123.jpg", "camera_front"),
        ("frames/rear_right_0001.png", "camera_rear_right"),
        ("images/0001.jpg", "camera_front"),
    ],
)
def test_modality_from_relpath(rel: str, modality: str) -> None:
    assert camera_modality_from_relpath(rel) == modality


def _write_bag(path: Path, topics: list[str], frames: int) -> None:
    from rosbags.rosbag2 import Writer
    from rosbags.typesys import Stores, get_typestore

    store = get_typestore(Stores.ROS2_HUMBLE)
    image_cls = store.types["sensor_msgs/msg/Image"]
    header_cls = store.types["std_msgs/msg/Header"]
    time_cls = store.types["builtin_interfaces/msg/Time"]
    msgtype = "sensor_msgs/msg/Image"
    with Writer(path, version=9) as writer:
        conns = {t: writer.add_connection(t, msgtype, typestore=store) for t in topics}
        for i in range(frames):
            stamp = 1_000_000_000 + i * 50_000_000
            for n, topic in enumerate(topics):
                pixels = np.full((4, 6, 3), 20 + 30 * n, dtype=np.uint8)
                msg = image_cls(
                    header=header_cls(
                        stamp=time_cls(sec=stamp // 1_000_000_000, nanosec=stamp % 1_000_000_000),
                        frame_id=topic,
                    ),
                    height=4,
                    width=6,
                    encoding="rgb8",
                    is_bigendian=0,
                    step=18,
                    data=pixels.reshape(-1),
                )
                # 全トピックが同じ時刻 = 同じファイル名になる（上書きが起きていた条件）
                writer.write(conns[topic], stamp, store.serialize_cdr(msg, msgtype))


def test_extract_bags_does_not_overwrite_cameras(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    pytest.importorskip("rosbags")
    monkeypatch.setattr(rosbag.settings, "rosbag_topics", "")
    monkeypatch.setattr(rosbag.settings, "rosbag_frame_stride", 1)
    monkeypatch.setattr(rosbag.settings, "rosbag_max_frames_per_topic", 100)
    topics = [*CARLA_TOPICS, "/carla/ego_vehicle/rgb/image"]
    frames = 3
    bag = tmp_path / "bag"
    _write_bag(bag, topics, frames)

    out = rosbag.extract_bags([bag], tmp_path / "parsed")

    assert out["counts"]["images"] == len(topics) * frames
    on_disk = {
        d.name: len(list(d.glob("*.jpg"))) for d in sorted((tmp_path / "parsed" / "cameras").iterdir())
    }
    assert on_disk == {name: frames for name in [*CARLA_TOPICS.values(), "front_2"]}
    # カタログに載る modality / relpath もフォルダと一致する
    for frame in out["frames"]:
        folder = Path(frame["relpath"]).parent.name
        assert frame["modality"] == f"camera_{folder}"
        assert Path(frame["path"]).is_file()
    by_topic = {f["topic"]: Path(f["relpath"]).parent.name for f in out["frames"]}
    assert by_topic["/carla/ego_vehicle/rgb/rear_left/image"] == "rear_left"
    assert by_topic["/carla/ego_vehicle/rgb/image"] == "front_2"
