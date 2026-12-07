import { useEffect, useMemo, useRef } from "react";
import { Badge, Box, Group, Stack, Text, Tooltip } from "@mantine/core";
import { IconCheck, IconCircleDot, IconDiamond } from "@tabler/icons-react";
import type { PipelineStep } from "@/api/client";
import { PHASE_GLYPHS, STEP_GLYPHS } from "@/visual/glyphs";

type Props = {
  steps: PipelineStep[];
  phases?: string[];
  selectedId?: string;
  hintStepId?: string;
  onSelect: (id: string) => void;
};

const PHASE_FALLBACK = ["取得", "ラベル", "学習", "配備"];

const PHASE_BLURB: Record<string, string> = {
  取得: "置く → 登録 → 確認",
  ラベル: "付ける → 照合",
  学習: "版作成 → 学習 → 合格判定",
  配備: "軽量化 → 車両へ送る",
};

const SHORT_BY_ID: Record<string, string> = {
  sim_generate: "シミュで作成",
  collect: "データを置く",
  ingest: "カタログ登録",
  data_qa: "中身を確認",
  annotate: "ラベル付け",
  label_review: "照合確認",
  dataset: "学習用にまとめる",
  train: "学習",
  gate: "合格判定",
  lighten: "軽量化",
  package_sync: "車両へ送る",
};

function shortTitle(step: PipelineStep) {
  return SHORT_BY_ID[step.id] || step.title.replace(/する$/, "");
}

function stateLabel(s: PipelineStep, isNext: boolean, active: boolean) {
  if (s.done) return "済";
  if (isNext) return "次";
  if (active) return "選択中";
  if (s.optional) return "任意";
  return "未";
}

export function FlowRail({ steps, phases, selectedId, hintStepId, onSelect }: Props) {
  const spineRef = useRef<HTMLDivElement>(null);
  const nodeRefs = useRef<Record<string, HTMLButtonElement | null>>({});

  const phaseOrder = useMemo(() => {
    if (phases?.length) return phases;
    const seen: string[] = [];
    for (const s of steps) {
      const p = s.phase || "その他";
      if (!seen.includes(p)) seen.push(p);
    }
    return seen.length ? seen : PHASE_FALLBACK;
  }, [phases, steps]);

  const byPhase = useMemo(() => {
    const map = new Map<string, PipelineStep[]>();
    for (const p of phaseOrder) map.set(p, []);
    for (const s of steps) {
      const p = s.phase || phaseOrder[phaseOrder.length - 1] || "その他";
      if (!map.has(p)) map.set(p, []);
      map.get(p)!.push(s);
    }
    return phaseOrder
      .map((p) => ({ phase: p, steps: map.get(p) || [] }))
      .filter((g) => g.steps.length > 0);
  }, [steps, phaseOrder]);

  const activePhase =
    steps.find((s) => s.id === selectedId)?.phase ||
    steps.find((s) => s.id === hintStepId)?.phase ||
    byPhase[0]?.phase;

  useEffect(() => {
    if (!selectedId) return;
    const el = nodeRefs.current[selectedId];
    el?.scrollIntoView({ behavior: "smooth", inline: "center", block: "nearest" });
  }, [selectedId]);

  const jumpPhase = (phase: string) => {
    const group = byPhase.find((g) => g.phase === phase);
    if (!group?.steps.length) return;
    const prefer =
      group.steps.find((s) => s.id === hintStepId) ||
      group.steps.find((s) => !s.done) ||
      group.steps[0];
    onSelect(prefer.id);
  };

  const doneCount = steps.filter((s) => s.done).length;
  const total = steps.length || 11;

  return (
    <Box className="ugv-flow-rail">
      {/* Level 1 — phase overview (Rockwell L1 / mission phase indicators) */}
      <div
        className="ugv-phase-overview"
        role="navigation"
        aria-label="パイプラインフェーズ"
      >
        {byPhase.map((group, i) => {
          const doneN = group.steps.filter((s) => s.done).length;
          const allDone = doneN === group.steps.length && group.steps.length > 0;
          const isHint = group.steps.some((s) => s.id === hintStepId);
          const isActive = group.phase === activePhase;
          const pct = group.steps.length ? Math.round((doneN / group.steps.length) * 100) : 0;
          return (
            <button
              key={group.phase}
              type="button"
              className={[
                "ugv-phase-chip",
                allDone ? "is-done" : "",
                isHint ? "is-hint" : "",
                isActive ? "is-active" : "",
              ]
                .filter(Boolean)
                .join(" ")}
              onClick={() => jumpPhase(group.phase)}
              aria-current={isActive ? "true" : undefined}
              aria-label={`${group.phase} ${doneN}/${group.steps.length}${isHint ? " 推奨あり" : ""}`}
            >
              {(() => {
                const PhaseIcon = PHASE_GLYPHS[group.phase];
                return PhaseIcon ? (
                  <span className="ugv-phase-chip-glyph">
                    <PhaseIcon size={15} stroke={1.8} />
                  </span>
                ) : (
                  <span className="ugv-phase-chip-index">{i + 1}</span>
                );
              })()}
              <span className="ugv-phase-chip-body">
                <span className="ugv-phase-chip-name">{group.phase}</span>
                <span className="ugv-phase-chip-blurb">{PHASE_BLURB[group.phase] || ""}</span>
                <span className="ugv-phase-chip-bar" aria-hidden>
                  <span style={{ width: `${pct}%` }} />
                </span>
              </span>
              <span className="ugv-phase-chip-count">
                {doneN}/{group.steps.length}
              </span>
            </button>
          );
        })}
      </div>

      <Group justify="space-between" wrap="wrap" gap="xs" mb={10} mt={4}>
        <Text size="xs" c="dimmed" fw={600}>
          全体 {doneCount}/{total} · 状態は色・アイコン・文言で表示
        </Text>
        <Group gap="md">
          <Text size="xs" c="dimmed">
            <span className="ugv-legend-mark is-done">
              <IconCheck size={10} stroke={2.5} />
            </span>{" "}
            済
          </Text>
          <Text size="xs" c="dimmed">
            <span className="ugv-legend-mark is-next">●</span> 次
          </Text>
          <Text size="xs" c="dimmed">
            <span className="ugv-legend-mark is-active">◎</span> 選択
          </Text>
          <Text size="xs" c="dimmed">
            <span className="ugv-legend-mark">○</span> 未
          </Text>
        </Group>
      </Group>

      {/* Level 2 — continuous step spine */}
      <div
        className="ugv-flow-spine"
        ref={spineRef}
        role="list"
        aria-label="11工程ステッパー"
      >
        {steps.map((s, i) => {
          const active = s.id === selectedId;
          const isNext = s.id === hintStepId;
          const prevDone = i === 0 || Boolean(steps[i - 1]?.done);
          const StepIcon = STEP_GLYPHS[s.id];
          const cls = [
            "ugv-spine-step",
            s.done ? "is-done" : "",
            isNext ? "is-next" : "",
            active ? "is-active" : "",
            s.optional ? "is-optional" : "",
          ]
            .filter(Boolean)
            .join(" ");

          return (
            <div key={s.id} className="ugv-spine-item" role="listitem">
              {i > 0 ? (
                <span
                  className={`ugv-spine-link${prevDone || s.done ? " is-lit" : ""}`}
                  aria-hidden
                />
              ) : null}
              <Tooltip
                label={`${s.title} · ${s.count ?? 0}${s.unit ? ` ${s.unit}` : ""}${
                  s.optional ? "（任意）" : ""
                }`}
                withArrow
                openDelay={250}
              >
                <button
                  type="button"
                  className={cls}
                  ref={(el) => {
                    nodeRefs.current[s.id] = el;
                  }}
                  onClick={() => onSelect(s.id)}
                  aria-current={active ? "step" : undefined}
                  aria-label={`工程${s.n} ${s.title} ${stateLabel(s, isNext, active)} ${s.count ?? 0}${
                    s.unit || ""
                  }`}
                >
                  <span className="ugv-spine-glyph" aria-hidden>
                    {s.done ? (
                      <IconCheck size={16} stroke={2.4} />
                    ) : StepIcon ? (
                      <StepIcon size={16} stroke={1.8} />
                    ) : s.optional ? (
                      <IconDiamond size={14} stroke={1.8} />
                    ) : isNext ? (
                      <IconCircleDot size={16} stroke={1.8} />
                    ) : (
                      <span style={{ fontFamily: '"Barlow Condensed", sans-serif', fontWeight: 700 }}>
                        {s.n}
                      </span>
                    )}
                  </span>
                  <span className="ugv-spine-meta">
                    <span className="ugv-spine-phase">{s.phase || ""}</span>
                    <span className="ugv-spine-title">{shortTitle(s)}</span>
                    <span className="ugv-spine-metric">
                      <strong>{Number(s.count || 0).toLocaleString("ja-JP")}</strong>
                      {s.unit ? ` ${s.unit}` : ""}
                    </span>
                    <span className="ugv-spine-state">{stateLabel(s, isNext, active)}</span>
                  </span>
                </button>
              </Tooltip>
            </div>
          );
        })}
      </div>
    </Box>
  );
}

