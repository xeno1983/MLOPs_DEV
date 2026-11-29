#!/usr/bin/env python3
"""bag の Odometry / IMU の座標系が食い違っていないかを調べる。

  python scripts/_check_bag_pose.py <bag dir> [odom topic] [imu topic]

前進している車両なら次が成り立つ:
  1. 位置の差分から求めた進行方位 ≈ Odometry の quaternion の yaw
  2. IMU の姿勢 yaw ≈ Odometry の yaw
  3. IMU の角速度 z ≈ Odometry の yaw の時間微分（左旋回が正）
食い違う場合は、CARLA（左手系）→ ROS（右手系）の変換が位置と姿勢で揃っていない。
1 が崩れると AutoE2E の教師（自車座標の将来軌跡）が壊れる。
"""
from __future__ import annotations

import math
import sys
from pathlib import Path

from rosbags.highlevel import AnyReader
from rosbags.typesys import Stores, get_typestore


def _yaw(q) -> float:
    return math.atan2(2.0 * (q.w * q.z + q.x * q.y), 1.0 - 2.0 * (q.y * q.y + q.z * q.z))


def _wrap(a: float) -> float:
    return (a + math.pi) % (2 * math.pi) - math.pi


def _pct(values: list[float], p: float) -> float:
    values = sorted(values)
    return values[min(int(len(values) * p), len(values) - 1)]


def main() -> int:
    bag = Path(sys.argv[1])
    odom_topic = sys.argv[2] if len(sys.argv) > 2 else "/carla/ego_vehicle/odometry"
    imu_topic = sys.argv[3] if len(sys.argv) > 3 else "/carla/ego_vehicle/imu"
    odom: list[tuple[float, float, float, float]] = []
    imu: list[tuple[float, float, float]] = []
    with AnyReader([bag], default_typestore=get_typestore(Stores.LATEST)) as reader:
        conns = [c for c in reader.connections if c.topic in (odom_topic, imu_topic)]
        for conn, ts, raw in reader.messages(connections=conns):
            msg = reader.deserialize(raw, conn.msgtype)
            if conn.topic == odom_topic:
                p = msg.pose.pose.position
                odom.append((ts / 1e9, float(p.x), float(p.y), _yaw(msg.pose.pose.orientation)))
            else:
                imu.append((ts / 1e9, _yaw(msg.orientation), float(msg.angular_velocity.z)))
    if len(odom) < 3:
        print(f"not enough odometry messages on {odom_topic}")
        return 2

    t0 = odom[0][0]
    step = max(len(odom) // 12, 1)
    diffs: list[float] = []
    print(f"{len(odom)} odometry msgs, {odom[-1][0] - t0:.1f} s")
    print("   t[s]       x       y  yaw[deg]  travel[deg]  diff[deg]")
    for i in range(1, len(odom)):
        t, x, y, yaw = odom[i]
        dx, dy = x - odom[i - 1][1], y - odom[i - 1][2]
        if math.hypot(dx, dy) < 0.05:
            continue
        travel = math.atan2(dy, dx)
        diff = math.degrees(_wrap(yaw - travel))
        diffs.append(abs(diff))
        if i % step == 0:
            print(f"{t - t0:7.1f} {x:7.1f} {y:7.1f} {math.degrees(yaw):9.1f} {math.degrees(travel):12.1f} {diff:10.1f}")
    if not diffs:
        print("vehicle never moved")
        return 2
    ok = _pct(diffs, 0.5) < 10.0 and _pct(diffs, 0.9) < 25.0
    print(
        f"[1] |odom yaw - travel|: median {_pct(diffs, 0.5):.1f} deg, p90 {_pct(diffs, 0.9):.1f} deg, "
        f"max {max(diffs):.1f} deg -> {'ok' if ok else 'MISMATCH'}"
    )

    if len(imu) >= 3 and len(imu) == len(odom):
        yaw_diffs = [abs(math.degrees(_wrap(i[1] - o[3]))) for i, o in zip(imu, odom)]
        imu_yaw_ok = _pct(yaw_diffs, 0.5) < 10.0
        print(f"[2] |imu yaw - odom yaw|: median {_pct(yaw_diffs, 0.5):.1f} deg -> {'ok' if imu_yaw_ok else 'MISMATCH'}")
        # yaw を回している区間だけで、角速度 z と yaw の時間微分を比べる
        pairs = []
        for k in range(1, len(odom)):
            dt = odom[k][0] - odom[k - 1][0]
            if dt <= 0:
                continue
            rate = _wrap(odom[k][3] - odom[k - 1][3]) / dt
            if abs(rate) > 0.05:
                pairs.append((rate, imu[k][2]))
        if pairs:
            same = sum(1 for r, g in pairs if r * g > 0)
            ratio = same / len(pairs)
            gz_ok = ratio > 0.8
            print(f"[3] imu gz has the sign of d(yaw)/dt in {ratio:.0%} of {len(pairs)} turning samples -> {'ok' if gz_ok else 'MISMATCH'}")
        else:
            gz_ok = True
            print("[3] no turning samples; gz sign not checked")
        ok = ok and imu_yaw_ok and gz_ok
    else:
        print(f"[2][3] skipped (imu msgs {len(imu)} vs odom {len(odom)})")

    print("POSE_OK" if ok else "POSE_MISMATCH")
    return 0 if ok else 1


if __name__ == "__main__":
    raise SystemExit(main())
