import { Text } from "@mantine/core";
import { useNavigate } from "react-router-dom";
import { StepShell } from "@/components/ops/StepShell";
import type { HostStatus, PipelineStep } from "@/api/client";
import { OSS_HUB } from "@/api/ossHub";

type Props = {
  step: PipelineStep;
  host?: HostStatus | null;
  onRefresh?: () => void;
};

export function PlaceholderStep({ step }: Props) {
  const nav = useNavigate();
  const related = OSS_HUB.find((t) => t.ui && t.steps.includes(step.id));
  return (
    <StepShell
      stepN={step.n}
      title={step.title}
      description="この工程 ID 用の専用フォームはまだありません。フロー一覧から別の工程を選ぶか、関連ツールを開いてください。"
      toolsNote={related ? `関連ツール: ${related.name}。` : "関連ツールなし。"}
      relatedHref={related?.url}
      relatedLabel={related ? `${related.name} を開く` : undefined}
      primaryLabel="フロー一覧へ戻る"
      onPrimary={() => nav("/flow")}
    >
      <Text size="sm" c="dimmed">
        件数: {step.count ?? 0} {step.unit || ""}
        {step.optional ? " · 任意工程" : ""}
      </Text>
    </StepShell>
  );
}
