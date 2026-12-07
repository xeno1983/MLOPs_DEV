# パイプライン工程（11）とツール連動

ポータルの工程カードと Catalog の契約を固定する。起動・日常操作は [usage.md](usage.md)、**学習タスク一覧**は [tasks.md](tasks.md)、四脚との層対応は [workflow.md](workflow.md)、内部配線は [design.md](design.md)、**進捗ガント**は [gantt.md](gantt.md)。

旧 8 工程（置く → 取込 → ラベル → 版切り → 学習 → ゲート → 梱包 → 同期）に、**シミュ生成・取込確認・ラベル確認・軽量化** を足した。

---

## フェーズ

| フェーズ | 工程 | 目的 |
|----------|------|------|
| 取得 | 1–4 | シミュ／実機データを inbox → Catalog へ入れ、中身を確認する |
| ラベル | 5–6 | 知覚ラベルを付け、Xtreme1 で照合する（E2E はスキップ可） |
| 学習 | 7–9 | データセット作成 → 学習 → 評価（オフライン指標＋任意で CARLA 閉ループ）→ ゲート署名 |
| 配備 | 10–11 | 軽量化 → パッケージを UGV へ送る |

```mermaid
flowchart TB
  subgraph acquire [取得]
    S1[1_sim_generate]
    S2[2_collect]
    S3[3_ingest]
    S4[4_data_qa]
  end
  subgraph label [ラベル]
    S5[5_annotate]
    S6[6_label_review]
  end
  subgraph learn [学習]
    S7[7_dataset]
    S8[8_train]
    S9[9_gate]
  end
  subgraph deploy [配備]
    S10[10_lighten]
    S11[11_package_sync]
  end
  S1 -->|bag_to_inbox| S2
  S2 --> S3 --> S4
  S4 -->|perception| S5 --> S6
  S4 -->|e2e_cmd_vel| S7
  S6 --> S7 --> S8 --> S9 --> S10 --> S11
```

---

## 工程一覧

| # | id | タイトル | 主ツール | Catalog 契約 | 実処理 |
|---|-----|----------|----------|--------------|--------|
| 1 | `sim_generate` | シミュレータでデータを作る | Autoware_e2e / CARLA（compose 外）。**既定は** `start-carla-offroad.ps1`（ROS 無し WASD+bag）。代替: mining_sim + ros2 bag | `POST /carla/launch` → import → `POST /pipeline/sim-generate` | **mission_id + bag 実体**必須。失敗は工程を進めない。詳細 [carla.md](carla.md) |
| 2 | `collect` | 実機・シミュのデータを置く | `data/inbox` | ホスト FS | オペレータがコピー（API 書込なし） |
| 3 | `ingest` | カタログへ取り込む | Catalog / Worker / SeaweedFS / LakeFS | `POST /ingest` | パース・SeaweedFS・LakeFS commit |
| 4 | `data_qa` | 取込データを確認する | データタブ + preview | `POST /data-qa` | カメラ/action/件数検査。不合格はジョブ失敗 |
| 5 | `annotate` | ラベルを付ける | Label Studio / SALT / SAM | `POST /annotate/init` | dump＋LS 投入（失敗はジョブ失敗）。E2E スキップ可 |
| 6 | `label_review` | ラベルとセンサを照合する | Xtreme1 `:8190` | `POST /label-review` | ラベル or cmd_vel 必須。監査 |
| 7 | `dataset` | 学習用データセットを作る | SeaweedFS `datasets` + LakeFS | `POST /datasets/build` | データセット版の作成（`mission_id` で絞り可） |
| 8 | `train` | 学習する | MLflow + Worker | `POST /train` | 実学習 |
| 9 | `gate` | 評価して合格にする | オフライン指標 +（e2e/autoe2e）CARLA 閉ループ + 署名 | `POST /sim-eval` → `POST /gate` | 学習指標／holdout に加え、走行系は CARLA 評価を推奨。合格したものだけ署名。シミュは工程1（データ生成）とは別用途 |
| 10 | `lighten` | モデルを軽量化する | Worker | `POST /models/export` | ONNX/adapter。失敗は偽成功しない。S1 は adapter 等 |
| 11 | `package_sync` | パッケージを UGV へ送る | SeaweedFS + chunk | `/packages` → `/sync` → `/chunk` | zip 作成後、`data/work/vehicles/<車両>/inbox/` へ実書き込み |

