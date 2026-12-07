import { useCallback, useEffect, useState } from "react";
import { Button, Code, Group, Select, Stack, Text, TextInput } from "@mantine/core";
import { useNavigate } from "react-router-dom";
import { StepShell } from "@/components/ops/StepShell";
import { useCatalogJob } from "@/hooks/useCatalogJob";
import { useFlowOptions } from "@/hooks/useFlowOptions";
import { catalogApi, type HostStatus, type PipelineStep } from "@/api/client";

type Props = {
  step: PipelineStep;
  host?: HostStatus | null;
  onRefresh?: () => void;
};

export function SimGenerateStep({ step, host, onRefresh }: Props) {
  const nav = useNavigate();
  const { options, refresh: refreshOpts } = useFlowOptions();
  const job = useCatalogJob();
  const [statusText, setStatusText] = useState("CARLA / Autoware 状態を読み込み中…");
  const [bags, setBags] = useState<Array<{ value: string; label: string }>>([]);
  const [bag, setBag] = useState<string | null>(null);
  const [missionId, setMissionId] = useState("");
  const [inboxId, setInboxId] = useState<string | null>(null);
  const [hintCmd, setHintCmd] = useState("");
  const [launching, setLaunching] = useState(false);

  const inbox = (options?.inbox || []).map((m) => ({
    value: m.mission_id,
    label: `${m.mission_id}（${m.files || 0} ファイル）`,
  }));

  const refreshCarla = useCallback(async () => {
    try {
      const st = await catalogApi.carlaStatus();
      const launch = (st.launch || {}) as Record<string, unknown>;
      const probe = (launch.probe || {}) as Record<string, unknown>;
      const listen = probe.listening ? "TCP 応答あり" : `未起動（port ${probe.port || 2000}）`;
      const root = launch.carla_root ? `CARLA_ROOT=${launch.carla_root}` : "CARLA_ROOT 未設定";
      setStatusText(
        `${st.ok ? `Autoware OK ／ bag ${st.bag_count || 0}` : "Autoware 未検出"} ／ ${root} ／ ${listen}` +
          (launch.host_worker_required ? " ／ 要: scripts\\carla-host-agent.ps1" : ""),
      );
    } catch {
      setStatusText("CARLA 状態の取得に失敗");
    }
  }, []);

  useEffect(() => {
    void refreshCarla();
    void catalogApi
      .carlaBags()
      .then((bj) => {
        const list = bj.bags || [];
        setBags(
          list.map((b) => ({
            value: b.relpath,
            label: `${b.relpath}（${Math.round((b.size_bytes || 0) / 1024)} KB）`,
          })),
        );
      })
      .catch(() => setBags([]));
  }, [refreshCarla]);

  async function launch(components: string[]) {
    setLaunching(true);
    job.setError(null);
    try {
      const started = await catalogApi.post<{ job_id?: string; hint?: string }>("/carla/launch", {
        components,
        wait_ready_sec: components.includes("server") ? 90 : 0,
      });
      const needServer = components.includes("server");
      let ready = false;
      const tries = needServer ? 60 : 20;
      for (let i = 0; i < tries; i++) {
        await new Promise((r) => setTimeout(r, 2000));
        const st = await catalogApi.carlaStatus().catch(() => null);
        const listening = Boolean(
          st &&
            (st.launch as Record<string, unknown>)?.probe &&
            ((st.launch as Record<string, unknown>).probe as Record<string, unknown>)?.listening,
        );
        setStatusText(`CARLA 待ち ${i + 1}/${tries}${listening ? " — 応答あり" : " — 未応答"}`);
        if (listening) {
          ready = true;
          break;
        }
        if (started.job_id) {
          const j = await catalogApi.job(started.job_id).catch(() => null);
          if (j?.status === "failed") throw new Error(String(j.error || "host job failed"));
          if (j?.status === "completed" && !needServer) {
            ready = true;
            break;
          }
        }
      }
      await refreshCarla();
      if (!ready) {
        throw new Error("CARLA が起動しません。scripts\\carla-host-agent.ps1 を起動して再試行してください。");
      }
      onRefresh?.();
    } catch (e) {
      job.setError(e instanceof Error ? e.message : String(e));
    } finally {
      setLaunching(false);
    }
  }

  return (
    <StepShell
      stepN={step.n}
      title={step.title}
      description="Town01 推奨。CARLA host agent が必要です。Mine_01 は任意。"
      toolsNote="使うもの: CARLA + ROS2 bag（ホスト）。"
      primaryLabel="受け渡しフォルダの bag を確認した"
      primaryLoading={job.loading}
      blockedReasons={!inboxId ? ["確認する走行フォルダを選ぶか、工程2へスキップ"] : []}
      onPrimary={async () => {
        if (!inboxId) return;
        await job.run("/pipeline/sim-generate", {
          action: "ack",
          note: "operator ack",
          mission_id: inboxId,
        });
      }}
      activeJobId={job.jobId}
      jobLabel="シミュ確認"
      result={job.result}
      onRetry={() => void job.retry()}
      onJobDone={(j) => {
        job.onJobDone(j);
        onRefresh?.();
      }}
      secondary={
        <Button variant="default" onClick={() => nav("/flow/collect")}>
          工程2（置く）へ / スキップ
        </Button>
      }
    >
      <Stack gap="sm">
        <Text size="sm" c="dimmed">
          推奨: <Code>.\scripts\start-carla.ps1 -Map Town01</Code> ＋ Town01 recorder。手動は{" "}
          <Code>start-carla-offroad.ps1</Code>。
        </Text>
        <Text size="sm" c="dimmed">
          {statusText}
        </Text>
        {host && !host.alive ? (
          <Text size="sm" c="orange">
            GPU host worker 停止中 — CARLA 起動は host agent / worker が必要です。
          </Text>
        ) : null}
        <Group gap="xs" wrap="wrap">
          <Button size="xs" loading={launching} onClick={() => void launch(["server"])}>
            CARLA 起動
          </Button>
          <Button size="xs" variant="default" loading={launching} onClick={() => void launch(["mining_sim"])}>
            mining_sim（代替）
          </Button>
          <Button
            size="xs"
            variant="default"
            loading={launching}
            onClick={() => void launch(["server", "mining_sim"])}
          >
            CARLA+mining 一括
          </Button>
          <Button
            size="xs"
            variant="default"
            onClick={async () => {
              await job.run("/carla/stop", { components: ["server", "mining_sim"] });
              await refreshCarla();
            }}
          >
            停止
          </Button>
        </Group>
        <Select
          label="Autoware 配下の CARLA bag"
          placeholder="選んでください"
          data={bags}
          value={bag}
          onChange={setBag}
          searchable
        />
        <TextInput
          label="受け渡しフォルダ名（任意）"
          description="data\\inbox に作るフォルダ名。空なら M-CARLA-＜bag名＞になります。"
          placeholder="例: M-CARLA-TOWN01"
          value={missionId}
          onChange={(e) => setMissionId(e.currentTarget.value)}
        />
        <Button
          variant="default"
          disabled={!bag}
          onClick={async () => {
            if (!bag) return;
            await job.run("/carla/import", {
              source: bag,
              mission_id: missionId.trim() || null,
            });
            await refreshOpts();
          }}
        >
          CARLA bag を受け渡しフォルダへコピー
        </Button>
        <Select
          label="すでに受け渡しフォルダにある走行（確認のみ）"
          description="data\\inbox 直下のフォルダです。中身確認後に下のボタンで工程を進めます。"
          data={inbox}
          value={inboxId}
          onChange={setInboxId}
          searchable
          nothingFoundMessage="受け渡しフォルダは空です"
        />
        <Button
          size="xs"
          variant="default"
          onClick={async () => {
            const h = await catalogApi.carlaRecordHint();
            setHintCmd(JSON.stringify(h, null, 2));
          }}
        >
          録画ヒント
        </Button>
        {hintCmd ? (
          <Code block style={{ maxHeight: 140, overflow: "auto" }}>
            {hintCmd}
          </Code>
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
