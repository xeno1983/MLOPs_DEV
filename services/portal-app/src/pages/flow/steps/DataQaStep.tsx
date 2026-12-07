import { useMemo, useState } from "react";
import { Button, Select, Stack, Text } from "@mantine/core";
import { useNavigate } from "react-router-dom";
import { StepShell } from "@/components/ops/StepShell";
import { useCatalogJob } from "@/hooks/useCatalogJob";
import { useFlowOptions } from "@/hooks/useFlowOptions";
import { usePrefillMission } from "@/hooks/usePrefillMission";
import type { HostStatus, PipelineStep } from "@/api/client";
import { OSS_HUB } from "@/api/ossHub";

type Props = {
  step: PipelineStep;
  host?: HostStatus | null;
  onRefresh?: () => void;
};

export function DataQaStep({ step, onRefresh }: Props) {
  const nav = useNavigate();
  const { options, loading: optsLoading } = useFlowOptions();
  const job = useCatalogJob();
  const [missionId, setMissionId] = useState<string | null>(null);
  const lakefs = OSS_HUB.find((t) => t.key === "lakefs");

  const missions = (options?.missions || []).map((m) => ({
    value: m.mission_id,
    label: `${m.mission_id} / samples ${m.samples || 0}`,
  }));
  const missionIds = useMemo(() => missions.map((m) => m.value), [missions]);
  usePrefillMission(setMissionId, missionIds);

  return (
    <StepShell
      stepN={step.n}
      title={step.title}
      description="カタログに入れた走行データの中身（カメラ・操作など）を点検し、次に進む経路を決めます。"
      toolsNote="使うもの: カタログ + データ画面。"
      relatedHref={lakefs?.url}
      relatedLabel="LakeFS を開く"
      primaryLabel="中身を確認して次へ進む"
      primaryLoading={job.loading}
      blockedReasons={!missionId ? ["確認する走行データを選んでください"] : []}
      onPrimary={async () => {
        if (!missionId) return;
        await job.run("/data-qa", { mission_id: missionId, confirm: true });
      }}
      activeJobId={job.jobId}
      jobLabel="データ確認"
      result={job.result}
      onRetry={() => void job.retry()}
      onJobDone={(j) => {
        job.onJobDone(j);
        onRefresh?.();
      }}
      secondary={
        <Button variant="default" onClick={() => nav(missionId ? `/data?mission=${encodeURIComponent(missionId)}` : "/data")}>
          データタブを開く
        </Button>
      }
    >
      <Stack gap="sm">
        <Select
          label="確認する走行データ"
          description="工程3でカタログ登録した1走行分です。"
          placeholder={optsLoading ? "読み込み中…" : "選んでください"}
          data={missions}
          value={missionId}
          onChange={setMissionId}
          searchable
          nothingFoundMessage="登録済みの走行データがありません（工程3へ）"
        />
        <Text size="sm" c="dimmed">
          「データ」画面でもカメラ・ハンドル操作・LiDAR を見られます。結果には AutoE2E に使えるかも出ます。
        </Text>
        {job.error ? (
          <Text size="sm" c="red">
            {job.error}
          </Text>
        ) : null}
      </Stack>
    </StepShell>
  );
}
