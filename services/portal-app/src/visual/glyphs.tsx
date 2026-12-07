import {
  IconAlertTriangle,
  IconBox,
  IconCamera,
  IconCheck,
  IconChecklist,
  IconCircleCheck,
  IconClipboardList,
  IconCpu,
  IconDatabase,
  IconFileDatabase,
  IconFlag,
  IconFolderOpen,
  IconGauge,
  IconLayoutDashboard,
  IconListDetails,
  IconPackage,
  IconPackageExport,
  IconRadar2,
  IconRocket,
  IconRoute,
  IconServer,
  IconTags,
  IconTargetArrow,
  IconTruckDelivery,
  IconUpload,
  IconWand,
} from "@tabler/icons-react";

export type Glyph = typeof IconCheck;

/** Nav tabs — unique silhouette per destination (ops trend: icon + label). */
export const NAV_GLYPHS: Record<string, Glyph> = {
  "/": IconLayoutDashboard,
  "/data": IconListDetails,
  "/flow": IconRoute,
  "/issues": IconFlag,
};

export const PHASE_GLYPHS: Record<string, Glyph> = {
  取得: IconFolderOpen,
  ラベル: IconTags,
  学習: IconCpu,
  配備: IconRocket,
};

/** 11-step spine icons — color alone never carries meaning. */
export const STEP_GLYPHS: Record<string, Glyph> = {
  sim_generate: IconWand,
  collect: IconFolderOpen,
  ingest: IconUpload,
  data_qa: IconChecklist,
  annotate: IconTags,
  label_review: IconClipboardList,
  dataset: IconDatabase,
  train: IconCpu,
  gate: IconTargetArrow,
  lighten: IconGauge,
  package_sync: IconPackageExport,
};

export const KPI_GLYPHS: Record<string, Glyph> = {
  サンプル: IconCamera,
  データセット: IconFileDatabase,
  合格モデル: IconCircleCheck,
  "UGV配送完了": IconTruckDelivery,
};

export const DATA_TAB_GLYPHS: Record<string, Glyph> = {
  samples: IconCamera,
  missions: IconRoute,
  datasets: IconDatabase,
  models: IconBox,
  deliveries: IconPackage,
};

export const STATUS_GLYPHS = {
  ok: IconCheck,
  warn: IconAlertTriangle,
  bad: IconAlertTriangle,
  host: IconServer,
  radar: IconRadar2,
  gauge: IconGauge,
} as const;
