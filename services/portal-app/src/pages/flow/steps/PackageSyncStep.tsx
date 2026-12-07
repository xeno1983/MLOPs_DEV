import { useMemo, useRef, useState } from "react";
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

const CHUNK_BYTES = 8 * 1024 * 1024;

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
  const pendingTx = useRef<{ tx: string; size: number } | null>(null);

  const models = useMemo(
    () =>
      (options?.models || []).map((m) => ({
        value: m.model_id,
        label: `${m.name || m.model_id} · ${m.status || "?"} · ${m.artifact_kind || "?"} · ${m.stage || "?"}`,
      })),
    [options],
  );

  const pumpChunks = async (tx: string, sizeHint: number) => {
    let last: Record<string, unknown> = {};
    let prevSent = -1;
    let guard = Math.max(64, Math.ceil((sizeHint || CHUNK_BYTES) / CHUNK_BYTES) + 8);
    for (let i = 0; i < guard; i++) {
      last = await catalogApi.post<Record<string, unknown>>(
        `/sync/${encodeURIComponent(tx)}/chunk?max_bytes=${CHUNK_BYTES}`,
        {},
      );
      const sent = Number(last.bytes_sent || 0);
      const total = Number(last.size_bytes || 0);
      setSyncLine(`同期 ${tx}: ${String(last.status || "")} ${sent}/${total}`);
      if (last.done || (total > 0 && sent >= total)) return last;
      if (sent <= prevSent) break;
      prevSent = sent;
      if (total > 0) guard = Math.max(guard, Math.ceil(total / CHUNK_BYTES) + 8);
    }
    return last;
  };

  const deliver = async (resume: boolean) => {
    if (!resume && !modelId) return;
    setLocalResult(null);
    job.setError(null);
    setSyncing(true);
    let tx = "";
    try {
      let size = 0;
      if (resume && pendingTx.current) {
        tx = pendingTx.current.tx;
        size = pendingTx.current.size;
        setSyncLine(`同期を再開: ${tx}`);
      } else {
        if (!modelId) return;
        pendingTx.current = null;
        setSyncLine("");
        const started = await catalogApi.post<{ job_id?: string }>("/packages", {
          model_id: modelId,
          target_stage: stage,
        });
        if (!started.job_id) throw new Error("package job_id がありません");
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

        const syncStart = await catalogApi.post<{
          tx_id?: string;
          status?: string;
          bytes_sent?: number;
          size_bytes?: number;
        }>("/sync", { package_id: packageId, vehicle_id: vehicleId.trim() || "UGV-01" });
        if (!syncStart.tx_id) throw new Error("tx_id がありません");
        tx = syncStart.tx_id;
        size = Number(syncStart.size_bytes || 0);
        pendingTx.current = { tx, size };
      }

      const last = await pumpChunks(tx, size);
      const sent = Number(last.bytes_sent || 0);
      const total = Number(last.size_bytes || 0);
      const finished = Boolean(last.done) || (total > 0 && sent >= total);
      if (!finished) {
        setLocalResult({
          status: "timeout",
          error: "同期が完了しませんでした（部分送信の可能性）。再実行で同じ送信を続けます。",
          result: last as JobResultView["result"],
        });
        throw new Error(`同期が完了しませんでした。tx=${tx}`);
      }
      pendingTx.current = null;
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
  };

  return (
    <StepShell
      stepN={step.n}
      title={step.title}
      description="合格・軽量化済みモデルを車載用パッケージにし、車両向け受け渡しフォルダへ置きます。"
      toolsNote="置き先: ホスト data\\work\\vehicles\\＜車両名＞\\inbox\\"
      primaryLabel="パッケージを送る"
      primaryLoading={job.loading || syncing}
      blockedReasons={!modelId ? ["モデルを選んでください"] : []}
      onPrimary={() => void deliver(false)}
      activeJobId={job.jobId}
      jobLabel="UGV 配送"
      result={localResult || job.result}
      onRetry={() => void deliver(Boolean(pendingTx.current))}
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
