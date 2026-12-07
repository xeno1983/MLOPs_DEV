import { SimpleGrid, Stack, Text, Badge, Group, Box, Button } from "@mantine/core";
import { useNavigate } from "react-router-dom";
import {
  IconArrowRight,
  IconCircleCheck,
  IconCircleX,
  IconClock,
  IconLoader2,
} from "@tabler/icons-react";
import { SystemHealth } from "@/components/ops/SystemHealth";
import { TriageBand, type TriageItem } from "@/components/ops/TriageBand";
import { PhaseStrip } from "@/components/ops/PhaseStrip";
import { JobProgress } from "@/components/ops/JobProgress";
import { ResultPanel } from "@/components/ops/ResultPanel";
import { EmptyState } from "@/components/ops/EmptyState";
import { IconWell } from "@/components/ops/IconWell";
import { KPI_GLYPHS } from "@/visual/glyphs";
import type { PipelineResponse, DashboardResponse } from "@/api/client";

type Props = {
  pipeline?: PipelineResponse | null;
  dashboard?: DashboardResponse | null;
};

function when(ts?: string) {
  if (!ts) return "—";
  const d = new Date(ts);
  if (Number.isNaN(d.getTime())) return ts.slice(0, 16);
  return d.toLocaleString("ja-JP", { month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" });
}

function statusJa(status?: string) {
  if (status === "completed") return "完了";
  if (status === "failed") return "失敗";
  if (status === "timeout") return "タイムアウト";
  if (status === "running") return "実行中";
  if (status === "queued") return "待機";
  return status || "—";
}

function StatusIcon({ status }: { status?: string }) {
  if (status === "completed") return <IconCircleCheck size={14} />;
  if (status === "failed" || status === "timeout") return <IconCircleX size={14} />;
  if (status === "running") return <IconLoader2 size={14} />;
  return <IconClock size={14} />;
}

const KIND_TO_STEP: Record<string, string> = {
  train: "train",
  gate: "gate",
  ingest: "ingest",
  build_dataset: "dataset",
  lighten: "lighten",
  package: "package_sync",
  data_qa: "data_qa",
  label_review: "label_review",
  annotate_init: "annotate",
  sim_eval: "gate",
  carla_launch: "sim_generate",
  carla_import: "sim_generate",
  sim_generate_ack: "sim_generate",
};

export function DashboardPage({ pipeline, dashboard }: Props) {
  const nav = useNavigate();
  const steps = pipeline?.steps || [];
  const next = steps.find((s) => s.id === pipeline?.hint_step) || steps[0];
  const k = dashboard?.kpis || {};
  const host = dashboard?.host || pipeline?.host;
  const integ = dashboard?.integrations || pipeline?.integrations || {};
  const latest = pipeline?.latest_job;
  const recentJobs = [...(dashboard?.recent?.jobs || [])].sort((a, b) => {
    const af = a.status === "failed" || a.status === "timeout" ? 0 : 1;
    const bf = b.status === "failed" || b.status === "timeout" ? 0 : 1;
    if (af !== bf) return af - bf;
    return 0;
  });
  const doneCount = steps.filter((s) => s.done).length;

  const triage: TriageItem[] = [];
  if (host && !host.alive) {
    triage.push({
      tone: Number(host.queued_host_jobs || 0) > 0 ? "bad" : "warn",
      title: "GPU host worker が止まっています",
      body: `${host.detail || host.fix || "launcher\\MLOPS_gpu_worker.bat を起動"}${
        host.queued_host_jobs ? `（待ち ${host.queued_host_jobs}）` : ""
      }`,
    });
  }
  if (Number(k.jobs_failed || 0) > 0) {
    triage.push({
      tone: "bad",
      title: `失敗ジョブ ${k.jobs_failed}`,
      body: "直近のジョブ一覧でエラー内容を確認してください。",
    });
  }
  if (Number(k.issues_open || 0) > 0) {
    triage.push({
      tone: "bad",
      title: `未解決の課題 ${k.issues_open}`,
      body: "課題タブで追跡できます。",
      go: "/issues",
    });
  }
  if (Number(k.rejected || 0) > 0) {
    triage.push({
      tone: "warn",
      title: `却下モデル ${k.rejected}`,
      body: "合格判定の結果・理由をジョブ詳細で確認してください。",
      go: "/data?tab=models",
    });
  }

  const kpis = [
    { label: "サンプル", value: k.samples, path: "/data?tab=samples" },
    { label: "データセット", value: k.datasets, path: "/data?tab=datasets" },
    { label: "合格モデル", value: k.passed, path: "/data?tab=models" },
    { label: "UGV配送完了", value: k.sync_acked, path: "/data?tab=deliveries" },
  ];

  const liveRunning = latest && (latest.status === "running" || latest.status === "queued");
  const liveFailed = latest && (latest.status === "failed" || latest.status === "timeout");

  return (
    <Stack gap="md">
      <SystemHealth host={host} integrations={integ} />

      <TriageBand
        nextBody={pipeline?.hint || "パイプラインを読み込み中…"}
        nextMeta={[
          dashboard?.updated_at ? `更新 ${when(dashboard.updated_at)}` : null,
          `${doneCount}/${steps.length || 11} 工程にデータあり`,
          latest ? `最新ジョブ ${latest.kind} ${statusJa(latest.status)}` : null,
        ]
          .filter(Boolean)
          .join(" · ")}
        actionLabel={next ? `工程 ${next.n} を実行` : "フローを開く"}
        onAction={() => nav(next ? `/flow/${next.id}` : "/flow")}
        secondaryLabel={Number(k.issues_open || 0) > 0 ? `未解決課題 ${k.issues_open}` : undefined}
        onSecondary={Number(k.issues_open || 0) > 0 ? () => nav("/issues") : undefined}
        items={triage}
        onOpenItem={(go) => nav(go)}
      />

      {liveRunning ? <JobProgress jobId={latest.job_id} label={latest.kind || "ジョブ"} /> : null}

      {liveFailed ? (
        <ResultPanel
          label={latest.kind || "最新ジョブ"}
          job={{ status: latest.status, error: latest.error, result: latest.result_json as never }}
        />
      ) : null}

      <div>
        <Text className="ugv-kicker" mb={8}>
          成果指標
        </Text>
        <SimpleGrid cols={{ base: 2, sm: 4 }} spacing="sm">
          {kpis.map((item) => {
            const Glyph = KPI_GLYPHS[item.label];
            return (
              <Box
                key={item.label}
                className="ugv-panel ugv-step-tile ugv-kpi"
                p="sm"
                role="button"
                tabIndex={0}
                style={{ cursor: "pointer" }}
                onClick={() => nav(item.path)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    nav(item.path);
                  }
                }}
              >
                <div className="ugv-kpi-row">
                  {Glyph ? (
                    <IconWell tone="steel" size="md">
                      <Glyph size={18} stroke={1.7} />
                    </IconWell>
                  ) : null}
                  <div>
                    <Text className="ugv-brand ugv-kpi-value" style={{ fontSize: "1.9rem" }}>
                      {Number(item.value || 0).toLocaleString("ja-JP")}
                    </Text>
                    <Text size="xs" c="dimmed" tt="uppercase" fw={600} style={{ letterSpacing: "0.08em" }}>
                      {item.label}
                    </Text>
                  </div>
                </div>
              </Box>
            );
          })}
        </SimpleGrid>
      </div>

      <PhaseStrip
        steps={steps}
        phases={pipeline?.phases}
        hintStepId={pipeline?.hint_step}
        onSelectPhase={(id) => nav(`/flow/${id}`)}
      />

      <Box className="ugv-panel" p="md">
        <Group justify="space-between" mb="sm">
          <Text className="ugv-kicker">最近のジョブ</Text>
          <Button
            variant="subtle"
            color="steel"
            size="compact-xs"
            rightSection={<IconArrowRight size={12} />}
            onClick={() => nav("/flow")}
          >
            フローへ
          </Button>
        </Group>
        <Stack gap={4}>
          {recentJobs.slice(0, 5).map((j) => {
            const stepId = KIND_TO_STEP[j.kind];
            return (
              <Group
                key={j.job_id}
                className="ugv-job-row"
                justify="space-between"
                wrap="nowrap"
                gap="xs"
                p={6}
                role={stepId ? "button" : undefined}
                tabIndex={stepId ? 0 : undefined}
                style={{ borderRadius: 4, cursor: stepId ? "pointer" : "default" }}
                onClick={() => stepId && nav(`/flow/${stepId}`)}
                onKeyDown={(e) => {
                  if (stepId && (e.key === "Enter" || e.key === " ")) {
                    e.preventDefault();
                    nav(`/flow/${stepId}`);
                  }
                }}
              >
                <Text size="xs" c="dimmed" w={64} fw={600}>
                  {when(j.finished_at || j.created_at)}
                </Text>
                <Text size="xs" c="orange.8" w={80} fw={700}>
                  {j.kind}
                </Text>
                <Text size="xs" style={{ flex: 1 }} lineClamp={1}>
                  {j.job_id.slice(0, 8)}…
                  {j.error ? ` · ${j.error}` : ""}
                </Text>
                <Badge
                  size="sm"
                  color={j.status === "completed" ? "teal" : j.status === "failed" ? "red" : "orange"}
                  variant="filled"
                  leftSection={<StatusIcon status={j.status} />}
                >
                  {statusJa(j.status)}
                </Badge>
              </Group>
            );
          })}
          {!recentJobs.length ? (
            <EmptyState
              art="missions"
              compact
              title="まだジョブがありません"
              body="11工程フローから最初の作業を始めると、ここに直近の実行結果が出ます。"
              actionLabel="フローを開く"
              onAction={() => nav("/flow")}
            />
          ) : null}
        </Stack>
      </Box>
    </Stack>
  );
}
