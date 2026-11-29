#!/usr/bin/env python3
"""Headless Town01 + Cybertruck drive + multi-camera bag (AutoE2E-oriented).

車線追従（地図 waypoint の pure pursuit）で走り続ける。固定スロットルだと数十秒で
建物に当たって停止し、AutoE2E の scene（連続 129 フレーム @ 10 Hz 以上）が切れない。

  python _record_town01_drive.py 600 --dt 0.1          # 60 秒ぶん録画
  python _record_town01_drive.py 700 --dt 0.1 --dry-run # センサ無しで走行だけ確認（速い）
"""
from __future__ import annotations

import argparse
import math
import shutil
import sys
import time
from pathlib import Path

import numpy as np

sys.path.insert(0, "/mnt/c/Users/xeno1/MLOPS/scripts")

import carla  # noqa: E402
from carla_offroad_collect import (  # noqa: E402
    CAMERA_SPECS,
    VEHICLE_BP,
    BagWriter,
    _spawn_vehicle,
)

WIDTH, HEIGHT = 640, 360
DEFAULT_OUT_ROOT = "/mnt/c/Users/xeno1/Autoware_e2e/datasets/carla_bags"
WHEELBASE_M = 3.8  # Cybertruck 概算。pure pursuit の舵角換算に使う
MAX_STEER_RAD = math.radians(70.0)  # CARLA 車両の前輪最大舵角（steer=1.0）


def _destroy_all(world: "carla.World") -> None:
    for pattern in ("sensor.*", "vehicle.*"):
        for a in list(world.get_actors().filter(pattern)):
            try:
                if hasattr(a, "stop"):
                    a.stop()
                a.destroy()
            except Exception:
                pass
    time.sleep(0.3)


def _attach_cameras(world, vehicle, bp_lib, width: int, height: int):
    """Cameras + GNSS + IMU only (skip LiDAR for tick/write throughput)."""
    actors: list = []
    latest_cam: dict = {s["id"]: None for s in CAMERA_SPECS}
    latest_gnss: dict = {"msg": None}
    latest_imu: dict = {"msg": None}

    def _tick() -> None:
        try:
            world.wait_for_tick(seconds=5.0)
        except Exception:
            pass

    for spec in CAMERA_SPECS:
        cam_bp = bp_lib.find("sensor.camera.rgb")
        cam_bp.set_attribute("image_size_x", str(width))
        cam_bp.set_attribute("image_size_y", str(height))
        cam_bp.set_attribute("fov", str(spec["fov"]))
        cam_bp.set_attribute("role_name", spec["id"])
        tf = carla.Transform(
            carla.Location(x=spec["x"], y=spec["y"], z=spec["z"]),
            carla.Rotation(yaw=spec["yaw"]),
        )
        cam = world.spawn_actor(cam_bp, tf, attach_to=vehicle)
        cid = spec["id"]

        def _on_image(image, _cid=cid) -> None:
            array = np.frombuffer(image.raw_data, dtype=np.uint8).reshape(
                (image.height, image.width, 4)
            )
            latest_cam[_cid] = array[:, :, :3].copy()

        cam.listen(_on_image)
        actors.append(cam)
        print(f"  cam {cid}", flush=True)
        _tick()

    gnss_bp = bp_lib.find("sensor.other.gnss")
    gnss_bp.set_attribute("role_name", "gnss")
    gnss = world.spawn_actor(gnss_bp, carla.Transform(), attach_to=vehicle)

    def _on_gnss(event) -> None:
        latest_gnss["msg"] = event

    gnss.listen(_on_gnss)
    actors.append(gnss)
    _tick()

    imu_bp = bp_lib.find("sensor.other.imu")
    imu_bp.set_attribute("role_name", "imu")
    imu = world.spawn_actor(imu_bp, carla.Transform(), attach_to=vehicle)

    def _on_imu(event) -> None:
        latest_imu["msg"] = event

    imu.listen(_on_imu)
    actors.append(imu)
    _tick()

    return actors, latest_cam, latest_gnss, latest_imu


