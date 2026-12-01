# 操作手順書（画面つき）

| 成果物 | 説明 |
|--------|------|
| [UGV_MLOps_データ取込からデプロイ手順.pptx](UGV_MLOps_データ取込からデプロイ手順.pptx) | ポータル 11 工程の操作手順（知覚 / 検出 / E2E / AutoE2E）。利用 OSS・構成・ツール間データ I/F、シーケンス図・ER 図、CARLA Town01 録画、ゲート規則、Town01 実施例を含む |
| `screens/` | PPT に載せるキャプチャ |
| `screens/diagrams/` | Mermaid から起こしたシーケンス / ER の PNG |
| `mermaid/` | 図のソース（`.mmd`）。正本の詳細は [../diagrams.md](../diagrams.md) |

工程の契約・スキップ規則は [../pipeline-stages.md](../pipeline-stages.md)。構成図と外部/内部 I/F の正本は [../diagrams.md](../diagrams.md)。短い配置参照は [../architecture.md](../architecture.md)。文章だけの手順は [../usage.md](../usage.md)。AutoE2E は [../autoe2e.md](../autoe2e.md)、CARLA は [../carla.md](../carla.md)。新規 PC 構築は [../setup-windows.md](../setup-windows.md)。

## 再生成

```powershell
cd C:\Users\xeno1\MLOPS
# 図を直したとき（Node.js + Chrome が必要）
python scripts/render-procedure-diagrams.py
python scripts/build-procedure-pptx.py
```

版の日付は `scripts/build-procedure-pptx.py` の `EDITION`。

## キャプチャを撮り直す

中核スタックを起動した状態で（Chrome と `playwright` が必要）:

```powershell
python scripts/capture-procedure-screens.py `
  --mission M-CARLA-TOWN01-20261129 `
  --dataset-version autoe2e-M-CARLA-TOWN01-20261129-v1
python scripts/build-procedure-pptx.py
```

`--mission` はデータタブと各工程のフォームで選ぶミッション、`--dataset-version` は工程8で選ぶ版、`--experiment` は MLflow で開く実験（既定 `ugv-autoe2e`）。ファイル名は両スクリプトで揃えてある（`05_step01_…` 〜 `17_step11_…`）。Xtreme1 は起動していなければ飛ばす。
