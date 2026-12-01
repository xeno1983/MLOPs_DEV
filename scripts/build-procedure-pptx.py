"""Build a Japanese operator procedure PPTX from captured screens.

画面は scripts/capture-procedure-screens.py で docs/procedure/screens/ に撮る。
"""
from __future__ import annotations

from pathlib import Path

from lxml import etree
from pptx import Presentation
from pptx.dml.color import RGBColor
from pptx.enum.shapes import MSO_SHAPE
from pptx.util import Inches, Pt

ROOT = Path(__file__).resolve().parents[1]
SCREENS = ROOT / "docs" / "procedure" / "screens"
OUT = ROOT / "docs" / "procedure" / "UGV_MLOps_データ取込からデプロイ手順.pptx"
EDITION = "2026-11-30 版"

NAVY = RGBColor(0x0E, 0x14, 0x18)
PANEL = RGBColor(0x17, 0x20, 0x28)
TEAL = RGBColor(0x3D, 0xD6, 0xC6)
TEXT = RGBColor(0xE7, 0xEE, 0xF4)
MUTED = RGBColor(0x93, 0xA3, 0xB3)
WHITE = RGBColor(0xFF, 0xFF, 0xFF)
DARK = RGBColor(0x1A, 0x24, 0x2C)
ACCENT2 = RGBColor(0x7E, 0xB6, 0xFF)
WARN = RGBColor(0xE0, 0xB1, 0x5B)

W = Inches(13.333)
H = Inches(7.5)
FONT = "Yu Gothic UI"
MONO = "Consolas"


def set_font(run, size=16, bold=False, color=TEXT, name=FONT):
    run.font.name = name
    run.font.size = Pt(size)
    run.font.bold = bold
    run.font.color.rgb = color
    rPr = run._r.get_or_add_rPr()
    latin = rPr.get_or_add_latin()
    latin.set("typeface", name)
    ns = "{http://schemas.openxmlformats.org/drawingml/2006/main}"
    # 等幅指定のときも和文は本文フォントで出す（Consolas に和文グリフが無い）
    east = FONT if name == MONO else name
    for tag in ("ea", "cs"):
        el = rPr.find(f"{ns}{tag}")
        if el is None:
            el = etree.SubElement(rPr, f"{ns}{tag}")
        el.set("typeface", east)


def write_lines(shape, lines, size=16, color=TEXT, font=FONT, space_after=8):
    tf = shape.text_frame
    tf.clear()
    tf.word_wrap = True
    first = True
    for item in lines:
        if isinstance(item, tuple):
            text, sz, bold, col = item
        else:
            text, sz, bold, col = item, size, False, color
        p = tf.paragraphs[0] if first else tf.add_paragraph()
        first = False
        run = p.add_run()
        run.text = text
        set_font(run, size=sz, bold=bold, color=col, name=font)
        p.space_after = Pt(space_after)
        p.level = 0


def fill(shape, color):
    shape.fill.solid()
    shape.fill.fore_color.rgb = color
    shape.line.fill.background()


def bar(slide, y=0):
    s = slide.shapes.add_shape(MSO_SHAPE.RECTANGLE, 0, y, W, Inches(0.08))
    fill(s, TEAL)
    return s


def bg(slide, color=NAVY):
    s = slide.shapes.add_shape(MSO_SHAPE.RECTANGLE, 0, 0, W, H)
    fill(s, color)
    spTree = slide.shapes._spTree
    sp = s._element
    spTree.remove(sp)
    spTree.insert(2, sp)


def new_slide(prs, title=None, size=28):
    slide = prs.slides.add_slide(prs.slide_layouts[6])
    bg(slide)
    bar(slide)
    if title:
        title_box(slide, title, size=size)
    return slide


def title_box(slide, text, left=0.5, top=0.22, width=12.3, size=28):
    box = slide.shapes.add_textbox(Inches(left), Inches(top), Inches(width), Inches(0.6))
    tf = box.text_frame
    tf.word_wrap = True
    p = tf.paragraphs[0]
    run = p.add_run()
    run.text = text
    set_font(run, size=size, bold=True, color=WHITE)
    return box


def caption(slide, text, left, top, width, height=0.4, size=12, color=MUTED):
    box = slide.shapes.add_textbox(Inches(left), Inches(top), Inches(width), Inches(height))
    tf = box.text_frame
    tf.word_wrap = True
    p = tf.paragraphs[0]
    run = p.add_run()
    run.text = text
    set_font(run, size=size, color=color)
    return box


def text_block(slide, lines, left, top, width, height, size=16, color=TEXT):
    box = slide.shapes.add_textbox(Inches(left), Inches(top), Inches(width), Inches(height))
    write_lines(box, lines, size=size, color=color)
    return box


def code_panel(slide, lines, left, top, width, height, size=12):
    """コマンド例。lines の要素が ("# 見出し", True) なら注釈色で出す。"""
    panel = slide.shapes.add_shape(
        MSO_SHAPE.ROUNDED_RECTANGLE, Inches(left), Inches(top), Inches(width), Inches(height)
    )
    fill(panel, PANEL)
    panel.adjustments[0] = 0.03
    box = slide.shapes.add_textbox(
        Inches(left + 0.15), Inches(top + 0.12), Inches(width - 0.3), Inches(height - 0.24)
    )
    rows = []
    for item in lines:
        if isinstance(item, tuple):
            rows.append((item[0], size, False, MUTED))
        else:
            rows.append((item, size, False, TEAL))
    write_lines(box, rows, font=MONO, space_after=3)
    return panel


def picture(slide, name, left, top, width, height=None):
    path = SCREENS / name
    if not path.exists():
        box = slide.shapes.add_shape(
            MSO_SHAPE.ROUNDED_RECTANGLE,
            Inches(left),
            Inches(top),
            Inches(width),
            Inches(height or 4.2),
        )
        fill(box, PANEL)
        write_lines(box, [f"画面未取得: {name}"], size=14, color=WARN)
        return box
    from PIL import Image

    with Image.open(path) as im:
        aspect = im.height / im.width if im.width else 0.6
    w = width
    h = w * aspect
    if height and h > height:
        h = height
        w = h / aspect if aspect else width
    return slide.shapes.add_picture(str(path), Inches(left), Inches(top), width=Inches(w), height=Inches(h))


