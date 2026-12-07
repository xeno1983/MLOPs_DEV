import { useState } from "react";
import { Select, Stack, Text } from "@mantine/core";
import { StepShell } from "@/components/ops/StepShell";
import { useCatalogJob } from "@/hooks/useCatalogJob";
import { useFlowOptions } from "@/hooks/useFlowOptions";
import type { HostStatus, PipelineStep } from "@/api/client";
import { OSS_HUB } from "@/api/ossHub";

type Props = {
  step: PipelineStep;
  host?: HostStatus | null;
  onRefresh?: () => void;
};

export function TrainStep({ step, host, onRefresh }: Props) {
  const { options, loading: optsLoading } = useFlowOptions();
  const job = useCatalogJob();
  const [ds, setDs] = useState<string | null>(null);
  const [stage, setStage] = useState("S3");
  const mlflow = OSS_HUB.find((t) => t.key === "mlflow");

  const datasets = (options?.datasets || []).map((d) => ({
    value: d.dataset_version_id,
    label: `${d.dataset_version_id} · ${d.task || "?"} · ${d.name || d.dataset_id}`,
  }));
  const selectedLabel = datasets.find((d) => d.value === ds)?.label || "";
  const isAutoe2e = selectedLabel.toLowerCase().includes("autoe2e");

  const blocked: string[] = [];
  if (!ds) blocked.push("データセット版を選んでください");
  if (isAutoe2e && host && !host.alive) {
    blocked.push(host.detail || host.fix || "AutoE2E 学習には GPU host worker が必要です");
  }

  return (
    <StepShell
      stepN={step.n}
      title={step.title}
      description="工程7で作った学習用データ一式を使ってモデルを学習します。AutoE2E は長時間で、GPU host worker が必要です。"
      toolsNote="使うもの: 実験記録（MLflow）+ カタログ。"
      relatedHref={mlflow?.url}
      relatedLabel="MLflow を開く"
      primaryLabel="学習を実行"
      primaryLoading={job.loading}
      blockedReasons={blocked}
      onPrimary={async () => {
        if (!ds) return;
        await job.run("/train", { dataset_version_id: ds, stage });
      }}
      activeJobId={job.jobId}
      jobLabel="学習"
      result={job.result}
      onRetry={() => void job.retry()}
      onJobDone={(j) => {
        job.onJobDone(j);
        onRefresh?.();
      }}
    >
      <Stack gap="sm">
        <Select
          label="学習に使うデータ一式"
          description="工程7で作ったデータセット版です。"
          placeholder={optsLoading ? "読み込み中…" : "選んでください"}
          data={datasets}
          value={ds}
          onChange={setDs}
          searchable
          nothingFoundMessage="データセット版がありません（工程7へ）"
        />
        <Select
          label="学習の段（どこ向けか）"
          data={[
            { value: "S3", label: "S3（前線向け）" },
            { value: "S4", label: "S4（後方向け）" },
          ]}
          value={stage}
          onChange={(v) => v && setStage(v)}
        />
        {isAutoe2e ? (
          <Text size="sm" c="dimmed">
            AutoE2E 学習は epoch / ADE が進捗行に出ます。完了までポータルを開いたままにしてください。
          </Text>
        ) : null}
        {job.error ? (
          <Text size="sm" c="red">
            {job.error}
          </Text>
        ) : null}
      </Stack>
    </StepShell>
  );
}
