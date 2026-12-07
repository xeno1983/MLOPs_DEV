import { useEffect, useMemo, useRef, useState } from "react";
import { Select, Stack, Text, TextInput } from "@mantine/core";
import { useSearchParams } from "react-router-dom";
import { StepShell } from "@/components/ops/StepShell";
import { DatasetSourceTree } from "@/components/ops/DatasetSourceTree";
import { useCatalogJob } from "@/hooks/useCatalogJob";
import { useFlowOptions } from "@/hooks/useFlowOptions";
import {
  catalogApi,
  type DatasetEligible,
  type HostStatus,
  type PipelineStep,
} from "@/api/client";
import { OSS_HUB } from "@/api/ossHub";

type Props = {
  step: PipelineStep;
  host?: HostStatus | null;
  onRefresh?: () => void;
};

const TASK_META: Record<string, { id: string; name: string }> = {
  obstacle_cls: { id: "ds-obstacle-01", name: "obstacle v1" },
  detection: { id: "ds-detect-01", name: "detection v1" },
  e2e: { id: "ds-e2e-01", name: "e2e v1" },
  autoe2e: { id: "ds-autoe2e-01", name: "autoe2e v1" },
};

export function DatasetStep({ step, host, onRefresh }: Props) {
  const { options } = useFlowOptions();
  const job = useCatalogJob();
  const [params] = useSearchParams();
  const prefillMission = useRef((params.get("mission") || "").trim());
  const [datasetId, setDatasetId] = useState("ds-obstacle-01");
  const [name, setName] = useState("obstacle v1");
  const [task, setTask] = useState("obstacle_cls");
  const [missionIds, setMissionIds] = useState<string[]>([]);
  const [sampleIds, setSampleIds] = useState<string[]>([]);
  const [rig, setRig] = useState<string | null>(null);
  const [aeHint, setAeHint] = useState("");
  const [missionReady, setMissionReady] = useState("");
  const [eligible, setEligible] = useState<DatasetEligible | null>(null);
  const [eligibleLoading, setEligibleLoading] = useState(false);
  const [eligibleError, setEligibleError] = useState("");
  const lakefs = OSS_HUB.find((t) => t.key === "lakefs");

  const isAutoe2e = task === "autoe2e";
  const supportsSamplePick = !isAutoe2e;

  const versions = useMemo(() => eligible?.versions || [], [eligible]);

  const rigs = useMemo(
    () => [
      { value: "", label: "既定の rig" },
      ...(options?.autoe2e_rigs || []).map((r) => ({ value: r.id, label: r.label || r.id })),
    ],
    [options],
  );

  const missionOptions = useMemo(() => {
    const rows = eligible?.missions || [];
    return rows.map((m) => ({
      value: m.mission_id,
      label: `${m.mission_id} · 利用可 ${m.eligible ?? 0} / 全 ${m.samples ?? 0}${m.ready ? "" : "（不足）"}`,
      disabled: !m.ready,
    }));
  }, [eligible]);

  useEffect(() => {
    if (options?.suggested_task && TASK_META[options.suggested_task]) {
      const t = options.suggested_task;
      setTask(t);
      setDatasetId(TASK_META[t].id);
      setName(TASK_META[t].name);
    }
    const town = (options?.autoe2e_rigs || []).find((r) => String(r.id).includes("carla-town01"));
    if (town) setRig(town.id);
  }, [options]);

  useEffect(() => {
    const meta = TASK_META[task];
    if (meta) {
      setDatasetId(meta.id);
      setName(meta.name);
    }
    setMissionIds([]);
    setSampleIds([]);
  }, [task]);

  useEffect(() => {
    let cancelled = false;
    setEligibleLoading(true);
    setEligibleError("");
    void catalogApi
      .datasetEligible(task)
      .then((data) => {
        if (cancelled) return;
        setEligible(data);
        const want = prefillMission.current;
        const version = want
          ? (data.versions || []).find((v) => v.mission_id === want || v.version_id === want)
          : null;
        if (version) {
          setMissionIds([version.mission_id || version.version_id]);
          setSampleIds([]);
          prefillMission.current = "";
        } else if (task === "autoe2e") {
          const ready = (data.missions || []).filter((m) => m.ready).map((m) => m.mission_id);
          setMissionIds((prev) => {
            if (want && ready.includes(want)) {
              prefillMission.current = "";
              return [want];
            }
            if (prev.length) return prev.filter((id) => (data.missions || []).some((m) => m.mission_id === id));
            return ready.length === 1 ? [ready[0]] : [];
          });
        }
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          setEligible(null);
          setEligibleError(err instanceof Error ? err.message : "候補データの取得に失敗しました");
        }
      })
      .finally(() => {
        if (!cancelled) setEligibleLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [task]);

  useEffect(() => {
    let cancelled = false;
    if (task !== "autoe2e") {
      setAeHint("知覚はラベル必須。e2e は cmd_vel。autoe2e は Autoware 切出し＋GPU host worker。");
      setMissionReady("");
      return;
    }
    setAeHint("autoe2e 前提を確認中…");
    void catalogApi
      .autoe2eStatus()
      .then((st) => {
        if (cancelled) return;
        const checks = st.checks || [];
        const bad = checks.filter((c) => !c.ok);
        const lines = checks.map((c) => `${c.ok ? "✓" : "✗"} ${c.name}: ${c.detail || ""}`).join(" | ");
        setAeHint(
          st.ok
            ? `AutoE2E 前提 OK。mission 必須。 ${lines}`
            : `未準備: ${bad.map((c) => c.name).join(", ")} — ${lines}`,
        );
      })
      .catch(() => {
        if (!cancelled) setAeHint("autoe2e status 取得失敗");
      });
    return () => {
      cancelled = true;
    };
  }, [task]);

  const autoMissionId = missionIds[0] || null;

  useEffect(() => {
    let cancelled = false;
    if (task !== "autoe2e") return;
    if (!autoMissionId) {
      setMissionReady("AutoE2E には登録データの版選択が必要です。");
      return;
    }
    setMissionReady(`版 ${autoMissionId} の AutoE2E 可否を確認中…`);
    void catalogApi
      .missionAutoe2e(autoMissionId)
      .then((ae) => {
        if (cancelled) return;
        setMissionReady(
          ae.ready
            ? `AutoE2E ready · frames≈${ae.frames ?? "?"} · max samples≈${ae.max_samples ?? "?"}`
            : `AutoE2E 不可: ${(ae.reasons || []).join("; ") || "理由不明"}`,
        );
      })
      .catch(() => {
        if (!cancelled) setMissionReady(`版 ${autoMissionId} の AutoE2E 判定を取得できませんでした。`);
      });
    return () => {
      cancelled = true;
    };
  }, [task, autoMissionId]);

  const blocked: string[] = [];
  if (!datasetId.trim()) blocked.push("データセット ID を入れてください");
  if (isAutoe2e && !missionIds.length) blocked.push("登録データの版を選んでください");
  if (supportsSamplePick && !sampleIds.length && !missionIds.length) {
    blocked.push("データ版を開き、含めるファイルを選んでください");
  }
  if (task === "autoe2e" && host && !host.alive) {
    blocked.push(host.detail || host.fix || "GPU host worker が停止中です");
  }
  if (!eligibleLoading && eligible && (eligible.n_ready || 0) === 0 && (eligible.missions || []).length > 0) {
    blocked.push("このタスクで使える登録データがありません（ラベル／センサ不足）");
  }
  if (!eligibleLoading && eligible && !(eligible.missions || []).length) {
    blocked.push("カタログに登録済みの走行データがありません（工程3へ）");
  }

  const selectedVersionCount = versions.filter((v) => {
    const id = v.mission_id || v.version_id;
    if (missionIds.includes(id)) return true;
    return (v.files || []).some((f) => sampleIds.includes(f.sample_id));
  }).length;
  const selectedSummary = supportsSamplePick
    ? `選択中: データ版 ${selectedVersionCount} · 個別ファイル ${sampleIds.length}`
    : `選択中: データ版 ${missionIds.length}`;

  return (
    <StepShell
      stepN={step.n}
      title={step.title}
      description="カタログに登録した走行データから学習用の一式（データセット版）を作ります。版＝まとめたセット、下の階層で個別ファイルを選べます。"
      toolsNote="使うもの: データ保管（SeaweedFS）+ 版管理（LakeFS）。"
      relatedHref={lakefs?.url}
      relatedLabel="LakeFS を開く"
      primaryLabel="データセットを生成"
      primaryLoading={job.loading}
      blockedReasons={blocked}
      onPrimary={async () => {
        const body: Record<string, unknown> = {
          dataset_id: datasetId.trim(),
          name: name.trim() || datasetId.trim(),
          task,
          mission_ids: missionIds,
          mission_id: missionIds[0] || null,
        };
        if (supportsSamplePick && sampleIds.length) body.sample_ids = sampleIds;
        if (task === "autoe2e" && rig) body.autoe2e_rig = rig;
        await job.run("/datasets/build", body);
      }}
      activeJobId={job.jobId}
      jobLabel="データセット生成"
      result={job.result}
      onRetry={() => void job.retry()}
      onJobDone={(j) => {
        job.onJobDone(j);
        onRefresh?.();
      }}
    >
      <Stack gap="sm">
        <Select
          label="タスク"
          data={[
            { value: "obstacle_cls", label: "obstacle_cls（知覚）" },
            { value: "e2e", label: "e2e" },
            { value: "detection", label: "detection" },
            { value: "autoe2e", label: "autoe2e（Autoware AutoE2E・GPU host worker）" },
          ]}
          value={task}
          onChange={(v) => v && setTask(v)}
        />
        <Text size="sm" c="dimmed">
          {aeHint}
        </Text>

        {isAutoe2e ? (
          <Select
            label="登録データ（版）"
            placeholder={eligibleLoading ? "読み込み中…" : "選んでください"}
            data={missionOptions}
            value={autoMissionId}
            onChange={(v) => setMissionIds(v ? [v] : [])}
            searchable
            nothingFoundMessage="取込済みデータがありません"
          />
        ) : (
          <Stack gap={6}>
            <Text size="sm" fw={600}>
              含めるサンプル
            </Text>
            <DatasetSourceTree
              versions={versions}
              sampleIds={sampleIds}
              missionIds={missionIds}
              loading={eligibleLoading}
              onChange={(nextSamples, nextMissions) => {
                setSampleIds(nextSamples);
                setMissionIds(nextMissions);
              }}
            />
          </Stack>
        )}

        <Text size="sm" c="dimmed">
          {eligibleError || selectedSummary}
          {eligible && !eligibleError
            ? ` · 候補版 ${eligible.n_ready ?? 0}/${eligible.n_missions ?? 0}`
            : ""}
        </Text>

        <TextInput label="データセット ID" value={datasetId} onChange={(e) => setDatasetId(e.currentTarget.value)} />
        <TextInput label="表示名" value={name} onChange={(e) => setName(e.currentTarget.value)} />

        {task === "autoe2e" ? (
          <Select
            label="AutoE2E rig（Town01 の 6 カメラは carla-town01）"
            data={rigs.map((r) => (r.value === "" ? { value: "__default__", label: r.label } : r))}
            value={rig || "__default__"}
            onChange={(v) => setRig(!v || v === "__default__" ? null : v)}
          />
        ) : null}
        {missionReady ? (
          <Text size="sm" c={missionReady.includes("不可") || missionReady.includes("必要") ? "orange" : "dimmed"}>
            {missionReady}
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
