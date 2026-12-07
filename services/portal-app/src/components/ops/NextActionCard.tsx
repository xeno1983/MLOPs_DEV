import { Button, Group, Stack, Text, Box } from "@mantine/core";

type Props = {
  title?: string;
  body: string;
  meta?: string;
  actionLabel: string;
  onAction: () => void;
  secondaryLabel?: string;
  onSecondary?: () => void;
};

export function NextActionCard({
  title = "いまやること",
  body,
  meta,
  actionLabel,
  onAction,
  secondaryLabel,
  onSecondary,
}: Props) {
  return (
    <Box className="ugv-next-band" p="lg">
      <Group justify="space-between" align="center" wrap="wrap" gap="md" style={{ position: "relative", zIndex: 1 }}>
        <Stack gap={6} style={{ flex: 1, minWidth: 260 }}>
          <Text className="ugv-kicker">{title}</Text>
          <Text fw={700} style={{ fontSize: "1.25rem", lineHeight: 1.35 }}>
            {body}
          </Text>
          {meta ? (
            <Text size="sm" c="dimmed" fw={500}>
              {meta}
            </Text>
          ) : null}
        </Stack>
        <Group gap="sm">
          <Button color="signal" size="lg" onClick={onAction}>
            {actionLabel}
          </Button>
          {secondaryLabel && onSecondary ? (
            <Button variant="default" color="steel" size="md" onClick={onSecondary}>
              {secondaryLabel}
            </Button>
          ) : null}
        </Group>
      </Group>
    </Box>
  );
}
