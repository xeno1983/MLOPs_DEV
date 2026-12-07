export type OssTool = {
  key: string;
  name: string;
  url: string;
  blurb: string;
  role: string;
  steps: string[];
  core: boolean;
  ui: boolean;
  profile?: "full";
};

/** Host-facing deep links for OSS UIs (Phase0 registry, React port). */
export const OSS_HUB: OssTool[] = [
  {
    key: "catalog",
    name: "Catalog API",
    url: "http://127.0.0.1:8000/docs",
    blurb: "ジョブとメタデータの中枢",
    role: "上級者向け仕様",
    steps: [],
    core: true,
    ui: true,
  },
  {
    key: "mlflow",
    name: "MLflow",
    url: "http://127.0.0.1:5000",
    blurb: "学習指標・実験・モデル",
    role: "工程8・9で実験を見る",
    steps: ["train", "gate"],
    core: true,
    ui: true,
  },
  {
    key: "lakefs",
    name: "LakeFS",
    url: "http://127.0.0.1:8001",
    blurb: "データ版（Git 風）",
    role: "データセット版を確認",
    steps: ["ingest", "dataset"],
    core: true,
    ui: true,
  },
  {
    key: "labelstudio",
    name: "Label Studio",
    url: "http://127.0.0.1:8081",
    blurb: "画像クラス / bbox",
    role: "工程5でラベル付け",
    steps: ["annotate"],
    core: true,
    ui: true,
  },
  {
    key: "seaweed",
    name: "SeaweedFS S3",
    url: "http://127.0.0.1:9000",
    blurb: "bag・センサ・データセット",
    role: "コンソールなし（S3 API）",
    steps: [],
    core: true,
    ui: false,
  },
  {
    key: "xtreme1",
    name: "Xtreme1",
    url: "http://127.0.0.1:8190",
    blurb: "カメラと点群の確認",
    role: "工程6の確認（任意）",
    steps: ["label_review"],
    core: false,
    ui: true,
  },
  {
    key: "gitea",
    name: "Gitea",
    url: "http://127.0.0.1:3000",
    blurb: "学習コード",
    role: "コード保管（full）",
    steps: [],
    core: false,
    profile: "full",
    ui: true,
  },
  {
    key: "grafana",
    name: "Grafana",
    url: "http://127.0.0.1:3001",
    blurb: "監視ダッシュボード",
    role: "ホスト/コンテナ監視（full）",
    steps: [],
    core: false,
    profile: "full",
    ui: true,
  },
  {
    key: "prometheus",
    name: "Prometheus",
    url: "http://127.0.0.1:9090",
    blurb: "メトリクス",
    role: "スクレイプ確認（full）",
    steps: [],
    core: false,
    profile: "full",
    ui: true,
  },
];

export function ossStatusLabel(info?: { ok?: boolean; wired?: boolean }) {
  if (!info?.ok) return { label: "停止", color: "red" as const };
  if (info.wired) return { label: "連動", color: "teal" as const };
  return { label: "起動", color: "yellow" as const };
}
