#!/usr/bin/env python3
"""CARLA RPC が応答するかを短いタイムアウトで確かめる（マップ名・同期設定・アクタ数）。"""
from __future__ import annotations

import sys
import time

import carla

timeout = float(sys.argv[1]) if len(sys.argv) > 1 else 20.0
client = carla.Client("127.0.0.1", 2000)
client.set_timeout(timeout)
t0 = time.time()
try:
    world = client.get_world()
    s = world.get_settings()
    print(
        f"RPC_OK {time.time() - t0:.1f}s map={world.get_map().name} sync={s.synchronous_mode} "
        f"dt={s.fixed_delta_seconds} actors={len(world.get_actors())} "
        f"server={client.get_server_version()} client={client.get_client_version()}",
        flush=True,
    )
except Exception as exc:
    print(f"RPC_FAIL {time.time() - t0:.1f}s {exc}", flush=True)
    raise SystemExit(1)
