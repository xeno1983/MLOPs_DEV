# 新規学習タスク / モデル追加手順

既存タスクの一覧・確認方法は [tasks.md](tasks.md)。本書は **新しい `dataset.task` を足すとき** と、**既存タスクのまま新しいモデル種別・学習器を足すとき** の手順と API を固定する。

---

## 1. まず決めること

| 決定事項 | 選択肢の例 | 影響箇所 |
|----------|------------|----------|
| `task` 文字列（正） | `freespace`, `lidar_sem`, … | Catalog `dataset.task`、全分岐のキー |
| 別名（任意） | `yolox` → `detection` のように API で受け付ける別名 | `dataset.build_dataset` / `train_from_dataset` / gate |
| 教師の種類 | `class` / `bbox` / action 系列 / bag 切出し / 新規 | 工程5–6 の要否、eligible 条件 |
| データ format | `imagefolder`, `coco-detection-v1`, 新規 `*-v1` | 版 zip の中身、学習ローダ |
| 成果物 `artifact_kind` | `joblib` / `full_weights` / `onnx` / `adapter` | `configs/artifact_policy.yaml` の段ホワイトリスト |
| ゲート主指標 | `accuracy`, `map50`, `mae_*`, `ade_*`, 新規キー | `gate.py` + `gates.*` 閾値 |
| 実行場所 | Docker worker（既定） / **host GPU** | `jobs.runner_for` |
| 学習段 | 通常 `S3`/`S4`。車載適応だけなら `S1`/`S2` | `stages` と梱包 |

既存4タスクに寄せられるなら **新 task を増やさず**、クラス・重み・params だけ変える方が安全（§3）。

---

## 2. データが流れる道筋（共通）

```text
inbox / bag
  → POST /ingest （工程3）
  → POST /data-qa （工程4）
  → （必要なら）annotate / label-review （工程5–6）
  → POST /datasets/build  task=<新task> （工程7）  → dataset_version_id
  → POST /train           dataset_version_id=… （工程8） → run_id + metrics + artifact
  → POST /gate            run_id=… （工程9） → model_id + status
  → （e2e/autoe2e 推奨）POST /sim-eval
  → POST /models/export または POST /packages → POST /sync （工程10–11）
```

版切り〜学習の **正の分岐点**:

| 段 | 入口関数 | ファイル |
|----|----------|----------|
| 版切り | `build_dataset(task=…)` | `src/ugv_mlops/dataset.py` → タスク別 `build_*` |
| 学習 | `train_from_dataset(dataset_version_id)` | `src/ugv_mlops/train.py` → タスク別 `train_*` |
| ゲート | `evaluate_and_promote(run_id, …)` | `src/ugv_mlops/gate.py`（metrics キーで分岐） |
| ワーカー | `runner_for(kind, payload)` | `src/ugv_mlops/jobs.py` |

Catalog に残る鎖（削除やリネージの単位）:

`mission` → `learning_sample` → `annotation` / `dataset_item` → `dataset_version` → `training_run` → `model_version` → `update_package` → `sync_transaction`

---

## 3. パターン別のやり方

### A. 既存 task のまま「新しいモデル」を学習する（推奨・最小）

例: 同じ `obstacle_cls` でデータ版を増やして再学習、または `autoe2e` の epochs を変える。

1. データを inbox → ingest →（必要ならラベル）。
2. `POST /datasets/build` で **新しい `dataset_version_id`** を切る（同じ `dataset_id` で version が上がる）。
3. `POST /train` → `POST /gate`。
4. ポータル工程7–9でも同じ。

API 例:

```http
POST /api/datasets/build
Content-Type: application/json

{
  "dataset_id": "ds-obstacle-01",
  "name": "obstacle v2",
  "task": "obstacle_cls",
  "mission_ids": ["M-EXAMPLE-001"],
  "sample_ids": null
}
```

```http
POST /api/train
Content-Type: application/json

{
  "dataset_version_id": "<上の結果の id>",
  "stage": "S3",
  "params": null
}
```

