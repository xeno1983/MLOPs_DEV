import { useState } from "react";
import { Select, Stack, Text, TextInput } from "@mantine/core";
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

export function IngestStep({ step, onRefresh }: Props) {
  const { options, loading } = useFlowOptions();
  const job = useCatalogJob();
  const [inboxId, setInboxId] = useState<string | null>(null);
  const [typed, setTyped] = useState("");
  const [source, setSource] = useState("dropzone");
  const lakefs = OSS_HUB.find((t) => t.key === "lakefs");

  const inbox = (options?.inbox || []).map((m) => ({
    value: m.mission_id,
    label: `${m.mission_id}（${m.files || 0} ファイル）`,
  }));
  const folder = typed.trim() || inboxId || "";

  return (
    <StepShell
      stepN={step.n}
      title={step.title}
      description="受け渡しフォルダ（data\\inbox）に置いた走行データを、学習用カタログへ登録します。ここを通すとデータタブや後工程から選べます。"
      toolsNote="使うもの: カタログ + オブジェクト保管（SeaweedFS）+ データ版管理（LakeFS）。"
      relatedHref={lakefs?.url}
      relatedLabel="LakeFS を開く"
      primaryLabel="カタログへ取り込む"
      primaryLoading={job.loading}
      blockedReasons={!folder ? ["受け渡しフォルダを選ぶか、名前を入力してください"] : []}
      onPrimary={async () => {
        if (!folder) return;
        await job.run("/ingest", {
          path: `/data/inbox/${folder}`,
          source_type: source,
        });
      }}
      activeJobId={job.jobId}
      jobLabel="取込"
      result={job.result}
      onRetry={() => void job.retry()}
      onJobDone={(j) => {
        job.onJobDone(j);
        onRefresh?.();
      }}
    >
      <Stack gap="sm">
        <Select
          label="取り込む走行データ（受け渡しフォルダ）"
          description="工程2で data\\inbox に置いたフォルダです。1走行＝1フォルダ名。"
          placeholder={loading ? "読み込み中…" : "選んでください"}
          data={inbox}
          value={inboxId}
          onChange={setInboxId}
          searchable
          nothingFoundMessage="受け渡しフォルダは空です（先に工程2へ）"
        />
        <TextInput
          label="フォルダ名を直接入力（任意）"
          placeholder="例: M-001"
          value={typed}
          onChange={(e) => setTyped(e.currentTarget.value)}
        />
        <Select
          label="中身の種類"
          data={[
            { value: "dropzone", label: "自動判定（推奨）" },
            { value: "rosbag", label: "ROS bag" },
            { value: "images", label: "画像フォルダ" },
          ]}
          value={source}
          onChange={(v) => v && setSource(v)}
        />
        {job.error ? (
          <Text size="sm" c="red">
            {job.error}
          </Text>
        ) : null}
      </Stack>
    </StepShell>
  );
}