export function FlowProgress({
  steps,
  hintStepId,
  selected,
  hintText,
}: {
  steps: PipelineStep[];
  hintStepId?: string;
  selected?: PipelineStep | null;
  hintText?: string;
}) {
  const doneCount = steps.filter((s) => s.done).length;
  const total = steps.length || 11;
  const pct = Math.round((doneCount / total) * 100);
  const hint = steps.find((s) => s.id === hintStepId);

  return (
    <Stack gap={8}>
      <Group justify="space-between" wrap="wrap" gap="xs" align="flex-end">
        <div>
          <Text className="ugv-kicker">Mission flow</Text>
          <Group gap="sm" align="baseline">
            <Text className="ugv-brand ugv-kpi-value" style={{ fontSize: "1.6rem" }}>
              {doneCount}
              <Text span c="dimmed" style={{ fontSize: "1rem" }}>
                /{total}
              </Text>
            </Text>
            <Text size="sm" fw={600}>
              データがある工程
            </Text>
          </Group>
        </div>
        <Group gap={6}>
          {selected?.phase ? (
            <Badge color="steel" variant="filled">
              表示中: {selected.phase}
            </Badge>
          ) : null}
          {hint ? (
            <Badge color="orange" variant="filled">
              推奨 STEP {hint.n}
            </Badge>
          ) : null}
        </Group>
      </Group>
      <Box
        className="ugv-progress-track"
        style={{ height: 8 }}
        role="progressbar"
        aria-valuenow={doneCount}
        aria-valuemin={0}
        aria-valuemax={total}
        aria-label="工程データ充足"
      >
        <Box className="ugv-progress-fill" style={{ width: `${pct}%`, animation: "none" }} />
      </Box>
      {hintText ? (
        <Text size="sm" c="dimmed" fw={500} maw={720}>
          {hintText}
        </Text>
      ) : null}
    </Stack>
  );
}
