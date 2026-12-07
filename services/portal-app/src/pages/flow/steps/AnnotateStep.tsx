import { useEffect, useMemo, useState } from "react";
import { Button, Group, Select, Stack, Text, TextInput } from "@mantine/core";
import { useNavigate } from "react-router-dom";
import { StepShell } from "@/components/ops/StepShell";
import { useCatalogJob } from "@/hooks/useCatalogJob";
import { useFlowOptions } from "@/hooks/useFlowOptions";
import { usePrefillMission } from "@/hooks/usePrefillMission";
import type { HostStatus, PipelineStep } from "@/api/client";

type Props = {
  step: PipelineStep;
  host?: HostStatus | null;
  onRefresh?: () => void;
};

const TOOLS = [
  { value: "labelstudio", label: "Label Studio（画像クラス / bbox）", url: "http://127.0.0.1:8081", go: "Label Studio に投入" },
  { value: "salt", label: "SALT（LiDAR 点群）", url: "", go: "SALT 用に点群を出す" },
  { value: "xtreme1", label: "Xtreme1（カメラ+点群）", url: "http://127.0.0.1:8190", go: "Xtreme1 用に画像と点群を出す" },
] as const;

export function AnnotateStep({ step, onRefresh }: Props) {
  const nav = useNavigate();
  const { options, loading: optsLoading } = useFlowOptions();
  const job = useCatalogJob();
  const [missionId, setMissionId] = useState<string | null>(null);
  const [tool, setTool] = useState<string>("labelstudio");
  const [kind, setKind] = useState<string>("auto");
  const [jsonl, setJsonl] = useState("data/annotate/M-AVBAG-001/export.jsonl");
  const [importing, setImporting] = useState(false);

  const missions = (options?.missions || []).map((m) => ({
    value: m.mission_id,
    label: `${m.mission_id} / labeled ${m.labeled || 0} / samples ${m.samples || 0}`,
  }));
  const missionIds = useMemo(() => missions.map((m) => m.value), [missions]);
  usePrefillMission(setMissionId, missionIds);
  const toolMeta = TOOLS.find((t) => t.value === tool) || TOOLS[0];

  useEffect(() => {
    if (missionId) {
      setJsonl((prev) =>
        prev.includes("/export.jsonl") || prev.startsWith("data/annotate/")
          ? `data/annotate/${missionId}/export.jsonl`
          : prev,
      );
    }
  }, [missionId]);

  return (
    <StepShell
      stepN={step.n}
      title={step.title}
      description="画像は Label Studio、点群は SALT。E2E / AutoE2E はスキップ可。"
      toolsNote="使うもの: Label Studio / SALT / Xtreme1。"
      relatedHref={toolMeta.url || undefined}
      relatedLabel={toolMeta.url ? `${toolMeta.label.split("（")[0]} を開く` : undefined}
      primaryLabel={toolMeta.go}
      primaryLoading={job.loading}
      blockedReasons={!missionId ? ["ラベルを付ける走行データを選んでください"] : []}
      onPrimary={async () => {
        if (!missionId) return;
        await job.run("/annotate/init", { mission_id: missionId, kind, tool });
        if (toolMeta.url) window.open(toolMeta.url, "_blank", "noopener");
      }}
      activeJobId={job.jobId}
      jobLabel="アノテ投入"
      result={job.result}
      onRetry={() => void job.retry()}
      onJobDone={(j) => {
        job.onJobDone(j);
        onRefresh?.();
      }}
      secondary={
        <Group gap="xs">
          <Button variant="default" onClick={() => nav("/flow/label_review")}>
            次は確認へ
          </Button>
          <Button variant="default" onClick={() => nav("/flow/dataset")}>
            E2E/AutoE2E なら工程7へスキップ
          </Button>
        </Group>
      }
    >
      <Stack gap="sm">
        <Select
          label="ラベルを付ける走行データ"
          description="カタログ登録済みの1走行分です。"
          placeholder={optsLoading ? "読み込み中…" : "選んでください"}
          data={missions}
          value={missionId}
          onChange={setMissionId}
          searchable
        />
        <Select
          label="アノテーションツール"
          data={TOOLS.map((t) => ({ value: t.value, label: t.label }))}
          value={tool}
          onChange={(v) => v && setTool(v)}
        />
        <Select
          label="対象"
          data={[
            { value: "auto", label: "ツールの既定" },
            { value: "camera", label: "camera" },
            { value: "lidar", label: "lidar" },
            { value: "both", label: "camera + lidar" },
          ]}
          value={kind}
          onChange={(v) => v && setKind(v)}
        />
        <Text size="sm" c="dimmed">
          {tool === "salt"
            ? `点群を data\\annotate\\${missionId || "M-…"}\\lidar に出します。WSL の SALT GUI で塗って戻してください。`
            : tool === "xtreme1"
              ? "画像と点群を出して Xtreme1 を開きます。"
              : "カメラを Label Studio http://127.0.0.1:8081 に投入します。"}
        </Text>
        <TextInput
          label={tool === "salt" ? "結果 jsonl（SALT から戻す）" : "結果 jsonl（Catalog に戻す）"}
          value={jsonl}
          onChange={(e) => setJsonl(e.currentTarget.value)}
        />
        <Button
          variant="default"
          loading={importing}
          onClick={async () => {
            if (!jsonl.trim()) {
              job.setError("jsonl のパスを入れてください");
              return;
            }
            setImporting(true);
            try {
              await job.run("/annotate/import-jsonl", {
                path: jsonl.trim(),
                tool,
              });
            } finally {
              setImporting(false);
            }
          }}
        >
          結果を Catalog に戻す
        </Button>
        {job.error ? (
          <Text size="sm" c="red">
            {job.error}
          </Text>
        ) : null}
      </Stack>
    </StepShell>
  );
}
