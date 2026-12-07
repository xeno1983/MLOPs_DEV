"""Render docs/procedure/mermaid/*.mmd → docs/procedure/screens/diagrams/*.png

Requires Node.js, npx, and Chrome (or Chromium). Uses @mermaid-js/mermaid-cli.
"""
from __future__ import annotations

import os
import shutil
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
MMD = ROOT / "docs" / "procedure" / "mermaid"
OUT = ROOT / "docs" / "procedure" / "screens" / "diagrams"
PUPPETEER = MMD / "puppeteer.json"

SPECS = (
    ("seq_job.mmd", "seq_job.png", 1600, 900),
    ("seq_pipeline.mmd", "seq_pipeline.png", 1600, 1000),
    ("er_catalog.mmd", "er_catalog.png", 2000, 1400),
)


def chrome_path() -> str | None:
    candidates = [
        os.environ.get("PUPPETEER_EXECUTABLE_PATH"),
        r"C:\Program Files\Google\Chrome\Application\chrome.exe",
        r"C:\Program Files (x86)\Google\Chrome\Application\chrome.exe",
        shutil.which("chrome"),
        shutil.which("chromium"),
    ]
    for c in candidates:
        if c and Path(c).is_file():
            return c
    return None


def main() -> int:
    OUT.mkdir(parents=True, exist_ok=True)
    chrome = chrome_path()
    if chrome:
        os.environ["PUPPETEER_EXECUTABLE_PATH"] = chrome
    npx = shutil.which("npx")
    if not npx:
        print("npx not found", file=sys.stderr)
        return 1
    for src_name, dst_name, w, h in SPECS:
        src = MMD / src_name
        dst = OUT / dst_name
        if not src.is_file():
            print("missing", src, file=sys.stderr)
            return 1
        cmd = [
            npx,
            "--yes",
            "@mermaid-js/mermaid-cli@11.4.2",
            "-i",
            str(src),
            "-o",
            str(dst),
            "-b",
            "#0e1418",
            "-w",
            str(w),
            "-H",
            str(h),
            "-s",
            "2",
        ]
        if PUPPETEER.is_file():
            cmd.extend(["-p", str(PUPPETEER)])
        print("render", src_name, "→", dst_name)
        subprocess.run(cmd, check=True)
    print("wrote", OUT)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
