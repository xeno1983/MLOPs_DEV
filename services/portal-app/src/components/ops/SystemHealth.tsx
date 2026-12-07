import { Anchor, Badge, Box, Group, Text, Tooltip } from "@mantine/core";
import { IconActivityHeartbeat, IconCircleFilled } from "@tabler/icons-react";
import { HostBadge } from "@/components/ops/HostBadge";
import { IconWell } from "@/components/ops/IconWell";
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
          <IconWell tone="steel" size="sm">
            <IconActivityHeartbeat size={14} stroke={1.8} />
          </IconWell>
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
                leftSection={<IconCircleFilled size={8} />}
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
