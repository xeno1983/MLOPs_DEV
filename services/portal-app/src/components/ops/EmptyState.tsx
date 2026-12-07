import { Box, Button, Stack, Text } from "@mantine/core";
import type { ReactNode } from "react";
import emptyMissions from "@/assets/empty-missions.jpg";
import emptyClear from "@/assets/empty-clear.jpg";

export type EmptyArt = "missions" | "clear";

const ART: Record<EmptyArt, string> = {
  missions: emptyMissions,
  clear: emptyClear,
};

type Props = {
  art?: EmptyArt;
  title: string;
  body: string;
  actionLabel?: string;
  onAction?: () => void;
  children?: ReactNode;
  compact?: boolean;
};

export function EmptyState({
  art = "missions",
  title,
  body,
  actionLabel,
  onAction,
  children,
  compact,
}: Props) {
  return (
    <Box className={`ugv-empty${compact ? " is-compact" : ""}`} role="status">
      <img className="ugv-empty-art" src={ART[art]} alt="" aria-hidden />
      <Stack gap={6} style={{ flex: 1, minWidth: 0 }}>
        <Text fw={700} style={{ fontSize: compact ? "0.95rem" : "1.05rem" }}>
          {title}
        </Text>
        <Text size="sm" c="dimmed" maw={420}>
          {body}
        </Text>
        {actionLabel && onAction ? (
          <Button color="signal" size="sm" mt={4} w="fit-content" onClick={onAction}>
            {actionLabel}
          </Button>
        ) : null}
        {children}
      </Stack>
    </Box>
  );
}
