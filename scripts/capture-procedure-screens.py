"""Capture live UGV MLOps screens for the operator procedure deck.

  python scripts/capture-procedure-screens.py                 # 既定のミッションで撮る
  python scripts/capture-procedure-screens.py --mission M-... # データタブ・工程フォームに出すミッション
  （--dataset-version / --run で工程8・9の選択肢、--experiment で MLflow の実験を指定できる）

ポータル（:8080）と中核スタックが起動していること。ファイル名は build-procedure-pptx.py の参照と揃える。
"""
from __future__ import annotations

import argparse
from pathlib import Path

from playwright.sync_api import TimeoutError as PlaywrightTimeout
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "docs" / "procedure" / "screens"
CHROME = Path(r"C:\Program Files\Google\Chrome\Application\chrome.exe")
PORTAL = "http://127.0.0.1:8080/"
LS = "http://127.0.0.1:8081/"
MLFLOW = "http://127.0.0.1:5000/"
XTREME = "http://127.0.0.1:8190/"
CATALOG = "http://127.0.0.1:8000/docs"

# ポータルの工程カードの並び（services/portal/index.html の STEPS と同じ順）
STEP_SHOTS = [
    "05_step01_sim_generate",
    "06_step02_collect",
    "07_step03_ingest",
    "08_step04_data_qa",
    "09_step05_annotate",
    "11_step06_label_review",
    "12_step07_dataset",
    "14_step08_train",
    "15_step09_gate",
    "16_step10_lighten",
    "17_step11_package_sync",
]
ANNOTATE_INDEX = 4
DATASET_INDEX = 6


def shot(page, name: str, wait_ms: int = 800) -> Path:
    page.wait_for_timeout(wait_ms)
    dest = OUT / f"{name}.png"
    page.screenshot(path=str(dest), full_page=False)
    print("saved", dest.name, dest.stat().st_size)
    return dest


def open_flow_step(page, index: int) -> None:
    page.locator("#tab-flow").click()
    page.wait_for_selector("#flow .step")
    page.wait_for_timeout(400)
    page.locator("#flow .step").nth(index).click()
    page.wait_for_selector("#detail .form-grid, #detail h3")
    page.wait_for_timeout(2500)


def pick(page, selector: str, value: str) -> bool:
    """select に value があれば選ぶ。無ければ何もしない（画面は既定のまま撮る）。"""
    el = page.locator(selector)
    if not el.count():
        return False
    if not el.locator(f'option[value="{value}"]').count():
        return False
    el.select_option(value)
    page.wait_for_timeout(500)
    return True


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--mission", default="", help="データタブと工程フォームで選ぶミッション ID")
    ap.add_argument("--dataset-version", default="", help="工程8で選ぶ dataset_version_id")
    ap.add_argument("--run", default="", help="工程9で選ぶ run_id")
    ap.add_argument("--experiment", default="ugv-autoe2e", help="MLflow で開く実験名")
    args = ap.parse_args()
    mission = args.mission.strip()

    OUT.mkdir(parents=True, exist_ok=True)
    with sync_playwright() as p:
        browser = p.chromium.launch(
            executable_path=str(CHROME),
            headless=True,
            args=["--hide-scrollbars", "--disable-gpu"],
        )
        page = browser.new_page(viewport={"width": 1600, "height": 1000}, device_scale_factor=1)
        page.set_default_timeout(90000)

        page.goto(PORTAL, wait_until="load")
        page.wait_for_selector("#hint")
        page.wait_for_function("() => document.querySelector('#dash-now h3')", timeout=90000)
        page.wait_for_timeout(1500)
        shot(page, "01_dashboard")

        page.locator("#dash-more summary").click()
        page.wait_for_timeout(800)
        page.evaluate("window.scrollTo(0, document.body.scrollHeight)")
        page.wait_for_timeout(600)
        shot(page, "02_dashboard_lists")
        page.evaluate("window.scrollTo(0, 0)")

        page.locator("#tab-data").click()
        page.wait_for_selector("#data-missions")
        page.wait_for_timeout(1500)
        if mission:
            btn = page.locator(f'#data-missions button[data-mid="{mission}"]')
            if btn.count():
                btn.first.click()
            else:
                print("mission not in data tab:", mission)
        page.wait_for_timeout(4000)
        shot(page, "03_data_preview")

        page.locator("#tab-flow").click()
        page.wait_for_selector("#flow .step")
        page.wait_for_timeout(800)
        shot(page, "04_flow_overview")

        n_steps = page.locator("#flow .step").count()
        if n_steps != len(STEP_SHOTS):
            print(f"WARN portal has {n_steps} steps, script expects {len(STEP_SHOTS)}")
        for i, name in enumerate(STEP_SHOTS[:n_steps]):
            open_flow_step(page, i)
            if mission:
                pick(page, "#act-mission", mission)
                pick(page, "#act-inbox", mission)
            if args.dataset_version:
                pick(page, "#act-ds", args.dataset_version)
            if args.run:
                pick(page, "#act-run", args.run)
            shot(page, name)

        # 工程5: SALT を選んだ画面
        open_flow_step(page, ANNOTATE_INDEX)
        if mission:
            pick(page, "#act-mission", mission)
        if pick(page, "#act-tool", "salt"):
            shot(page, "10_step05_salt")

        # 工程7: task=autoe2e（ミッション必須・ホスト GPU ワーカー）
        open_flow_step(page, DATASET_INDEX)
        if pick(page, "#act-task", "autoe2e"):
            if mission and page.locator("#act-dsmission").count():
                page.locator("#act-dsmission").fill(mission)
            page.wait_for_timeout(2500)  # autoe2e 前提チェックの表示待ち
            shot(page, "13_step07_dataset_autoe2e")

        page.locator("#tab-iss").click()
        page.wait_for_selector("#iss-form")
        page.wait_for_timeout(800)
        shot(page, "18_issues")

        try:
            page.goto(LS, wait_until="domcontentloaded")
            page.wait_for_timeout(1500)
            email = page.locator('input[type="email"], input[name="email"]')
            pwd = page.locator('input[type="password"]')
            if email.count() and pwd.count():
                email.first.fill("admin@ugv.local")
                pwd.first.fill("label_change_me")
                btn = page.locator('button[type="submit"], button:has-text("Log in"), button:has-text("Sign in")')
                if btn.count():
                    btn.first.click()
                    page.wait_for_timeout(2500)
            shot(page, "19_labelstudio")
        except PlaywrightTimeout:
            print("skip labelstudio")

        try:
            page.goto(MLFLOW, wait_until="domcontentloaded")
            page.wait_for_timeout(2500)
            exp = page.get_by_text(args.experiment, exact=True)
            if args.experiment and exp.count():
                exp.first.click()
                page.wait_for_timeout(3000)
            shot(page, "20_mlflow")
        except PlaywrightTimeout:
            print("skip mlflow")

        try:
            page.goto(CATALOG, wait_until="domcontentloaded")
            page.wait_for_timeout(1500)
            shot(page, "21_catalog_docs")
        except PlaywrightTimeout:
            print("skip catalog docs")

        try:
            resp = page.goto(XTREME, wait_until="load", timeout=8000)
            if resp and resp.ok:
                page.wait_for_timeout(1500)
                shot(page, "22_xtreme1")
            else:
                print("xtreme1 not up", resp.status if resp else None)
        except Exception as exc:
            print("skip xtreme1", exc)

        browser.close()


if __name__ == "__main__":
    main()
