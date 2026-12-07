import { Badge, Button, Group, Stack, Text, Box } from "@mantine/core";
import { useNavigate, useParams } from "react-router-dom";
import type { HostStatus, PipelineResponse } from "@/api/client";
import { FlowProgress, FlowRail } from "@/components/ops/FlowRail";
import { StepForm } from "@/pages/flow/steps";

type Props = {
  pipeline?: PipelineResponse | null;
  host?: HostStatus | null;
  onRefresh?: () => void;
};

export function FlowPage({ pipeline, host, onRefresh }: Props) {
  const { stepId } = useParams();
  const nav = useNavigate();
  const steps = pipeline?.steps || [];
  const targetId = stepId || pipeline?.hint_step;
  const foundIdx = steps.findIndex((s) => s.id === targetId);
  const selectedIdx = foundIdx >= 0 ? foundIdx : 0;
  const selected = steps[selectedIdx] || steps[0];
  const prev = selectedIdx > 0 ? steps[selectedIdx - 1] : null;
  const next = selectedIdx < steps.length - 1 ? steps[selectedIdx + 1] : null;
  const hint = steps.find((s) => s.id === pipeline?.hint_step);
  const jumpToHint = hint && selected?.id !== hint.id;

  return (
    <Stack gap="md">
      <Box className="ugv-panel" p="md">
        <Group justify="space-between" align="flex-start" wrap="wrap" gap="md">
          <FlowProgress
            steps={steps}
            hintStepId={pipeline?.hint_step}
            selected={selected}
            hintText={pipeline?.hint}
          />
          <Group gap="xs">
            {jumpToHint ? (
              <Button color="signal" size="sm" onClick={() => nav(`/flow/${hint.id}`)}>
                推奨 STEP {hint.n} へ
              </Button>
            ) : null}
            <Button
              variant="default"
              size="sm"
              disabled={!prev}
              onClick={() => prev && nav(`/flow/${prev.id}`)}
            >
              ← 前
            </Button>
            <Button
              variant="light"
              color="signal"
              size="sm"
              disabled={!next}
              onClick={() => next && nav(`/flow/${next.id}`)}
            >
              次 →
            </Button>
          </Group>
        </Group>
      </Box>

      <FlowRail
        steps={steps}
        phases={pipeline?.phases}
        selectedId={selected?.id}
        hintStepId={pipeline?.hint_step}
        onSelect={(id) => nav(`/flow/${id}`)}
      />

      {selected ? (
        <Box className="ugv-flow-focus" p="md">
          <Group justify="space-between" wrap="wrap" gap="sm" align="flex-start">
            <Stack gap={6} style={{ flex: 1, minWidth: 260 }}>
              <Group gap="sm">
                <Badge color="steel" variant="filled" size="lg">
                  STEP {selected.n}
                </Badge>
                {selected.phase ? (
                  <Badge color="gray" variant="outline">
                    {selected.phase}
                  </Badge>
                ) : null}
                {selected.id === pipeline?.hint_step ? (
                  <Badge color="orange" variant="filled">
                    いまの推奨
                  </Badge>
                ) : null}
                {selected.optional ? (
                  <Badge color="gray" variant="light">
                    任意
                  </Badge>
                ) : null}
                <Text fw={700} style={{ fontSize: "1.1rem" }}>
                  {selected.title}
                </Text>
              </Group>
              {selected.how ? (
                <Text size="sm" c="dimmed" maw={780}>
                  {selected.how}
                </Text>
              ) : null}
              {selected.tool ? (
                <Text size="xs" c="dimmed" fw={600}>
                  使うもの: {selected.tool}
                </Text>
              ) : null}
            </Stack>
            <Stack gap={2} align="flex-end">
              <Text className="ugv-brand" style={{ fontSize: "1.8rem", lineHeight: 1 }}>
                {Number(selected.count || 0).toLocaleString("ja-JP")}
              </Text>
              <Text size="xs" c="dimmed" fw={700} tt="uppercase" style={{ letterSpacing: "0.06em" }}>
                {selected.unit || "count"}
              </Text>
            </Stack>
          </Group>
        </Box>
      ) : null}

      {selected ? <StepForm step={selected} host={host} onRefresh={onRefresh} /> : null}
    </Stack>
  );
}