```http
POST /api/gate
Content-Type: application/json

{
  "run_id": "<train の run_id>",
  "gate_name": "staging",
  "target_status": "staging",
  "mission_mode": "training"
}
```

`autoe2e` だけ `params` と host worker が必要:

```json
{
  "dataset_version_id": "…",
  "stage": "S3",
  "params": { "epochs": 3, "stride": 5, "accum_steps": 8, "extra": "" }
}
```

ホストで `launcher/MLOPS_gpu_worker`（または `python -m ugv_mlops.host_worker`）を起動しておく。

---

### B. 既存 task でクラス・閾値・許可成果物だけ変える

| 変更 | 触る場所 |
|------|----------|
| 分類クラス追加 | Label Studio 設定、`configs/artifact_policy.yaml` → `tasks.obstacle_cls.classes`、`train.py` の `CLASSES`、新ラベルで新 `dataset_version` |
| ゲート閾値 | `artifact_policy.yaml` → `gates.smoke|staging|production` |
| 段で許す成果物 | 同ファイル `stages.S1…S4.allowed_artifacts` |
| 検出クラス宣言 | `tasks.detection.classes`（※現行 YOLOX デモは COCO80 重み固定。任務クラスだけの学習は未配線） |

コード分岐は増やさない。**必ず新しい dataset_version で学習し直す**（旧版 ID は残す）。

---

### C. 新しい `task` を追加する（本手順の本体）

チェックリスト（上から順に実装・配線する）:

1. **名前と契約を文書化** — [tasks.md](tasks.md) に1行追加、本ファイルの想定を書く。
2. **ポリシー** — `configs/artifact_policy.yaml` の `tasks.<name>` と、必要なら `gates.*` に指標キーを追加。
3. **版切り `build_*`** — 新モジュールまたは既存に関数追加。戻り値は少なくとも:
   - Catalog に `dataset` / `dataset_version` を INSERT（`format`, `object_uri`, `sha256`, `stats_json`）
   - zip 等を SeaweedFS へ `put_file`（`s3://datasets/…`）
   - LakeFS 連携は既存と同様 `attach_dataset_remotes` / commit（fail-closed）
4. **`dataset.build_dataset` に分岐追加** — `task in {…}` で `build_*` を呼ぶ。別名セットもここで吸収。
5. **eligible（工程7の木）** — `list_eligible_sources`（`dataset.py`）に「その task で版切り可能なサンプル／ミッション」条件を追加。ポータルの階層選択がこれに依存する。
6. **学習 `train_*`** — 成果物を Seaweed `models/` に置き、`training_run` に `run_id`（MLflow と揃える）、`task`, `metrics_json`, `artifact_uri` を書く。戻りに `artifact_kind` を含める。
7. **`train.train_from_dataset` に分岐追加**
8. **ゲート** — `gate.py` で新 metrics キーを評価。既存は `map50` / `mae_*` / `ade_*` / それ以外→`accuracy`。新指標なら明示分岐を足す。
9. **ワーカー** — GPU 必須なら `jobs.AUTOE2E_TASKS` 相当の集合に入れ、`runner_for` で `host` を返す。host 側 venv に依存が入っていること。
10. **API** — 通常は既存 `POST /datasets/build` と `POST /train` で足りる。専用前提チェックが必要なら `/…/status` を追加（`/autoe2e/status` が先例）。
11. **ポータル** — `DatasetStep.tsx` の `TASK_META` と Select 選択肢、必要なら Train/Gate の注意文、`flow-options` の `suggested_task` ロジック。
12. **デモ（任意）** — `POST /demo-*` + `jobs` の `demo_*` ハンドラ。
13. **単体テスト** — 最小 fixture で build→train→gate の分岐を1本通す（`tests/`）。
14. **docs** — [tasks.md](tasks.md) 早見表、必要なら [dataset.md](dataset.md) / [annotation.md](annotation.md)。