def table_slide(prs, title, headers, rows, widths, note="", row_h=0.62, size=13, note_color=WARN):
    """見出し行 + 縞の行。widths はインチ（合計 12.3 以内）。"""
    slide = new_slide(prs, title)
    left0 = 0.5
    total = sum(widths)
    y = 1.1
    hdr = slide.shapes.add_shape(MSO_SHAPE.RECTANGLE, Inches(left0), Inches(y), Inches(total), Inches(0.38))
    fill(hdr, PANEL)
    x = left0 + 0.05
    for h, w in zip(headers, widths):
        box = slide.shapes.add_textbox(Inches(x), Inches(y + 0.02), Inches(w - 0.05), Inches(0.34))
        write_lines(box, [(h, 12, True, TEAL)])
        x += w
    y = 1.52
    for i, vals in enumerate(rows):
        row = slide.shapes.add_shape(MSO_SHAPE.RECTANGLE, Inches(left0), Inches(y), Inches(total), Inches(row_h - 0.04))
        fill(row, PANEL if i % 2 == 0 else DARK)
        x = left0 + 0.05
        for j, (v, w) in enumerate(zip(vals, widths)):
            box = slide.shapes.add_textbox(Inches(x), Inches(y + 0.06), Inches(w - 0.1), Inches(row_h - 0.14))
            write_lines(box, [(v, size, j == 0, WHITE if j == 0 else TEXT)], space_after=0)
            x += w
        y += row_h
    if note:
        caption(slide, note, 0.5, max(y + 0.1, 6.55), 12.3, height=0.8, size=13, color=note_color)
    return slide


def cover(prs):
    slide = new_slide(prs)
    title_box(slide, "UGV MLOps 操作手順書", top=2.1, size=40)
    box = slide.shapes.add_textbox(Inches(0.55), Inches(2.9), Inches(12), Inches(1.9))
    write_lines(
        box,
        [
            ("データ取り込みから車載デプロイまで", 22, False, TEAL),
            ("11 工程の操作手順 ＋ OSS・構成・I/F・シーケンス / ER", 18, False, MUTED),
            ("入口  http://127.0.0.1:8080", 16, False, ACCENT2),
            (EDITION, 14, False, MUTED),
        ],
    )
    cap = slide.shapes.add_textbox(Inches(0.55), Inches(6.7), Inches(12), Inches(0.4))
    write_lines(cap, [("オンプレ OSS ／ クラウド API なし ／ 機密サンプルは学習セットに入れない", 12, False, MUTED)])


def overview(prs):
    slide = new_slide(prs, "全体の流れ（11 工程）")
    steps = [
        ("1", "シミュで作る", "CARLA → inbox・任意"),
        ("2", "置く", "帰還／シミュを inbox へ"),
        ("3", "取り込む", "SeaweedFS + LakeFS"),
        ("4", "データ確認", "カメラ・cmd_vel・AutoE2E 可否"),
        ("5", "ラベル", "LS / SALT（知覚のみ）"),
        ("6", "突き合わせ", "Xtreme1 確認"),
        ("7", "データセット", "知覚 / 検出 / E2E / AutoE2E"),
        ("8", "学習", "MLflow（AutoE2E は GPU ホスト）"),
        ("9", "ゲート", "評価 + 署名"),
        ("10", "軽量化", "ONNX 等"),
        ("11", "梱包・同期", "パッケージ → UGV"),
    ]
    for i, (n, t, d) in enumerate(steps):
        col = i % 6
        row = i // 6
        x = 0.35 + col * 2.1
        y = 1.2 + row * 2.7
        card = slide.shapes.add_shape(
            MSO_SHAPE.ROUNDED_RECTANGLE, Inches(x), Inches(y), Inches(1.95), Inches(2.4)
        )
        fill(card, PANEL)
        num = slide.shapes.add_textbox(Inches(x + 0.1), Inches(y + 0.15), Inches(1.75), Inches(0.35))
        write_lines(num, [(f"工程 {n}", 11, True, TEAL)])
        ttl = slide.shapes.add_textbox(Inches(x + 0.1), Inches(y + 0.55), Inches(1.75), Inches(0.85))
        write_lines(ttl, [(t, 14, True, WHITE)])
        dsc = slide.shapes.add_textbox(Inches(x + 0.1), Inches(y + 1.5), Inches(1.75), Inches(0.8))
        write_lines(dsc, [(d, 11, False, MUTED)])
    caption(
        slide,
        "E2E（cmd_vel 教師）と AutoE2E（bag から scene 切出し）は工程5–6をスキップできます。実機帰還だけなら工程1も不要です。",
        0.5,
        6.75,
        12.3,
        size=13,
    )


def changes_slide(prs):
    table_slide(
        prs,
        "前版からの変更点",
        ("項目", "前版", "今版"),
        [
            ("保管と版管理", "Garage + DVC", "SeaweedFS（S3）+ LakeFS。取込・版切りのたびに LakeFS へ commit"),
            ("学習タスク", "知覚 / 検出 / E2E", "AutoE2E（task=autoe2e）を追加。ラベル不要、ホスト GPU ワーカーで実行"),
            ("シミュ録画", "CARLA（手動走行）", "Town01・6 カメラ・10 Hz の自動走行録画と、姿勢の検証スクリプトを追加"),
            ("取込", "カメラは位置名でまとめる", "トピックごとに別フォルダ（front / front_left / …）。同じ位置の 2 本目は front_2"),
            ("データ確認", "カメラ・cmd_vel・件数", "AutoE2E に使えるか（12.8 秒以上の連続走行）も判定"),
            ("ゲート", "ゲート名と昇格先は自由", "ゲートごとに昇格先を制限。smoke / staging から production へは上げられない"),
            ("学習指標", "holdout 件数は補完値", "holdout の実数と、評価に使った split（eval_split）を記録"),
            ("画面", "8 工程の画面", "11 工程の画面に撮り直し"),
        ],
        (2.3, 3.4, 6.6),
        row_h=0.62,
        size=13,
    )


