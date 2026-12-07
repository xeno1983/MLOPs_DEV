import { useMemo, useState } from "react";
import { Code, Select, Stack, Text, TextInput } from "@mantine/core";
import { StepShell } from "@/components/ops/StepShell";
import { useCatalogJob } from "@/hooks/useCatalogJob";
import { useFlowOptions } from "@/hooks/useFlowOptions";
import { catalogApi, type HostStatus, type PipelineStep } from "@/api/client";
import type { JobResultView } from "@/components/ops/ResultPanel";

type Props = {
  step: PipelineStep;
  host?: HostStatus | null;
  onRefresh?: () => void;
};

function parseResult(raw: unknown): Record<string, unknown> | null {
  if (!raw) return null;
  if (typeof raw === "object") return raw as Record<string, unknown>;
  if (typeof raw === "string") {
    try {
      return JSON.parse(raw) as Record<string, unknown>;
    } catch {
      return null;
    }
  }
  return null;
}

export function PackageSyncStep({ step, onRefresh }: Props) {
  const { options, loading } = useFlowOptions();
  const job = useCatalogJob();
  const [modelId, setModelId] = useState<string | null>(null);
  const [stage, setStage] = useState("S3");
  const [vehicleId, setVehicleId] = useState("UGV-01");
  const [syncLine, setSyncLine] = useState("");
  const [syncing, setSyncing] = useState(false);
  const [localResult, setLocalResult] = useState<JobResultView | null>(null);

  const models = useMemo(
    () =>
      (options?.models || []).map((m) => ({
        value: m.model_id,
        label: `${m.name || m.model_id} · ${m.status || "?"} · ${m.artifact_kind || "?"} · ${m.stage || "?"}`,
      })),
    [options],
  );

  return (
    <StepShell
      stepN={step.n}
      title={step.title}
      description="合格・軽量化済みモデルを車載用パッケージにし、車両向け受け渡しフォルダへ置きます。"
      toolsNote="置き先: ホスト data\\work\\vehicles\\＜車両名＞\\inbox\\"
      primaryLabel="パッケージを送る"
      primaryLoading={job.loading || syncing}
      blockedReasons={!modelId ? ["モデルを選んでください"] : []}
      onPrimary={async () => {
        if (!modelId) return;
        setLocalResult(null);
        setSyncLine("");
        setSyncing(true);
        try {
          const started = await catalogApi.post<{ job_id?: string }>("/packages", {
            model_id: modelId,
            target_stage: stage,
          });
          if (!started.job_id) throw new Error("package job_id がありません");
          // Wait package job
          let packageId: string | undefined;
          for (let i = 0; i < 90; i++) {
            await new Promise((r) => setTimeout(r, 2000));
            const j = await catalogApi.job(started.job_id);
            setSyncLine(`パッケージ: ${String(j.status)} / ${started.job_id.slice(0, 8)}…`);
            if (j.status === "failed") throw new Error(String(j.error || "package failed"));
            if (j.status === "completed") {
              const rj = parseResult(j.result_json);
              packageId = rj?.package_id ? String(rj.package_id) : undefined;
              break;
            }
          }
          if (!packageId) throw new Error("パッケージ ID が取れませんでした");

          const syncStart = await catalogApi.post<{ tx_id?: string; status?: string; bytes_sent?: number; size_bytes?: number }>(
            "/sync",
            { package_id: packageId, vehicle_id: vehicleId.trim() || "UGV-01" },
          );
          const tx = syncStart.tx_id;
          if (!tx) throw new Error("tx_id がありません");
          let last: Record<string, unknown> = syncStart;
          for (let i = 0; i < 200; i++) {
            last = await catalogApi.post(`/sync/${encodeURIComponent(tx)}/chunk`, {});
            setSyncLine(
              `同期 ${tx}: ${String(last.status || "")} ${Number(last.bytes_sent || 0)}/${Number(last.size_bytes || 0)}`,
            );
            if (last.done) break;
          }
          if (!last.done) {
            setLocalResult({
              status: "timeout",
              error: "同期が完了しませんでした（部分送信の可能性）",
              result: last as JobResultView["result"],
            });
            throw new Error(`同期が完了しませんでした。tx=${tx}`);
          }
          setLocalResult({ status: "completed", result: last as JobResultView["result"] });
          if (last.delivery_path) {
            setSyncLine(`同期完了: ${String(last.delivery_path)}（車両向け受け渡しフォルダ）`);
          }
          onRefresh?.();
        } catch (e) {
          job.setError(e instanceof Error ? e.message : String(e));
        } finally {
          setSyncing(false);
        }
      }}
      activeJobId={job.jobId}
      jobLabel="UGV 配送"
      result={localResult || job.result}
      onRetry={() => void job.retry()}
    >
      <Stack gap="sm">
        <Select
          label="対象段階"
          data={[
            { value: "S3", label: "S3" },
            { value: "S1", label: "S1（車載・小さい成果物のみ）" },
            { value: "S4", label: "S4" },
          ]}
          value={stage}
          onChange={(v) => v && setStage(v)}
        />
        <Select
          label="モデル（段の許可 kind のみ表示）"
          placeholder={loading ? "読み込み中…" : "選んでください"}
          data={models}
          value={modelId}
          onChange={setModelId}
          searchable
        />
        <TextInput
          label="車両 ID"
          value={vehicleId}
          onChange={(e) => setVehicleId(e.currentTarget.value)}
        />
        <Text size="sm" c="dimmed">
          同期先はホストの車両向け受け渡しフォルダ <Code>data\work\vehicles\&lt;車両&gt;\inbox\</Code> です。
        </Text>
        {syncLine ? (
          <Text size="sm" style={{ fontFamily: "Consolas, monospace" }}>
            {syncLine}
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
