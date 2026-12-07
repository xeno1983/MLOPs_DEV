import { useEffect, useRef, useState } from "react";
import { Badge, Group, Stack, Text, Box } from "@mantine/core";
import { catalogApi, type JobProgressResponse } from "@/api/client";

type Props = {
  jobId?: string | null;
  label?: string;
  pollMs?: number;
  onTerminal?: (job: Record<string, unknown>, progress: JobProgressResponse | null) => void;
};

function statusColor(status?: string) {
  if (status === "completed") return "teal";
  if (status === "failed" || status === "timeout") return "red";
  if (status === "running") return "orange";
  if (status === "queued") return "yellow";
  return "gray";
}

function statusJa(status?: string) {
  if (status === "completed") return "完了";
  if (status === "failed") return "失敗";
  if (status === "timeout") return "タイムアウト";
  if (status === "running") return "実行中";
  if (status === "queued") return "待機";
  return status || "…";
}

export function JobProgress({ jobId, label = "ジョブ", pollMs = 2000, onTerminal }: Props) {
  const [progress, setProgress] = useState<JobProgressResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const onTerminalRef = useRef(onTerminal);
  onTerminalRef.current = onTerminal;

  useEffect(() => {
    if (!jobId) {
      setProgress(null);
      return;
    }
    let cancelled = false;
    let timer: number | undefined;

    const tick = async () => {
      try {
        const [job, prog] = await Promise.all([
          catalogApi.job(jobId),
          catalogApi.jobProgress(jobId).catch(() => null),
        ]);
        if (cancelled) return;
        const merged: JobProgressResponse = {
          ...(prog || {}),
          job_id: jobId,
          kind: String(job.kind || prog?.kind || ""),
          status: String(job.status || prog?.status || ""),
          error: (job.error as string | undefined) || prog?.error,
          summary: prog?.summary,
          train: prog?.train,
          elapsed_sec: prog?.elapsed_sec,
        };
        setProgress(merged);
        setError(null);
        const st = merged.status;
        if (st === "completed" || st === "failed" || st === "timeout") {
          onTerminalRef.current?.(job, prog);
          return;
        }
      } catch (e) {
        if (!cancelled) setError(e instanceof Error ? e.message : String(e));
      }
      if (!cancelled) timer = window.setTimeout(() => void tick(), pollMs);
    };

    void tick();
    return () => {
      cancelled = true;
      if (timer) window.clearTimeout(timer);
    };
  }, [jobId, pollMs]);

  if (!jobId) return null;

  const running = progress?.status === "running" || progress?.status === "queued";
  const train = progress?.train;
  const epochsDone = Number(train?.epochs_done || 0);
  const epochsTarget = Number(train?.epochs_target || 0);
  const hasEpochs = epochsTarget > 0;
  const pct = hasEpochs ? Math.min(100, Math.round((epochsDone / epochsTarget) * 100)) : null;
  const elapsed = progress?.elapsed_sec ?? train?.elapsed_sec;

  return (
    <Box className="ugv-panel" p="md" style={{ borderStyle: "dashed" }}>
      <Stack gap="sm">
        <Group justify="space-between" wrap="wrap" gap="xs">
          <Group gap="sm">
            <Text fw={700}>{label}</Text>
            <Badge color={statusColor(progress?.status)} variant="filled" size="md">
              {statusJa(progress?.status)}
            </Badge>
          </Group>
          <Text size="sm" c="dimmed" ff="monospace">
            {jobId.slice(0, 8)}…
            {elapsed != null ? ` · ${elapsed}s` : ""}
          </Text>
        </Group>

        {error ? (
          <Text size="sm" c="red" fw={600}>
            {error}
          </Text>
        ) : null}

        {progress?.summary ? (
          <Text size="sm" fw={500}>
            {progress.summary}
          </Text>
        ) : null}

        {hasEpochs ? (
          <Group gap="sm" wrap="nowrap">
            <Text size="sm" w={110} fw={600}>
              Epoch {epochsDone}/{epochsTarget}
            </Text>
            <Box className="ugv-progress-track" style={{ flex: 1 }}>
              <Box className="ugv-progress-fill" style={{ width: `${pct}%` }} />
            </Box>
            <Text size="sm" w={48} ta="right" fw={700}>
              {pct}%
            </Text>
          </Group>
        ) : running ? (
          <Box className="ugv-progress-track">
            <Box className="ugv-progress-fill is-indeterminate" />
          </Box>
        ) : null}

        {train?.latest_ade != null ? (
          <Text size="sm" c="dimmed">
            latest ADE: {train.latest_ade}
          </Text>
        ) : null}
      </Stack>
    </Box>
  );
}