---

## スキップ規則

| 条件 | スキップしてよい工程 |
|------|----------------------|
| 実機データのみ（シミュなし） | 1 |
| `task=e2e`（cmd_vel が教師） / `task=autoe2e`（scene 切出し） | 5, 6 |
| 成果物が既に `onnx` / `adapter` で対象段のサイズ制限内 | 10 |
| 公開デモ（smoke） | 1 と、必要なら 10。ゲートは `smoke` |

知覚（`obstacle_cls` / `detection`）で 5–6 を飛ばすと版切りが失敗するか、未ラベルのまま学習品質が落ちる。

---

## ツール連動

```mermaid
flowchart LR
  subgraph external [compose外]
    CARLA[CARLA_Autoware]
    SALT[SALT_GUI]
    XT[Xtreme1]
    TRT[TensorRT_車載]
  end
  subgraph core [本スタック]
    IN[inbox]
    CAT[Catalog_Worker]
    SW[SeaweedFS]
    LK[LakeFS]
    LS[LabelStudio]
    MF[MLflow]
    PORT[Portal]
  end
  CARLA -->|rosbag2| IN
  IN --> CAT
  CAT --> SW
  CAT -->|commit| LK
  LK -->|blockstore| SW
  CAT --> LS
  CAT --> MF
  PORT --> CAT
  CAT -->|annotate_dump| SALT
  CAT -->|annotate_dump| XT
  CAT -->|onnx_artifact| SW
  SW -->|package_zip| CAT
  CAT -->|chunk_sync| UGV[UGV]
  UGV -.->|optional| TRT
```

| 区間 | 連動 | 備考 |
|------|------|------|
| CARLA 起動 → inbox | `POST /carla/launch`（host）→ bags → `POST /carla/import` | 詳細は [carla.md](carla.md)。compose に CARLA を載せない |
| ingest → data_qa | preview 検査。不合格はジョブ失敗 | 知覚はカメラ必須。E2E は action/cmd_vel |
| annotate → label_review | Xtreme1 は確認専用工程 | Freespace マスクには使わない |
| gate → lighten | 合格モデルから ONNX/adapter を別 `model_version` に登録 | 段ホワイトリストは `artifact_policy.yaml`。S1+onnx は拒否 |
| lighten → package_sync | 梱包は許可 kind のみ。同期は車両 inbox へ実ファイル | 配送先: `data/work/vehicles/<車両>/inbox/*.zip`。TensorRT は車載側 |

---

## シミュ（工程1）の手順概要

詳細は [carla.md](carla.md) / [diagrams.md](diagrams.md)。

1. **推奨:** `.\scripts\start-carla-offroad.ps1`（初回は `setup-carla-offroad.ps1`）。WASD 走行、`B` で rosbag2。Mine_01 未導入時は Town07。
2. **代替:** `POST /carla/launch`（host worker）で server / mining_sim → `ros2 bag record`。
3. ポータル工程1で bag を選び「CARLA bag を inbox へ取り込む」（`POST /carla/import`）。または手動で `data/inbox/<mission>/` にコピー。
4. 「inbox の bag を確認した」で監査。実機のみなら工程1スキップして工程2へ。
5. 工程3 ingest 以降は実機帰還と同じ取込線。

E2E なら bag に `/cmd_vel`（または同等）を含める。AutoE2E 向けは image+odometry+speed で可。知覚なら工程5で人手ラベルが必要。

---

## 同期の置き場（工程11）

Catalog は SeaweedFS の package zip を読み、チャンクごとにホスト側の車両 inbox へ書き込む（実車リンクの代わりのオンプレ配送バッファ）。

```
data/work/vehicles/<vehicle_id>/inbox/<package_id>.zip
```

完了時に sha256 を検証する。失敗時は `rolled_back`。

---

## やらないこと

- CARLA / Genesis / TensorRT を本 `docker-compose.yml` に追加しない
- ゲート前の未署名フル重みを軽量化成果物として本番同期しない
- ONNX 変換失敗を「成功した軽い成果物」として登録しない
- 「確認」を Grafana 監視に置き換えない