実装の型（obstacle_cls をコピー元にすると早い）:

| 成果物 | 参考実装 |
|--------|----------|
| ImageFolder + joblib | `dataset.build_dataset` 既定経路 + `train.train_obstacle_classifier` |
| COCO + 重みファイル | `detect_dataset.build_detection_dataset` + `yolox_train.train_yolox` |
| records.jsonl + 回帰 | `e2e.build_e2e_dataset` + `e2e.train_e2e` |
| 外部ツール + host GPU | `autoe2e.build_autoe2e_dataset` + `autoe2e.train_autoe2e` |

---

## 4. API リファレンス（タスク追加で触るもの）

ベース URL: Catalog `http://127.0.0.1:8000`（ポータルからは `/api` 経由）。認証は現状なし（LAN 前提）。

### 4.1 データ準備

| Method | Path | 役割 |
|--------|------|------|
| `GET` | `/inbox` | 受け渡しフォルダ一覧 |
| `POST` | `/ingest` | `{ "path", "source_type" }` → job |
| `POST` | `/data-qa` | `{ "mission_id", "confirm", "note" }` |
| `POST` | `/annotate/init` | Label Studio 等へ投入 |
| `POST` | `/annotate/import` | マスク等の取込 |
| `POST` | `/label-review` | 人手確認 ack |
| `GET` | `/data/missions` | 走行一覧 |
| `GET` | `/data/missions/{id}` | プレビュー |
| `GET` | `/samples?limit=` | サンプル一覧 |

### 4.2 版切り・学習・ゲート

| Method | Path | Body 要点 | 結果 |
|--------|------|-----------|------|
| `GET` | `/datasets/eligible?task=&mission_id=` | — | 版切り可能な missions / versions / files |
| `POST` | `/datasets/build` | `dataset_id`, `name`, **`task`**, `mission_id` または `mission_ids` / `sample_ids`, `autoe2e_rig?` | job → `dataset_version_id` |
| `GET` | `/datasets` | — | 版一覧 |
| `POST` | `/train` | **`dataset_version_id`**, `stage?`, `params?` | job → `run_id`, metrics, artifact |
| `POST` | `/gate` | **`run_id`**, `gate_name`, `target_status`, `mission_mode` | `model_id`, pass/fail, reasons |
| `POST` | `/sim-eval` | `run_id`, `mode`, CARLA オプション | 閉ループ証跡（現状 gate 必須ではない） |
| `GET` | `/jobs/{id}` | — | 状態・result_json |
| `GET` | `/jobs/{id}/progress` | — | 長時間（主に autoe2e）進捗 |
| `GET` | `/flow-options` | — | ポータル用: datasets / runs / models / `suggested_task` / `autoe2e_rigs` |

`DatasetReq` / `TrainReq` / `GateReq` の定義は `src/ugv_mlops/api.py`。

### 4.3 モデル配備

| Method | Path | Body 要点 |
|--------|------|-----------|
| `GET` | `/models` | 登録モデル一覧 |
| `POST` | `/models/export` | 軽量化ジョブ起動など（工程10） |
| `POST` | `/packages` | `{ "model_id", "target_stage" }` |
| `POST` | `/sync` | `{ "package_id", "vehicle_id" }` |
| `POST` | `/sync/{tx_id}/chunk` | チャンク送信 |
| `GET` | `/sync` | 配送一覧 |

### 4.4 タスク固有の先例

| Method | Path | 用途 |
|--------|------|------|
| `GET` | `/autoe2e/status` | Autoware 前提チェック |
| `GET` | `/missions/{id}/autoe2e` | ミッションの autoe2e 準備状況 |
| `POST` | `/demo` | obstacle_cls 短縮デモ |
| `POST` | `/demo-e2e` / `/demo-rosbag` | e2e |
| `POST` | `/demo-yolox` | detection |

新 task で「前提が複雑」なら `/<task>/status` を同じパターンで追加する。

---

## 5. ゲート指標の契約