def oss_core_slide(prs):
    table_slide(
        prs,
        "利用 OSS（中核 compose）",
        ("OSS / コンポーネント", "イメージ / 版", "役割", "ホスト公開"),
        [
            ("PostgreSQL", "postgres:16-alpine", "メタ DB（catalog / mlflow / labelstudio / lakefs）", ":5432"),
            ("SeaweedFS", "chrislusf/seaweedfs:3.80", "S3 互換オブジェクト（raw / datasets / models 等）", ":9000"),
            ("LakeFS", "treeverse/lakefs:1.48.0", "大きいデータの版管理（Git 風 commit）", ":8001"),
            ("MLflow", "自前 build（services/mlflow）", "実験追跡・指標・学習アーティファクト", ":5000"),
            ("Label Studio", "heartexlabs/label-studio:1.23.0", "画像クラス / bbox のラベル", ":8081"),
            ("Catalog（自作）", "FastAPI + uvicorn", "台帳 API・ジョブ投入・監査", ":8000"),
            ("Worker（自作）", "同一 runtime 系", "ingest / train / gate 等の docker 実行", "—"),
            ("Portal", "nginx:1.27-alpine", "操作 UI（/api → Catalog）", ":8080"),
        ],
        (3.0, 3.5, 4.0, 1.8),
        note=(
            "起動は docker compose up -d（プロファイルなし）。バケット初期化は seaweed-init、LakeFS setup は lakefs-init。"
            "クラウド API は使わない。正本は docker-compose.yml と docs/architecture.md。"
        ),
        row_h=0.58,
        size=12,
        note_color=MUTED,
    )


def oss_extra_slide(prs):
    table_slide(
        prs,
        "利用 OSS（拡張プロファイル / compose 外）",
        ("OSS / ツール", "イメージ / 置き場", "役割", "起動"),
        [
            ("Redis", "redis:7.4-alpine", "キュー候補（現状ジョブ本線は Postgres）", "compose --profile full"),
            ("Gitea", "gitea/gitea:1.22.6", "コード置き場（学習 run と自動結合しない）", "full"),
            ("Prometheus", "prom/prometheus:v2.55.1", "Catalog /metrics のスクレイプ", "full"),
            ("Grafana", "grafana/grafana:11.4.0", "監視ダッシュボード", "full"),
            ("CARLA 0.9.15", "WSL / ネイティブ", "シミュ録画（UE4 RPC :2000）", "compose 外"),
            ("Autoware_e2e", "ホスト AUTOWARE_E2E_ROOT", "AutoE2E の scene 切出し・微調整学習", "compose 外"),
            ("SALT", "WSL conda 環境", "LiDAR 点群ラベル（GUI）", "compose 外"),
            ("Xtreme1", "別 compose :8190", "ラベル・センサ突き合わせ確認", "compose 外"),
        ],
        (2.6, 3.4, 4.2, 2.1),
        note=(
            "TensorRT 変換は車載側（本スタック外）。ホスト GPU ワーカーは launcher\\MLOPS_gpu_worker.bat。"
            "詳細な配置図は docs/diagrams.md。"
        ),
        row_h=0.58,
        size=12,
        note_color=MUTED,
    )


def architecture_slide(prs):
    slide = new_slide(prs, "構成 — 3 つの配置面")
    zones = [
        (
            0.35,
            "運用入口",
            [
                "Browser :8080",
                "CLI  ugv_mlops.cli",
                "launcher / scripts",
            ],
        ),
        (
            3.55,
            "docker compose 中核",
            [
                "portal → catalog :8000",
                "worker（docker ジョブ）",
                "postgres / seaweed / lakefs",
                "mlflow / labelstudio",
            ],
        ),
        (
            6.75,
            "ホスト / WSL（compose 外）",
            [
                "host GPU worker",
                "CARLA / bag 録画",
                "Autoware_e2e",
                "SALT / Xtreme1",
                "車載 inbox バッファ",
            ],
        ),
        (
            9.95,
            "役割の分け方",
            [
                "制御: Catalog + job 表",
                "メタ: Postgres catalog",
                "実体: SeaweedFS",
                "データ版: LakeFS",
                "指標: MLflow",
            ],
        ),
    ]
    for x, title, lines in zones:
        card = slide.shapes.add_shape(
            MSO_SHAPE.ROUNDED_RECTANGLE, Inches(x), Inches(1.15), Inches(3.0), Inches(4.55)
        )
        fill(card, PANEL)
        card.adjustments[0] = 0.04
        ttl = slide.shapes.add_textbox(Inches(x + 0.15), Inches(1.3), Inches(2.7), Inches(0.55))
        write_lines(ttl, [(title, 15, True, TEAL)])
        body = slide.shapes.add_textbox(Inches(x + 0.15), Inches(1.95), Inches(2.7), Inches(3.5))
        write_lines(body, [(ln, 13, False, TEXT) for ln in lines], space_after=10)
    caption(
        slide,
        "学習 ID の正は Catalog（dataset_version / model_version）。ファイル実体は SeaweedFS。人間向けの版履歴は LakeFS。三重の正を作らない。",
        0.45,
        5.95,
        12.4,
        height=0.55,
        size=13,
        color=WARN,
    )
    caption(
        slide,
        "制御面と実行面は分離。ジョブは Postgres job 表に入り、runner=docker は worker、runner=host はホスト GPU ワーカーが奪う。",
        0.45,
        6.55,
        12.4,
        height=0.55,
        size=13,
        color=MUTED,
    )


def storage_slide(prs):
    table_slide(
        prs,
        "データ面 — SeaweedFS バケットと正の分担",
        ("バケット / 関心", "書き手", "内容", "正の置き場"),
        [
            ("s3://raw", "ingest / bag_pipeline", "ミッション生データ・展開 JPEG・元 bag", "LakeFS に raw/missions/… も commit"),
            ("s3://datasets", "build_dataset*", "学習 zip（train/val/test・scene）", "Catalog dataset_version + LakeFS"),
            ("s3://models", "train*", "重み / ONNX / joblib", "Catalog model_version"),
            ("s3://packages", "package", "車載向け更新 zip", "Catalog update_package"),
            ("s3://mlflow", "MLflow server", "実験アーティファクト", "MLflow run"),
            ("s3://lakefs", "LakeFS", "LakeFS ブロックストア専用", "LakeFS リポジトリ ugv-datasets"),
            ("s3://curated", "—", "予約（現状パイプライン未使用）", "—"),
            ("Postgres catalog", "API / worker", "sample・annotation・job・監査・課題", "学習に使う ID の正"),
        ],
        (2.4, 2.6, 4.0, 3.3),
        note="クライアントは minio SDK（path-style）。エンドポイントはホスト 127.0.0.1:9000、コンテナ内は seaweed:8333。",
        row_h=0.55,
        size=12,
        note_color=MUTED,
    )


