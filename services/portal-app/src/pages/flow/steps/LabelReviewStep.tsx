import { useMemo, useState } from "react";
import { Button, Group, Select, Stack, Text } from "@mantine/core";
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

export function LabelReviewStep({ step, onRefresh }: Props) {
  const nav = useNavigate();
  const { options, loading } = useFlowOptions();
  const job = useCatalogJob();
  const [missionId, setMissionId] = useState<string | null>(null);
  const [dumping, setDumping] = useState(false);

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
      description="Xtreme1 でカメラと点群を照合します（Freespace マスク作成には使いません）。"
      toolsNote="使うもの: Xtreme1。"
      relatedHref="http://127.0.0.1:8190"
      relatedLabel="Xtreme1 を開く"
      primaryLabel="確認完了として記録"
      primaryLoading={job.loading}
      blockedReasons={!missionId ? ["照合する走行データを選んでください"] : []}
      onPrimary={async () => {
        if (!missionId) return;
        await job.run("/label-review", { mission_id: missionId, confirm: true });
      }}
      activeJobId={job.jobId}
      jobLabel="ラベル確認"
      result={job.result}
      onRetry={() => void job.retry()}
      onJobDone={(j) => {
        job.onJobDone(j);
        onRefresh?.();
      }}
      secondary={
        <Group gap="xs">
          <Button
            variant="default"
            onClick={() =>
              nav(missionId ? `/flow/dataset?mission=${encodeURIComponent(missionId)}` : "/flow/dataset")
            }
          >
            データセットへ
          </Button>
          <Button
            variant="default"
            onClick={() =>
              nav(missionId ? `/flow/dataset?mission=${encodeURIComponent(missionId)}` : "/flow/dataset")
            }
          >
            E2E/AutoE2E なら工程7へスキップ
          </Button>
        </Group>
      }
    >
      <Stack gap="sm">
        <Select
          label="照合する走行データ"
          description="ラベルとセンサ映像を突き合わせる対象です。"
          placeholder={loading ? "読み込み中…" : "選んでください"}
          data={missions}
          value={missionId}
          onChange={setMissionId}
          searchable
        />
        <Button
          variant="default"
          loading={dumping}
          disabled={!missionId}
          onClick={async () => {
            if (!missionId) return;
            setDumping(true);
            try {
              await job.run("/annotate/init", {
                mission_id: missionId,
                kind: "both",
                tool: "xtreme1",
              });
              window.open("http://127.0.0.1:8190", "_blank", "noopener");
            } finally {
              setDumping(false);
            }
          }}
        >
          確認用データを出す
        </Button>
        <Text size="sm" c="dimmed">
          照合後に「確認完了として記録」を押してください。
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