`evaluate_and_promote` は `training_run.metrics_json` を読む。

| 条件（概略） | 見るキー | 閾値の場所 |
|--------------|----------|------------|
| autoe2e 系 task | `ade_6p4s_m`, `fde_6p4s_m`, `improved_over_parent`, … | `gates.*.require_improved_over_parent` 等 |
| metrics に `map50` | `map50` | `min_map50` |
| metrics に `mae_steer` | `mae_steer`, `mae_speed` | `max_mae_steer` / `max_mae_speed` |
| それ以外（分類） | `accuracy`, `false_positive_rate` | `min_accuracy` / `max_false_positive_rate` |
| 共通 | `n_test`（holdout） | `require_holdout` |
| production | 署名・integrity | `require_signature` / `require_integrity` |

**新指標を足すとき**は、学習側がキーを書き、`gate.py` に分岐を足し、`artifact_policy.yaml` の全ゲート段に閾値を入れる。`artifact_kind` は学習段の `allowed_artifacts` に入っていること（例: `full_weights` は S1 不可）。

昇格先 `target_status` はゲートの `allowed_target_status` に含まれている必要がある（smoke で production は拒否）。

---

## 6. ポータル配線

| 画面 | ファイル | 追加内容 |
|------|----------|----------|
| 工程7 | `services/portal-app/src/pages/flow/steps/DatasetStep.tsx` | `TASK_META`、Select の task 選択肢、専用 UI（rig 等） |
| 工程8 | `TrainStep.tsx` | host 必須の注意、params UI（任意） |
| 工程9 | `GateStep.tsx` | 指標の説明（任意） |
| 選択肢の種 | `GET /flow-options` | `suggested_task` のヒューリスティック |

ビルド: `scripts/portal-build.ps1` または `services/portal-app` で `npm run build`（成果物は `services/portal/react/`、gitignore）。

---

## 7. 受け入れチェック（新 task 一式）

- [ ] `POST /datasets/eligible?task=<新>` が空でない（または理由が分かる）
- [ ] `POST /datasets/build` が completed、LakeFS commit 成功、`GET /datasets` に版が出る
- [ ] `POST /train` が正しい runner（docker/host）で completed、MLflow に run、`training_run` 行がある
- [ ] `POST /gate` が閾値どおり pass/fail、`model_version` が作られる（fail 時は rejected 等）
- [ ] `artifact_kind` が段ポリシーに合う（S3/S4 など）
- [ ] ポータル工程7で task を選べ、版切り〜学習まで UI から通る
- [ ] [tasks.md](tasks.md) 早見表と本手順の差分がない
- [ ] （任意）`POST /demo-<x>` または CI 用最小 fixture

---

## 8. よくある落とし穴

| 症状 | 原因の目安 |
|------|------------|
| 版切りは成功するが学習が obstacle_cls になる | `train_from_dataset` に分岐を足し忘れ（未知 task は分類に落ちる） |
| eligible が常に空 | `list_eligible_sources` のラベル／modality 条件不足 |
| host ジョブが永遠に queued | GPU host worker 未起動、または `runner_for` 未設定 |
| gate が常に fail | metrics キー名不一致、`n_test=0` で holdout 必須、閾値が厳しすぎる |
| package / lighten 失敗 | `artifact_kind` が段ホワイトリスト外 |
| ポータルに task が無い | `TASK_META` / Select 未更新、ビルド未反映 |

---

## 9. 関連

- [tasks.md](tasks.md) — いま動く4タスクの正本
- [dataset.md](dataset.md) — inbox / labels / bag 契約
- [annotation.md](annotation.md) — 工程5–6
- [pipeline-stages.md](pipeline-stages.md) — 11工程
- [autoe2e.md](autoe2e.md) — host GPU タスクの先例
- `configs/artifact_policy.yaml` — 段・ゲート・tasks 宣言
- `src/ugv_mlops/{dataset,train,gate,jobs,api}.py` — 分岐の実装正本
