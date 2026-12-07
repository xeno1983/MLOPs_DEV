import { Anchor, Badge, Box, Group, Text, Tooltip } from "@mantine/core";
import { HostBadge } from "@/components/ops/HostBadge";
import { OSS_HUB, ossStatusLabel } from "@/api/ossHub";
import type { HostStatus, IntegrationInfo } from "@/api/client";

type Props = {
  host?: HostStatus | null;
  integrations?: Record<string, IntegrationInfo>;
};

export function SystemHealth({ host, integrations }: Props) {
  const core = OSS_HUB.filter((t) => t.core);

  return (
    <Box className="ugv-panel" p="sm">
      <Group justify="space-between" wrap="wrap" gap="sm" align="center">
        <Group gap="sm" wrap="wrap" align="center">
          <Text className="ugv-kicker" style={{ marginRight: 4 }}>
            システム状態
          </Text>
          <HostBadge host={host} />
        </Group>
        <Group gap={6} wrap="wrap">
          {core.map((t) => {
            const st = ossStatusLabel(integrations?.[t.key]);
            const color = st.color === "teal" ? "teal" : st.color === "yellow" ? "orange" : "red";
            const badge = (
              <Badge
                size="md"
                variant="outline"
                color={color}
                leftSection={
                  <span
                    style={{
                      width: 7,
                      height: 7,
                      borderRadius: 2,
                      background: "currentColor",
                      display: "inline-block",
                    }}
                  />
                }
                styles={{ root: { borderRadius: 4, background: "var(--panel)" } }}
              >
                {t.name}
                <Text span size="xs" c="dimmed" ml={6}>
                  {st.label}
                </Text>
              </Badge>
            );
            if (!t.ui) {
              return (
                <Tooltip key={t.key} label={`${t.blurb} · ${t.url}`}>
                  <span>{badge}</span>
                </Tooltip>
              );
            }
            return (
              <Tooltip key={t.key} label={`${t.blurb} · ${t.role}`}>
                <Anchor href={t.url} target="_blank" rel="noreferrer" underline="never">
                  {badge}
                </Anchor>
              </Tooltip>
            );
          })}
        </Group>
      </Group>
    </Box>
  );
}
