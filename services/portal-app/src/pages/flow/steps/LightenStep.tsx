import { useMemo, useState } from "react";
import { Button, Select, Stack, Text } from "@mantine/core";
import { useNavigate } from "react-router-dom";
import { StepShell } from "@/components/ops/StepShell";
import { useCatalogJob } from "@/hooks/useCatalogJob";
import { useFlowOptions } from "@/hooks/useFlowOptions";
import type { HostStatus, PipelineStep } from "@/api/client";

type Props = {
  step: PipelineStep;
  host?: HostStatus | null;
  onRefresh?: () => void;
};

export function LightenStep({ step, host, onRefresh }: Props) {
  const nav = useNavigate();
  const { options, loading } = useFlowOptions();
  const job = useCatalogJob();
  const [modelId, setModelId] = useState<string | null>(null);
  const [stage, setStage] = useState("S3");
  const [kind, setKind] = useState("onnx");

  const models = useMemo(
    () =>
      (options?.models || []).map((m) => ({
        value: m.model_id,
        label: `${m.name || m.model_id} · ${m.status || "?"} · ${m.artifact_kind || "?"} · ${m.stage || "?"}`,
      })),
    [options],
  );

  const blocked: string[] = [];
  if (!modelId) blocked.push("モデルを選んでください");
  if (stage === "S1" && kind === "onnx") blocked.push("S1 では onnx 不可（adapter 等を選んでください）");
  if (host && !host.alive && kind === "onnx") {
    // soft warn via blocked only if we want fail-closed; keep as informational text instead
  }

  return (
    <StepShell
      stepN={step.n}
      title={step.title}
      description="合格判定を通ったモデルを、車載向けに小さくします。失敗時は偽の成果物は作りません。"
      toolsNote="使うもの: カタログからの書き出し（ONNX / adapter）。"
      primaryLabel="軽量化を実行"
      primaryLoading={job.loading}
      blockedReasons={blocked}
      onPrimary={async () => {
        if (!modelId) return;
        await job.run("/models/export", {
          model_id: modelId,
          kind,
          target_stage: stage,
        });
      }}
      activeJobId={job.jobId}
      jobLabel="軽量化"
      result={job.result}
      onRetry={() => void job.retry()}
      onJobDone={(j) => {
        job.onJobDone(j);
        onRefresh?.();
      }}
      secondary={
        <Button variant="default" onClick={() => nav("/flow/package_sync")}>
          既に小さいなら配送へ
        </Button>
      }
    >
      <Stack gap="sm">
        <Select
          label="合格済みモデル"
          placeholder={loading ? "読み込み中…" : "選んでください"}
          data={models}
          value={modelId}
          onChange={setModelId}
          searchable
          nothingFoundMessage="合格判定を通ったモデルがありません（工程9へ）"
        />
        <Select
          label="対象段"
          data={[
            { value: "S3", label: "S3（onnx 可）" },
            { value: "S1", label: "S1（車載・adapter 等のみ）" },
            { value: "S4", label: "S4" },
          ]}
          value={stage}
          onChange={(v) => v && setStage(v)}
        />
        <Select
          label="出力種別"
          data={[
            { value: "onnx", label: "onnx" },
            { value: "adapter", label: "adapter（S1 向け）" },
            { value: "distilled_student", label: "distilled_student（S2 向け再登録）" },
          ]}
          value={kind}
          onChange={(v) => v && setKind(v)}
        />
        <Text size="sm" c="dimmed">
          S1 では onnx 不可。失敗時はジョブが failed になります。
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