def external_if_slide(prs):
    table_slide(
        prs,
        "ツール間データ I/F（外部）",
        ("ID", "接続", "媒体", "受け渡すもの"),
        [
            ("E1", "運用者 ↔ Portal / Catalog", "HTTP JSON", "工程 POST（ingest / train / gate…）。多くは job_id のみ返し、完了は GET /jobs/{id}"),
            ("E2", "CARLA / collect ↔ 本スタック", "TCP RPC + rosbag2 FS", "UE4 :2000。bag → inbox（M-CARLA-*）。Catalog は UE4 に直結しない"),
            ("E3", "Autoware_e2e ↔ host worker", "サブプロセス + FS", "scene zip / 重み → S3。指標 → MLflow。CUDA 必須"),
            ("E4", "LS / SALT / Xtreme1 ↔ Catalog", "HTTP + dump FS", "LS は画像 URL。SALT は annotate へ dump → jsonl import。Xtreme1 は確認のみ"),
            ("E5", "UGV 車載 ↔ 配送バッファ", "zip + sha256", "vehicles/<id>/inbox/<pkg>.zip。チャンク追記 → rename。TRT は車載側"),
            ("E6", "inbox / LakeFS / Prom / Gitea", "FS / HTTP / Git", "inbox 配置契約、lakefs://ugv-datasets、監視スクレイプ、コード置き場"),
        ],
        (0.9, 3.4, 2.4, 5.6),
        note="外部 = 本スタックの境界をまたぐ接点。正本は docs/diagrams.md §4.1。",
        row_h=0.7,
        size=12,
        note_color=MUTED,
    )


def internal_if_slide(prs):
    table_slide(
        prs,
        "ツール間データ I/F（内部）",
        ("ID", "接続", "媒体", "受け渡すもの"),
        [
            ("I1", "portal ↔ catalog", "HTTP proxy", "nginx が /api/ を catalog:8000 へ転送"),
            ("I2", "catalog ↔ workers", "Postgres job 表", "enqueue → queued。docker / host が FOR UPDATE SKIP LOCKED で奪取"),
            ("I3", "workers ↔ SeaweedFS", "S3 put/get", "object_uri（s3://bucket/key）。SHA-256 で重複排除"),
            ("I4", "services ↔ postgres", "SQL", "catalog / mlflow / labelstudio / lakefs の各 DB"),
            ("I5", "train ↔ MLflow", "Tracking API", "start_run / log_metrics / artifact。run_id を training_run に保存"),
            ("I6", "catalog ↔ CARLA host agent", "request.json", "data/work/carla/request.json で launch/stop 依頼"),
            ("I7", "jobs ↔ ドメイン関数", "Python call", "ingest / dataset / train / gate / package 等（ジョブからのみ）"),
            ("I8", "LS ← catalog file proxy", "HTTP GET", "/samples/{id}/file で Label Studio に画像配信"),
        ],
        (0.9, 3.4, 2.4, 5.6),
        note="内部 = 本リポジトリが所有するコンポーネント同士。正本は docs/diagrams.md §4.2。",
        row_h=0.58,
        size=12,
        note_color=MUTED,
    )


def stage_data_if_slide(prs):
    table_slide(
        prs,
        "工程ごとの主なデータ受け渡し",
        ("工程", "主な経路", "データ / 契約"),
        [
            ("1–2", "CARLA → bag FS → inbox（E2 / E6）", "rosbag2（image / odom / speed）→ data/inbox/<mission>/"),
            ("3", "inbox → worker → SeaweedFS + LakeFS（I3 / E6）", "JPEG・jsonl・元 bag を s3://raw。LakeFS commit。sample を Catalog へ"),
            ("4", "Catalog QA（I4 / I7）", "カメラ・cmd_vel・AutoE2E 可否。不足は job failed"),
            ("5–6", "annotate dump ↔ LS/SALT（E4）→ Catalog", "画像 URL / jsonl / mask → annotation。正本は DB"),
            ("7", "samples → datasets zip（I3）+ LakeFS", "task 別 format。AutoE2E は host が Autoware で scene 切出し（E3）"),
            ("8", "dataset → models + MLflow（I3 / I5）", "指標キー: 精度 / mAP / mae_* / ADE・FDE。run_id を控える"),
            ("9–10", "metrics → model_version → export（I7）", "artifact_policy でゲート。軽量化は onnx 等（TRT は外）"),
            ("11", "package → vehicle inbox（E5）", "s3://packages → チャンク同期 → sha256 検証済み zip"),
        ],
        (1.2, 5.0, 6.1),
        note="host になる job: carla_launch/stop、task=autoe2e の build_dataset / train。それ以外は docker worker。",
        row_h=0.58,
        size=12,
        note_color=MUTED,
    )


def diagram_slide(prs, title, image, note="", top=0.95):
    """screens/diagrams 配下の PNG を広く載せる。"""
    slide = new_slide(prs)
    title_box(slide, title, size=24)
    max_h = 5.7 if note else 6.15
    picture(slide, image, 0.35, top, 12.6, max_h)
    if note:
        caption(slide, note, 0.45, 6.75, 12.4, height=0.55, size=12, color=MUTED)
    return slide


