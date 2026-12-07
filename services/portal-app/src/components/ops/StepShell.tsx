import { Badge, Button, Group, Stack, Text, Box } from "@mantine/core";
import { BlockedReason } from "@/components/ops/BlockedReason";
import { JobProgress } from "@/components/ops/JobProgress";
import { ResultPanel, type JobResultView } from "@/components/ops/ResultPanel";
import type { ReactNode } from "react";

type Props = {
  stepN?: number;
  title: string;
  description?: string;
  toolsNote?: string;
  relatedHref?: string;
  relatedLabel?: string;
  blockedReasons?: string[];
  primaryLabel: string;
  onPrimary: () => void;
  primaryLoading?: boolean;
  secondary?: ReactNode;
  children?: ReactNode;
  activeJobId?: string | null;
  jobLabel?: string;
  result?: JobResultView | null;
  onRetry?: () => void;
  onJobDone?: (job: Record<string, unknown>) => void;
  prevLabel?: string;
  onPrev?: () => void;
  nextLabel?: string;
  onNext?: () => void;
};

export function StepShell({
  stepN,
  title,
  description,
  toolsNote,
  relatedHref,
  relatedLabel,
  blockedReasons = [],
  primaryLabel,
  onPrimary,
  primaryLoading,
  secondary,
  children,
  activeJobId,
  jobLabel,
  result,
  onRetry,
  onJobDone,
  prevLabel,
  onPrev,
  nextLabel,
  onNext,
}: Props) {
  const blocked = blockedReasons.length > 0;

  return (
    <Box className="ugv-panel" p="lg">
      <Stack gap="md">
        <div>
          <Group gap="sm" mb={4} justify="space-between" wrap="wrap">
            <Group gap="sm">
              {stepN != null ? (
                <Badge variant="filled" color="steel" radius="sm" size="lg">
                  STEP {stepN}
                </Badge>
              ) : null}
              <Text className="ugv-brand" style={{ fontSize: "1.7rem" }}>
                {title}
              </Text>
            </Group>
            <Group gap={6}>
              {onPrev ? (
                <Button variant="subtle" color="steel" size="compact-sm" onClick={onPrev}>
                  ← {prevLabel || "前工程"}
                </Button>
              ) : null}
              {onNext ? (
                <Button variant="light" color="signal" size="compact-sm" onClick={onNext}>
                  {nextLabel || "次工程"} →
                </Button>
              ) : null}
            </Group>
          </Group>
          {description ? (
            <Text size="sm" c="dimmed">
              {description}
            </Text>
          ) : null}
          {toolsNote || relatedHref ? (
            <Text size="sm" c="dimmed" mt={4}>
              {toolsNote}
              {relatedHref ? (
                <>
                  {" "}
                  <Text component="a" href={relatedHref} target="_blank" rel="noreferrer" c="orange.7" span fw={600}>
                    {relatedLabel || "関連ツールを開く"}
                  </Text>
                </>
              ) : null}
            </Text>
          ) : null}
        </div>

        {children}

        <BlockedReason reasons={blockedReasons} />

        <Box className="ugv-action-bar" p="sm">
          <Group gap="sm" justify="space-between" wrap="wrap">
            <Group gap="sm">
              <Button
                color="signal"
                size="md"
                onClick={onPrimary}
                loading={primaryLoading}
                disabled={blocked || primaryLoading}
              >
                {primaryLabel}
              </Button>
              {secondary}
            </Group>
            {blocked ? (
              <Text size="sm" c="orange.8" fw={600}>
                実行ブロック中 · 上の理由を解消してください
              </Text>
            ) : (
              <Text size="sm" c="dimmed">
                入力を確認してから実行
              </Text>
            )}
          </Group>
        </Box>

        <JobProgress
          jobId={activeJobId}
          label={jobLabel || primaryLabel}
          onTerminal={(job) => onJobDone?.(job)}
        />

        <ResultPanel label={jobLabel || primaryLabel} job={result} onRetry={onRetry} />
      </Stack>
    </Box>
  );
}
