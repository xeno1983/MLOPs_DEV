import { useState } from "react";
import { Button, Select, Stack, Text, Code } from "@mantine/core";
import { useNavigate } from "react-router-dom";
import { StepShell } from "@/components/ops/StepShell";
import { FieldHint } from "@/components/ops/FieldHint";
import { useFlowOptions } from "@/hooks/useFlowOptions";
import type { HostStatus, PipelineStep } from "@/api/client";

type Props = {
  step: PipelineStep;
  host?: HostStatus | null;
  onRefresh?: () => void;
};

export function CollectStep({ step, onRefresh }: Props) {
  const nav = useNavigate();
  const { options, loading, refresh } = useFlowOptions();
  const [inboxId, setInboxId] = useState<string | null>(null);

  const inbox = (options?.inbox || []).map((m) => ({
    value: m.mission_id,
    label: `${m.mission_id}（${m.files || 0} ファイル）`,
  }));

  return (
    <StepShell
      stepN={step.n}
      title={step.title}
      description="実機やシミュで撮った bag・画像を、PC 上の受け渡しフォルダ（data\\inbox）にコピーする工程です。ここではまだ学習用カタログには入りません。"
      toolsNote="置き場所: ホストの data\\inbox\\＜走行名＞\\"
      primaryLabel="フォルダを再読込"
      onPrimary={async () => {
        await refresh();
        onRefresh?.();
      }}
      secondary={
        <Button variant="default" onClick={() => nav("/flow/ingest")}>
          次へ（カタログへ取り込む）
        </Button>
      }
    >
      <Stack gap="sm">
        <Select
          label="受け渡しフォルダ内の走行データ"
          description="data\\inbox 直下のフォルダ名です。1走行＝1フォルダ（例: M-001）。ここでは確認のみ。"
          placeholder={loading ? "読み込み中…" : "置いたフォルダを選ぶ"}
          data={inbox}
          value={inboxId}
          onChange={setInboxId}
          searchable
          nothingFoundMessage="まだ空です。data\\inbox にフォルダをコピーしてください"
        />
        <FieldHint>
          「ミッション」＝1回の走行（または1セットの撮影）のフォルダ名です。中身をカタログに入れるのは次の工程です。
        </FieldHint>
        {inboxId ? (
          <Text size="sm" c="dimmed">
            確認中: <Code>data\inbox\{inboxId}</Code>
          </Text>
        ) : (
          <Text size="sm" c="dimmed">
            例: <Code>data\inbox\M-001\</Code> に bag や画像を置いたら「フォルダを再読込」→「次へ」。
          </Text>
        )}
      </Stack>
    </StepShell>
  );
}
