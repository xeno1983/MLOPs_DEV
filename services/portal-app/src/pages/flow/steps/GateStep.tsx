import { useState } from "react";
import { Button, Select, Stack, Text, Group, Badge, Box } from "@mantine/core";
import { StepShell } from "@/components/ops/StepShell";
import { JobProgress } from "@/components/ops/JobProgress";
import { ResultPanel } from "@/components/ops/ResultPanel";
import { FieldHint } from "@/components/ops/FieldHint";
import { useCatalogJob } from "@/hooks/useCatalogJob";
import { useFlowOptions } from "@/hooks/useFlowOptions";
import type { HostStatus, PipelineStep } from "@/api/client";
import { OSS_HUB } from "@/api/ossHub";

type Props = {
  step: PipelineStep;
  host?: HostStatus | null;
  onRefresh?: () => void;
};

function metricLabel(m?: Record<string, unknown>) {
  if (!m) return "";
  if (m.ade_6p4s_m != null) return `ADE ${Number(m.ade_6p4s_m).toFixed(3)}`;
  if (m.map50 != null) return `mAP50 ${Number(m.map50).toFixed(3)}`;
  if (m.accuracy != null) return `acc ${(Number(m.accuracy) * 100).toFixed(1)}%`;
  return "";
}

function isDriveTask(task?: string) {
  const t = (task || "").toLowerCase();
  return t.includes("e2e") || t.includes("auto");
}

export function GateStep({ step, host, onRefresh }: Props) {
  const { options, loading: optsLoading } = useFlowOptions();
  const gateJob = useCatalogJob();
  const simJob = useCatalogJob();
  const [runId, setRunId] = useState<string | null>(null);
  const [gate, setGate] = useState("staging");
  const [simMode, setSimMode] = useState("closedloop");
  const mlflow = OSS_HUB.find((t) => t.key === "mlflow");

  const selectedRun = (options?.runs || []).find((r) => r.run_id === runId);
  const driveTask = isDriveTask(selectedRun?.task);

  const runs = (options?.runs || []).map((r) => {
    const metric = metricLabel(r.metrics_json);
    return {
      value: r.run_id,
      label: `${r.run_id.slice(0, 12)}… · ${r.task || "?"} · ${r.stage || "?"} · ${r.status || "?"}${
        metric ? ` · ${metric}` : ""
      }`,
    };
  });

  const hostBlocked =
    driveTask && simMode === "closedloop" && host && !host.alive
      ? [host.detail || host.fix || "CARLA 走行テストには GPU host worker が必要です"]
      : [];

  return (
    <StepShell
      stepN={step.n}
      title={step.title}
      description="学習結果の数値を見て「配送してよいか」を判定し、合格したものだけ署名します。ここで落ちたモデルは車両へ送れません。"
      toolsNote="判定材料: 学習指標（必須）＋ 任意で CARLA 走行テスト。詳細は MLflow でも確認可。"
      relatedHref={mlflow?.url}
      relatedLabel="MLflow を開く"
      primaryLabel="指標を見て合格判定する"
      primaryLoading={gateJob.loading}
      blockedReasons={!runId ? ["判定する学習結果を選んでください"] : []}
      onPrimary={async () => {
        if (!runId) return;
        const targetStatus = gate === "smoke" ? "staging" : gate;
        await gateJob.run("/gate", {
          run_id: runId,
          gate_name: gate,
          target_status: targetStatus,
          mission_mode: "training",
        });
      }}
      activeJobId={gateJob.jobId}
      jobLabel="合格判定"
      result={gateJob.result}
      onRetry={() => void gateJob.retry()}
      onJobDone={(j) => {
        gateJob.onJobDone(j);
        onRefresh?.();
      }}
      secondary={
        <Button
          variant="default"
          color="steel"
          loading={simJob.loading}
          disabled={!runId || simJob.loading || hostBlocked.length > 0}
          onClick={async () => {
            if (!runId) return;
            await simJob.run("/sim-eval", {
              run_id: runId,
              mode: simMode,
              launch_carla: true,
              map_name: "Town01",
              duration_sec: 60,
            });
          }}
        >
          CARLA で走行テスト
        </Button>
      }
    >
      <Stack gap="sm">
        <Select
          label="判定する学習結果"
          description="工程8で終わった学習の記録です。"
          placeholder={optsLoading ? "読み込み中…" : "選んでください"}
          data={runs}
          value={runId}
          onChange={setRunId}
          searchable
          nothingFoundMessage="学習結果がありません（先に工程8へ）"
        />
        <Select
          label="合格後の扱い"
          description="厳しさの基準です。合格するとモデルにこの扱いが付きます。"
          data={[
            { value: "staging", label: "試験配備向け（staging）— 通常はこれ" },
            { value: "production", label: "本番配備向け（production）— より厳しい" },
            { value: "smoke", label: "煙テスト（smoke）— デモ用・基準を緩める" },
          ]}
          value={gate}
          onChange={(v) => v && setGate(v)}
        />
        <FieldHint>
          「ゲート」は合否の関所のことです。数値（精度・誤差など）が基準を超えれば合格し、次の軽量化・車両配送へ進めます。
        </FieldHint>

        <Box className="ugv-panel" p="sm">
          <Group justify="space-between" mb={6} wrap="wrap">
            <Text fw={700} size="sm">
              任意: シミュ走行テスト
            </Text>
            <Group gap={6}>
              <Badge size="sm" color={driveTask ? "orange" : "gray"} variant="light">
                {driveTask ? "走行系モデルは推奨" : "知覚モデルは任意"}
              </Badge>
              {!host?.alive ? (
                <Badge size="sm" color="red" variant="filled">
                  GPU host 停止
                </Badge>
              ) : null}
            </Group>
          </Group>
          <Text size="sm" c="dimmed" mb="sm">
            工程1の「データ作成」とは別です。ここでは学習済みモデルを CARLA 上で走らせ、挙動を見てから合格判定できます。
          </Text>
          <Select
            label="テストのやり方"
            data={[
              { value: "closedloop", label: "閉ループ（CARLA 上で実際に走らせる・推奨）" },
              { value: "openloop", label: "開ループ（保存済み指標の再確認のみ）" },
            ]}
            value={simMode}
            onChange={(v) => v && setSimMode(v)}
          />
          {hostBlocked.length ? (
            <Text size="sm" c="orange.8" mt="xs" fw={600}>
              {hostBlocked[0]}
            </Text>
          ) : null}
        </Box>

        <Text size="sm" c="dimmed">
          煙テスト（smoke）は基準を緩めます。合格後の扱いは「試験配備向け」になり、車両への試験配送が可能です。
        </Text>
        {gateJob.error ? (
          <Text size="sm" c="red">
            {gateJob.error}
          </Text>
        ) : null}
        {simJob.error ? (
          <Text size="sm" c="red">
            {simJob.error}
          </Text>
        ) : null}

        <JobProgress
          jobId={simJob.jobId}
          label="CARLA 走行テスト"
          onTerminal={(j) => {
            simJob.onJobDone(j);
            onRefresh?.();
          }}
        />
        <ResultPanel label="CARLA 走行テスト" job={simJob.result} onRetry={() => void simJob.retry()} />
      </Stack>
    </StepShell>
  );
}