class LaneFollower:
    """地図の waypoint を追う pure pursuit + 速度 P 制御。サーバ RPC は使わない（地図はクライアント側）。"""

    def __init__(self, cmap: "carla.Map", target_speed: float) -> None:
        self.map = cmap
        self.target_speed = target_speed
        self.offset_m = 0.0

    def control(self, tf: "carla.Transform", speed: float) -> "carla.VehicleControl":
        wp = self.map.get_waypoint(tf.location, project_to_road=True, lane_type=carla.LaneType.Driving)
        self.offset_m = tf.location.distance(wp.transform.location)
        lookahead = max(4.0, 1.2 * speed)
        ahead = wp.next(lookahead)
        target = (ahead[0] if ahead else wp).transform.location
        dx, dy = target.x - tf.location.x, target.y - tf.location.y
        yaw = math.radians(tf.rotation.yaw)
        # CARLA は左手系（+y が右）。車両座標で前方 lx・右 ly
        lx = math.cos(yaw) * dx + math.sin(yaw) * dy
        ly = -math.sin(yaw) * dx + math.cos(yaw) * dy
        dist = max(math.hypot(lx, ly), 1.0)
        alpha = math.atan2(ly, lx)
        steer = math.atan2(2.0 * WHEELBASE_M * math.sin(alpha), dist) / MAX_STEER_RAD
        steer = max(-1.0, min(1.0, steer))
        # カーブでは減速
        want = self.target_speed * (0.6 if abs(steer) > 0.25 else 1.0)
        err = want - speed
        if err >= 0:
            throttle, brake = min(0.7, 0.2 + 0.35 * err), 0.0
        else:
            throttle, brake = 0.0, min(0.5, 0.15 * -err)
        return carla.VehicleControl(throttle=throttle, steer=steer, brake=brake)