def start_slide(prs):
    slide = new_slide(prs, "起動して入口を開く")
    left = slide.shapes.add_textbox(Inches(0.5), Inches(1.05), Inches(5.8), Inches(5.8))
    write_lines(
        left,
        [
            ("1. Docker Desktop を起動する", 16, True, WHITE),
            ("2. ランチャーで「中核スタック起動」または", 16, False, TEXT),
            ("    docker compose up -d --no-build --pull never", 14, False, TEAL),
            ("3. ブラウザは localhost ではなく 127.0.0.1 を使う", 16, False, TEXT),
            ("", 8, False, TEXT),
            ("ポータル　http://127.0.0.1:8080", 16, True, ACCENT2),
            ("Catalog　http://127.0.0.1:8000/docs", 14, False, MUTED),
            ("MLflow　　http://127.0.0.1:5000", 14, False, MUTED),
            ("Label Studio　http://127.0.0.1:8081", 14, False, MUTED),
            ("LakeFS　　http://127.0.0.1:8001", 14, False, MUTED),
            ("", 8, False, TEXT),
            ("AutoE2E を回すときだけ追加で起動", 16, True, WARN),
            ("launcher\\MLOPS_gpu_worker.bat（ホスト GPU ワーカー）", 14, False, TEXT),
        ],
    )
    picture(slide, "01_dashboard.png", 6.4, 1.1, 6.5, 5.6)


def shot_slide(prs, title, image, bullets, note=""):
    slide = new_slide(prs)
    title_box(slide, title, width=12.4, size=24)
    left = slide.shapes.add_textbox(Inches(0.45), Inches(0.95), Inches(4.35), Inches(5.5))
    write_lines(left, [(b, 15, False, TEXT) for b in bullets])
    if note:
        cap = slide.shapes.add_textbox(Inches(0.45), Inches(6.45), Inches(4.35), Inches(0.8))
        write_lines(cap, [(note, 12, False, WARN)])
    picture(slide, image, 4.95, 0.95, 8.0, 5.95)


def wide_shot(prs, title, image, subtitle=""):
    slide = new_slide(prs)
    title_box(slide, title, size=24)
    if subtitle:
        caption(slide, subtitle, 0.5, 0.78, 12.3, size=13, color=MUTED)
        picture(slide, image, 0.45, 1.2, 12.4, 5.85)
    else:
        picture(slide, image, 0.45, 1.0, 12.4, 6.1)


def carla_record_slide(prs):
    slide = new_slide(prs, "工程1 補足  CARLA Town01 で録画する", size=24)
    text_block(
        slide,
        [
            ("手動走行（既定）", 15, True, WHITE),
            ("start-carla-offroad.ps1。WASD で走り、B で rosbag2 を録る。", 14, False, TEXT),
            ("自動走行（Town01・車線追従）", 15, True, WHITE),
            ("6 カメラ・10 Hz・シミュ時刻で録る。600 フレームで 60 秒ぶん。", 14, False, TEXT),
            ("録ったら姿勢を検証する", 15, True, WHITE),
            ("向きと進行方向が合っていれば POSE_OK。AutoE2E の教師は軌跡なので、ここが崩れた bag は使わない。", 14, False, TEXT),
            ("時間と容量の目安", 15, True, WHITE),
            ("この PC では CARLA が CPU 描画で 1 フレーム約 6 秒。60 秒ぶんの録画に約 1 時間、bag は約 2.8 GB。", 14, False, TEXT),
        ],
        0.45,
        1.0,
        5.6,
        5.6,
    )
    code_panel(
        slide,
        [
            ("# 1) CARLA を Town01 で起動（WSL・compose 外）", True),
            ".\\scripts\\start-carla.ps1 -Mode window -Map Town01",
            "",
            ("# 2) 自動走行で録画（WSL の CARLA 用 venv で実行）", True),
            "python scripts/_record_town01_drive.py 600 --dt 0.1",
            ("#    → RECORD_OK town01_<日時>", True),
            ("#    出力: Autoware_e2e\\datasets\\carla_bags\\", True),
            "",
            ("# 3) 姿勢を検証", True),
            "python scripts\\_check_bag_pose.py <bag フォルダ>",
            ("#    → POSE_OK", True),
            "",
            ("# 4) inbox へ取り込む（ポータル工程1でも可）", True),
            ".\\scripts\\import-carla-bag.ps1 `",
            "  -Source \"datasets/carla_bags/<bag 名>\" `",
            "  -MissionId \"M-CARLA-TOWN01-<日付>\"",
        ],
        6.25,
        1.0,
        6.65,
        5.2,
        size=12,
    )
    caption(
        slide,
        "録画が終わったら CARLA を止めてから取込へ。CARLA を動かしたまま取込を回すと WSL のメモリ（約 15 GB）が足りなくなり、CARLA が強制終了された例があります。",
        0.45,
        6.45,
        12.4,
        height=0.8,
        size=13,
        color=WARN,
    )


def gate_rules_slide(prs):
    table_slide(
        prs,
        "工程9 補足  ゲートの規則",
        ("ゲート", "付けられる status", "知覚・検出・E2E の閾値", "AutoE2E の条件"),
        [
            (
                "smoke",
                "staging のみ",
                "ほぼ素通し（操舵 MAE 2.0 以下など。配線確認用）",
                "親モデルより ADE が改善",
            ),
            (
                "staging",
                "staging のみ",
                "精度 0.70 以上 / 誤検知率 0.20 以下 / mAP@0.5 0.05 以上 / 操舵 MAE 0.45 以下",
                "親より改善、かつ ADE が定速度ベースライン以下",
            ),
            (
                "production",
                "staging / canary / production",
                "精度 0.82 以上 / 誤検知率 0.08 以下 / mAP@0.5 0.20 以上 / 操舵 MAE 0.25 以下",
                "親より改善、かつ ADE が定速度ベースラインの 0.8 倍以下",
            ),
        ],
        (1.6, 2.5, 4.3, 3.9),
        note=(
            "どのゲートも holdout が 0 件なら不合格。署名と完全性検証が付くのは production ゲートだけです（任務モードは training / maintenance のみ）。"
            "ゲートが許可しない昇格先（例: smoke で production）と未定義のゲート名は、ジョブを投入する前に 400 で拒否されます。"
            "値の正本は configs/artifact_policy.yaml。"
        ),
        row_h=1.0,
        size=13,
        note_color=MUTED,
    )


