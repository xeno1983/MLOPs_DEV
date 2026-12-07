import { useMemo } from "react";
import { Box, Text } from "@mantine/core";
import type { PipelineStep } from "@/api/client";
import { PHASE_GLYPHS } from "@/visual/glyphs";

type Props = {
  steps: PipelineStep[];
  phases?: string[];
  hintStepId?: string;
  onSelectPhase: (stepId: string) => void;
};

const PHASE_FALLBACK = ["取得", "ラベル", "学習", "配備"];

const PHASE_BLURB: Record<string, string> = {
  取得: "置く → 登録 → 確認",
  ラベル: "付ける → 照合",
  学習: "版作成 → 学習 → 合格判定",
  配備: "軽量化 → 車両へ送る",
};

export function PhaseStrip({ steps, phases, hintStepId, onSelectPhase }: Props) {
  const byPhase = useMemo(() => {
    const phaseOrder = phases?.length
      ? phases
      : (() => {
          const seen: string[] = [];
          for (const s of steps) {
            const p = s.phase || "その他";
            if (!seen.includes(p)) seen.push(p);
          }
          return seen.length ? seen : PHASE_FALLBACK;
        })();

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
  }, [steps, phases]);

  const jump = (phase: string) => {
    const group = byPhase.find((g) => g.phase === phase);
    if (!group?.steps.length) return;
    const prefer =
      group.steps.find((s) => s.id === hintStepId) ||
      group.steps.find((s) => !s.done) ||
      group.steps[0];
    onSelectPhase(prefer.id);
  };

  return (
    <Box>
      <Text className="ugv-kicker" mb={8}>
        フェーズ概観
      </Text>
      <div className="ugv-phase-overview" role="navigation" aria-label="パイプラインフェーズ">
        {byPhase.map((group, i) => {
          const doneN = group.steps.filter((s) => s.done).length;
          const allDone = doneN === group.steps.length && group.steps.length > 0;
          const isHint = group.steps.some((s) => s.id === hintStepId);
          const pct = group.steps.length ? Math.round((doneN / group.steps.length) * 100) : 0;
          return (
            <button
              key={group.phase}
              type="button"
              className={[
                "ugv-phase-chip",
                allDone ? "is-done" : "",
                isHint ? "is-hint" : "",
              ]
                .filter(Boolean)
                .join(" ")}
              onClick={() => jump(group.phase)}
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
      <Text size="xs" c="dimmed" mt={8}>
        詳細な11工程はフロー画面で操作します。フェーズをクリックすると該当工程へ移動します。
      </Text>
    </Box>
  );
}