def _speed(vel: "carla.Vector3D") -> float:
    return math.sqrt(vel.x * vel.x + vel.y * vel.y + vel.z * vel.z)


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("ticks", nargs="?", type=int, default=260)
    ap.add_argument("--dt", type=float, default=0.05, help="sim step [s]. 0.1 なら 10 Hz の bag（AutoE2E 切出しと同じ）")
    ap.add_argument("--speed", type=float, default=5.0, help="目標速度 [m/s]")
    ap.add_argument("--out-root", default=DEFAULT_OUT_ROOT, help="bag の出力先（直接書く）")
    ap.add_argument("--dry-run", action="store_true", help="センサ・bag 無しで走行だけ確認する")
    args = ap.parse_args()
    ticks, dt = args.ticks, args.dt
    dt_ns = int(round(dt * 1e9))

    out_root = Path(args.out_root)
    run_name = time.strftime("town01_%Y%m%d_%H%M%S")
    out = out_root / run_name
    if not args.dry_run:
        # 無圧縮 bgr8。front は旧トピックにも書かれるので 1 tick あたり (カメラ数 + 1) 枚
        need = ticks * (len(CAMERA_SPECS) + 1) * WIDTH * HEIGHT * 3 * 1.02
        out_root.mkdir(parents=True, exist_ok=True)
        free = shutil.disk_usage(out_root).free
        print(f"bag estimate {need / 1e9:.2f} GB, free {free / 1e9:.1f} GB at {out_root}", flush=True)
        if free < need + 2e9:
            print("RECORD_FAIL not enough disk space for the bag", flush=True)
            return 2

    client = carla.Client("127.0.0.1", 2000)
    client.set_timeout(60.0)
    world = client.get_world()
    print("map", world.get_map().name, flush=True)
    if "Town01" not in world.get_map().name:
        print("loading Town01...", flush=True)
        world = client.load_world("Town01")

    settings = world.get_settings()
    settings.synchronous_mode = False
    settings.fixed_delta_seconds = None
    world.apply_settings(settings)

    print("cleanup actors...", flush=True)
    _destroy_all(world)

    cmap = world.get_map()
    bp = world.get_blueprint_library()
    vehicle = _spawn_vehicle(world, bp, VEHICLE_BP)
    print("spawned", vehicle.type_id, flush=True)
    actors: list = []
    latest_cam: dict = {}
    latest_gnss: dict = {"msg": None}
    latest_imu: dict = {"msg": None}
    if not args.dry_run:
        print("attaching cameras (no lidar)...", flush=True)
        actors, latest_cam, latest_gnss, latest_imu = _attach_cameras(world, vehicle, bp, WIDTH, HEIGHT)
        print(f"sensors ok n={len(actors)}", flush=True)

    settings = world.get_settings()
    settings.synchronous_mode = True
    settings.fixed_delta_seconds = dt
    world.apply_settings(settings)
    print(f"sync on dt={dt}", flush=True)

    bag = None if args.dry_run else BagWriter(out, [s["id"] for s in CAMERA_SPECS], [])
    driver = LaneFollower(cmap, args.speed)
    t0_ns = time.time_ns()
    frames = 0
    moving = 0  # 0.5 m/s 以上で動いていた tick 数
    longest_stop = stop_run = 0
    max_offset = 0.0
    dist_m = 0.0
    t_tick = t_write = 0.0
    report_every = max(int(round(2.0 / dt)), 1)
    try:
        for _ in range(10):
            world.tick()
        print("warmup done cam=", latest_cam.get("front") is not None, flush=True)

        for i in range(ticks):
            t_a = time.perf_counter()
            world.tick()
            t_b = time.perf_counter()
            tf = vehicle.get_transform()
            vel = vehicle.get_velocity()
            speed = _speed(vel)
            vehicle.apply_control(driver.control(tf, speed))
            dist_m += speed * dt
            max_offset = max(max_offset, driver.offset_m)
            if speed >= 0.5:
                moving += 1
                stop_run = 0
            else:
                stop_run += 1
                longest_stop = max(longest_stop, stop_run)
            if bag is not None:
                if latest_cam.get("front") is None:
                    if i % report_every == 0:
                        print("tick", i, "waiting cam", flush=True)
                    continue
                bag.write(
                    t0_ns + i * dt_ns,
                    {k: v for k, v in latest_cam.items() if v is not None},
                    {},
                    latest_gnss.get("msg"),
                    latest_imu.get("msg"),
                    tf.location,
                    tf.rotation,
                    vel,
                )
                frames = bag.n
            t_c = time.perf_counter()
            t_tick += t_b - t_a
            t_write += t_c - t_b
            if i % report_every == 0:
                print(
                    f"tick {i} t={i * dt:.1f}s frames={frames} speed={speed:.2f} m/s "
                    f"dist={dist_m:.0f} m lane_offset={driver.offset_m:.2f} m "
                    f"avg tick={t_tick / (i + 1):.2f}s write={t_write / (i + 1):.2f}s",
                    flush=True,
                )
        print(
            f"DRIVE ticks={ticks} sim={ticks * dt:.1f}s moving={moving} longest_stop={longest_stop * dt:.1f}s "
            f"dist={dist_m:.0f} m max_lane_offset={max_offset:.2f} m",
            flush=True,
        )
        if bag is not None:
            print("DONE frames", frames, "->", out, flush=True)
    finally:
        if bag is not None:
            try:
                bag.close()
            except Exception:
                pass
        try:
            settings.synchronous_mode = False
            settings.fixed_delta_seconds = None
            world.apply_settings(settings)
        except Exception:
            pass
        for a in actors:
            try:
                if hasattr(a, "stop"):
                    a.stop()
                a.destroy()
            except Exception:
                pass
        try:
            vehicle.destroy()
        except Exception:
            pass
    if args.dry_run:
        print("DRYRUN_OK" if moving >= 0.9 * ticks else "DRYRUN_FAIL vehicle did not keep moving", flush=True)
        return 0 if moving >= 0.9 * ticks else 1
    if frames < 50:
        print("RECORD_FAIL frames", frames, flush=True)
        return 1
    print("RECORD_OK", out.name, flush=True)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