def autoe2e_flow_slide(prs):
    table_slide(
        prs,
        "AutoE2E の通し方（ラベル不要）",
        ("工程", "やること", "実行場所"),
        [
            ("1", "CARLA で録画し、姿勢を検証して inbox へ取り込む", "ホスト（WSL の CARLA）"),
            ("3", "取込（種別 rosbag）。bag 原本も raw に残る", "docker worker"),
            ("4", "データ確認。autoe2e.ready が true になること（12.8 秒以上・カメラ画像・自車位置あり）", "docker worker"),
            ("5–6", "スキップ（人手ラベルは使わない）", "—"),
            ("7", "task=autoe2e、ミッション ID 必須。Town01 は rig を明示して scene を切る（ポータルでは選べない）", "ホスト GPU ワーカー / CLI"),
            ("8", "微調整学習（既定 3 epoch）。指標は ADE / FDE（6.4 秒先）", "ホスト GPU ワーカー"),
            ("9", "ゲート。親モデルと定速度ベースラインに勝てているかを見る", "docker worker"),
            ("10–11", "必要なら軽量化・梱包・同期", "docker worker"),
        ],
        (1.1, 8.0, 3.2),
        note=(
            "ホスト GPU ワーカーは launcher\\MLOPS_gpu_worker.bat。Town01 用の rig は configs/autoe2e/rig.carla-town01.yaml。"
            "CLI なら python -m ugv_mlops.cli autoe2e-build -m <mission> --rig <rig> --no-prepare-pose。"
        ),
        row_h=0.6,
        size=13,
        note_color=MUTED,
    )


def town01_result_slide(prs):
    table_slide(
        prs,
        "実施例  Town01 60 秒を通した結果（2026-11-29）",
        ("工程", "結果"),
        [
            ("録画", "town01_20261129_102509 — 600 フレーム・60 秒・286 m・2.8 GB（録画に約 60 分）"),
            ("姿勢の検証", "POSE_OK — 向きと進行方向のずれは中央値 0.0°、IMU も一致"),
            ("取込", "M-CARLA-TOWN01-20261129 — カメラ 7 フォルダ、画像 840 枚"),
            ("データ確認", "合格 — autoe2e.ready = true（最大 472 サンプル）"),
            ("データセット", "autoe2e-M-CARLA-TOWN01-20261129-v1 — 1 scene・599 フレーム・471 サンプル"),
            ("学習", "3 epoch・49 分 — ADE 0.972 → 0.739 m、FDE 2.500 → 1.749 m（親モデル比で改善）"),
            ("ゲート", "staging 不合格 — ADE 0.739 m > 定速度ベースライン 0.108 m"),
        ],
        (2.2, 10.1),
        note=(
            "不合格は妥当な判定です。1 シーンだけだと検証区間が直線・一定速度になり、「同じ速度で直進する」予測に勝てません。"
            "staging を通すには、曲がり角や加減速を含む複数シーンの録画が必要です。"
        ),
        row_h=0.62,
        size=13,
    )


def ids_slide(prs):
    table_slide(
        prs,
        "画面の場所と初期 ID",
        ("ツール", "URL / 場所", "ID / パスワード"),
        [
            ("ポータル", "http://127.0.0.1:8080", "なし"),
            ("Catalog API", "http://127.0.0.1:8000/docs", "なし"),
            ("MLflow", "http://127.0.0.1:5000", "なし"),
            ("Label Studio", "http://127.0.0.1:8081", "admin@ugv.local / label_change_me"),
            ("SeaweedFS S3", "http://127.0.0.1:9000", "Access Key は .env（コンソールなし）"),
            ("LakeFS", "http://127.0.0.1:8001", "Access Key / Secret は .env（LAKEFS_*）"),
            ("Xtreme1", "http://127.0.0.1:8190", "初回 Sign up（本 compose 外）"),
            ("SALT", "WSL Ubuntu-24.04", "ログインなし"),
        ],
        (2.4, 5.2, 4.7),
        note="値は .env のデモ初期値です。機密区画・本番では起動前に必ず変更してください。",
        row_h=0.6,
    )


def notes_slide(prs):
    slide = new_slide(prs, "運用上の注意")
    items = [
        "知覚（分類・検出）はラベルなしでデータセットを切らない。E2E と AutoE2E は工程5–6をスキップ可。",
        "UNCLASSIFIED 以外のサンプルは解除するまで学習セットに入らない。",
        "公開 rosbag2 デモは短いクリップ確認用。ゲートは smoke。実任務モデルは staging / production。",
        "工程4・5・10 は失敗を隠さない（空 bag / LS 投入失敗 / ONNX 失敗はジョブ failed）。",
        "AutoE2E は 12.8 秒（10 Hz で 129 フレーム）以上の連続走行が必要。短い bag は工程4と版切りで理由つきで止まる。",
        "AutoE2E の版切りと学習はホスト GPU ワーカーが要る。起動するとキューに残ったホスト向けジョブも実行されるので、先に一覧を確認する。",
        "CARLA / TensorRT / SALT / Xtreme1 は本 compose 外。同期実体は data/work/vehicles/<車両>/inbox/。",
        "Xtreme1 の MinIO（:8193/:8194）と本スタックの SeaweedFS（:9000）は別。キーを混ぜない。",
        "ブラウザは http://127.0.0.1:... を使う。Catalog が 404 を返すときは、8000 番を別のアプリが使っていないか確認する。",
        "失敗ジョブはダッシュボードの「最近の動き」か GET /jobs/{id} の error / reasons を見る。",
    ]
    box = slide.shapes.add_textbox(Inches(0.55), Inches(1.05), Inches(12.2), Inches(6.2))
    write_lines(box, [(f"・ {t}", 15, False, TEXT) for t in items], space_after=7)


def end_slide(prs):
    slide = new_slide(prs)
    title_box(slide, "関連資料", top=1.6, size=32)
    box = slide.shapes.add_textbox(Inches(0.7), Inches(2.4), Inches(12), Inches(4.2))
    write_lines(
        box,
        [
            ("docs/pipeline-stages.md　11 工程の定義とスキップ規則", 17, False, TEXT),
            ("docs/diagrams.md　構成図・シーケンス・外部/内部 I/F 正本", 17, False, TEXT),
            ("docs/architecture.md　短い配置参照（層・バケット・連携）", 17, False, TEXT),
            ("schemas/01_catalog.sql　Catalog ER の DDL 正本", 17, False, TEXT),
            ("docs/design-seaweed-lakefs.md　SeaweedFS / LakeFS の役割分担", 17, False, TEXT),
            ("docs/usage.md / docs/autoe2e.md / docs/carla.md", 17, False, TEXT),
            ("docs/setup-windows.md　新しい Windows PC への構築", 17, False, TEXT),
        ],
    )


def build() -> Path:
    prs = Presentation()
    prs.slide_width = W
    prs.slide_height = H
    cover(prs)
    overview(prs)
    changes_slide(prs)
    oss_core_slide(prs)
    oss_extra_slide(prs)
    architecture_slide(prs)
    storage_slide(prs)
    external_if_slide(prs)
    internal_if_slide(prs)
    stage_data_if_slide(prs)
    diagram_slide(
        prs,
        "シーケンス — ジョブ実行の共通骨格",
        "diagrams/seq_job.png",
        "Portal/CLI → Catalog が job を投入。Worker が Postgres job 表から奪取して実行。ファイルは SeaweedFS、学習指標は MLflow。",
    )
    diagram_slide(
        prs,
        "シーケンス — 取込から車載同期まで",
        "diagrams/seq_pipeline.png",
        "工程1–11 の通し。知覚だけ工程5–6で Label Studio。AutoE2E の版切り・学習は host worker。正本は docs/diagrams.md §2。",
    )
    diagram_slide(
        prs,
        "ER — Catalog（Postgres）主要テーブル",
        "diagrams/er_catalog.png",
        "学習の正は Catalog ID。object_uri が SeaweedFS 実体を指す。job / audit_log は横断テーブル。DDL は schemas/01_catalog.sql。",
    )
    start_slide(prs)
    wide_shot(prs, "ダッシュボード — いまやること", "01_dashboard.png", "「いまやること」と工程カードから次の作業に進みます。失敗ジョブと却下モデルは右の「注意」に出ます。")
    wide_shot(prs, "データタブ — 撮りためた中身を見る", "03_data_preview.png", "ミッションを選ぶとカメラ（トピックごと）・時系列・軌跡が出ます。画面は Town01 の 6 カメラ録画。")
    wide_shot(prs, "11 工程フロー", "04_flow_overview.png", "上のカードを押すと、その工程の実行フォームが下に出ます。定義は docs/pipeline-stages.md。")
    shot_slide(
        prs,
        "工程1  シミュでデータを作る（任意）",
        "05_step01_sim_generate.png",
        [
            "Autoware_e2e / CARLA（本 compose 外）で走行を録る。",
            "録った bag は「Autoware 配下の CARLA bag」に出る。",
            "bag を選び「CARLA bag を inbox へ取り込む」。ミッション名は空なら M-CARLA-<bag 名>。",
            "すでに inbox にあるなら、選んで「inbox の bag を確認した」。",
            "実機帰還だけならスキップして工程2へ。",
        ],
        "録画の手順は次のスライド。詳細は docs/carla.md。",
    )
    carla_record_slide(prs)
    shot_slide(
        prs,
        "工程2  帰還／シミュ結果を置く",
        "06_step02_collect.png",
        [
            "ホストの data\\inbox\\<mission_id>\\ にコピーします。",
            "ROS2 bag（metadata.yaml + .db3 / .mcap）でも、展開済み画像でも可。",
            "ポータルでフォルダを再読込して、一覧に出たことを確認。",
            "サンプル bag は M-AVBAG-001（公開 CostNav を短く切ったもの）。",
            "確認できたら「取込へ進む」。",
        ],
        "inbox はまだ Catalog に入る前の置き場です。",
    )
    shot_slide(
        prs,
        "工程3  カタログへ取り込む",
        "07_step03_ingest.png",
        [
            "inbox のフォルダを選ぶ（または名前を入力）。",
            "種別は dropzone（自動判定）でよい。bag なら rosbag。",
            "「取込を実行」→ ジョブが completed になるまで待つ。",
            "中ではコピー → パース（JPEG / LiDAR / cmd_vel / odom）→ SeaweedFS 保管 → LakeFS commit。",
            "カメラはトピックごとに別フォルダ（front、front_left …）。",
            "データタブでカメラが出れば成功。",
        ],
        "LakeFS への commit に失敗するとジョブは failed になります。",
    )
    shot_slide(
        prs,
        "工程4  取込データを確認する",
        "08_step04_data_qa.png",
        [
            "ミッションを選び「取込内容を確認して合格」（POST /data-qa）。",
            "カメラ・cmd_vel・サンプル件数を検査。空・未取込はジョブ failed。",
            "知覚なのにカメラなしも不合格。",
            "ジョブ結果に、このミッションで進める道（知覚 / E2E / AutoE2E）が出る。",
            "AutoE2E は 12.8 秒以上の走行・カメラ画像・自車位置（odom 等）が必要。足りないときは理由が出る。",
        ],
        "AutoE2E 不可は警告どまり（知覚や E2E には使えるため）。判定はジョブ結果の autoe2e に出ます。",
    )
    shot_slide(
        prs,
        "工程5  ラベルを付ける（ツールを選ぶ）",
        "09_step05_annotate.png",
        [
            "ミッションを選ぶ。",
            "アノテーションツールを選ぶ。",
            "  ・Label Studio … 画像クラス / bbox",
            "  ・SALT … LiDAR 点群（WSL GUI）",
            "「作業データを出す」で data\\annotate に書き出す。",
            "SALT の結果 jsonl は「結果を Catalog に戻す」。",
            "E2E と AutoE2E は工程5–6をスキップして工程7へ。",
        ],
        "知覚はラベル必須。未ラベルのまま obstacle_cls / detection は切れません。",
    )
    shot_slide(
        prs,
        "工程5  Label Studio（画像）",
        "19_labelstudio.png",
        [
            "ツールに Label Studio を選んで投入する。",
            "http://127.0.0.1:8081 でログイン。",
            "プロジェクト UGV-obstacle-cls。",
            "クラスは clear / obstacle / person。",
            "投入失敗時はジョブが failed（ソフト成功しない）。",
            "データセット構築時に Catalog が export して annotation へ戻す。",
        ],
        "admin@ugv.local / label_change_me（デモ初期値）",
    )
    shot_slide(
        prs,
        "工程5  SALT（点群）",
        "10_step05_salt.png",
        [
            "ツールに SALT を選ぶ。",
            "点群が data\\annotate\\<mission>\\lidar に .pcd で出る。",
            "WSL Ubuntu-24.04、conda 環境 SALT で GUI を開く。",
            "塗った結果を export.jsonl（各行 sample_id + label_json）に書く。",
            "工程5の「結果を Catalog に戻す」。",
        ],
    )
    shot_slide(
        prs,
        "工程6  ラベル・センサを突き合わせ確認",
        "11_step06_label_review.png",
        [
            "確認用データを出し、http://127.0.0.1:8190（Xtreme1）を開く。",
            "カメラと点群を突き合わせる（Freespace マスクには使わない）。",
            "「確認完了として記録」で監査を残してから版切り。",
            "E2E と AutoE2E はスキップ可。",
        ],
    )
    shot_slide(
        prs,
        "工程7  学習用データセットを切る",
        "12_step07_dataset.png",
        [
            "データセット ID と表示名を入れる。",
            "タスクを選ぶ。",
            "  ・obstacle_cls … 知覚分類（ラベル必須）",
            "  ・detection … YOLOX（bbox）",
            "  ・e2e … カメラ + cmd_vel（人手ラベル不要）",
            "  ・autoe2e … bag から scene 切出し（次のスライド）",
            "ミッション ID を入れるとミッション単位に絞れる。",
            "「データセットを生成」。版 ID を控える。",
        ],
        "版は SeaweedFS に保存され、LakeFS に commit されます。",
    )
    shot_slide(
        prs,
        "工程7  AutoE2E のデータセットを切る",
        "13_step07_dataset_autoe2e.png",
        [
            "タスクに autoe2e を選ぶ。前提（Autoware_e2e・rig・学習環境）の確認結果が下に出る。",
            "ミッション ID は必須。bag 原本から scene を切り出す。",
            "先に launcher\\MLOPS_gpu_worker.bat を起動しておく（ホストで実行されるジョブ）。",
            "bag が 12.8 秒に満たないと、切出しを回す前に理由つきで止まる。",
            "この画面では rig を選べない。既定の rig（画面の rig= の行）が使われる。",
            "Town01 の 6 カメラ録画は、CLI の --rig か API の autoe2e_rig で configs/autoe2e/rig.carla-town01.yaml を指定する。",
        ],
        "rig のカメラ位置・向きが実際と違うと学習が崩れます。Town01 を既定の rig のまま切らないでください。",
    )
    shot_slide(
        prs,
        "工程8  学習する",
        "14_step08_train.png",
        [
            "データセット版を選ぶ。",
            "学習段は前線 S3（既定）または後方 S4。",
            "「学習を実行」。run_id を控える。",
            "指標は MLflow http://127.0.0.1:5000",
            "  分類=精度、検出=mAP@0.5、E2E=mae_steer / mae_speed、AutoE2E=ADE / FDE。",
            "AutoE2E はホスト GPU ワーカーで実行。60 秒ぶんの 1 シーン・3 epoch で約 50 分。",
        ],
        "holdout の実数と、評価に使った split（eval_split）が指標に残ります。",
    )
    wide_shot(prs, "MLflow — 学習指標", "20_mlflow.png", "実験 ugv-obstacle-cls / ugv-e2e / ugv-yolox / ugv-autoe2e。run を開いて metrics を確認します。")
    shot_slide(
        prs,
        "工程9  評価して通す（ゲート）",
        "15_step09_gate.png",
        [
            "学習 run を選ぶ。",
            "ゲートは staging / production / smoke（デモ短クリップ）。",
            "「ゲートを実行」。通ると model_id が付く（production は署名つき）。",
            "閾値と実アーティファクトサイズを configs/artifact_policy.yaml で検査。",
            "smoke 合格後の status は staging（梱包可能）。",
            "不合格なら reasons を読んでデータを足すか閾値を見直す。",
        ],
        "ゲートごとの昇格先と条件は次のスライド。",
    )
    gate_rules_slide(prs)
    shot_slide(
        prs,
        "工程10  モデルを軽量化する",
        "16_step10_lighten.png",
        [
            "S3/S4: ONNX。S1（車載）: adapter（onnx は不可）。",
            "変換失敗はジョブ failed。偽の軽量成果物は作らない。",
            "既に同じ kind ならスキップして工程11へ。",
            "TensorRT エンジン化は車載／Autoware 側（本スタック外）。",
        ],
    )
    shot_slide(
        prs,
        "工程11  梱包して UGV へ同期",
        "17_step11_package_sync.png",
        [
            "対象段に合うモデルだけ一覧に出る（S1 は小さい kind）。",
            "「梱包して同期」→ SeaweedFS の zip → チャンクで車両 inbox へ実書き込み。",
            "完了ファイル: data\\work\\vehicles\\<車両>\\inbox\\<package>.zip（sha256 検証）。",
            "全部送れると acked。失敗時はロールバック。OS イメージ更新とは分ける。",
        ],
    )
    shot_slide(
        prs,
        "デプロイ後 — 課題を追跡する",
        "18_issues.png",
        [
            "課題タブで、デプロイ済みモデルに紐づけて起票。",
            "着手 → 解決（または対応しない / 再オープン）。",
            "ダッシュボードの「未解決課題」から同じ一覧に入れる。",
            "再現データは inbox に戻して工程3から再学習できる。",
        ],
    )
    autoe2e_flow_slide(prs)
    town01_result_slide(prs)
    wide_shot(
        prs,
        "一気通貫の確認（デモ）",
        "01_dashboard.png",
        "ポータル右上: 知覚デモ / E2Eデモ / YOLOXデモ / rosbag2デモ。rosbag2 は公開 CostNav を inbox の M-AVBAG-001 に載せて E2E まで回します。",
    )
    ids_slide(prs)
    notes_slide(prs)
    end_slide(prs)
    OUT.parent.mkdir(parents=True, exist_ok=True)
    prs.save(str(OUT))
    print("wrote", OUT, OUT.stat().st_size, "slides", len(prs.slides))
    return OUT


if __name__ == "__main__":
    build()
