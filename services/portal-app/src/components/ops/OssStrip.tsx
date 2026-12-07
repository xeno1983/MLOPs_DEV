import { Badge, Group, Text, Anchor, Tooltip } from "@mantine/core";
import { OSS_HUB, ossStatusLabel } from "@/api/ossHub";
import type { IntegrationInfo } from "@/api/client";

type Props = {
  integrations?: Record<string, IntegrationInfo>;
};

export function OssStrip({ integrations }: Props) {
  return (
    <Group gap="xs" wrap="wrap" align="center">
      <Text className="ugv-kicker" style={{ marginRight: 4 }}>
        OSS
      </Text>
      {OSS_HUB.filter((t) => t.ui || t.key === "seaweed").map((t) => {
        const st = ossStatusLabel(integrations?.[t.key]);
        const color = st.color === "teal" ? "teal" : st.color === "yellow" ? "yellow" : "red";
        const body = (
          <Badge
            key={t.key}
            variant="outline"
            color={color === "teal" ? "teal" : color === "yellow" ? "orange" : "red"}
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
            styles={{ root: { borderRadius: 4, background: "#fff" } }}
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
              <span>{body}</span>
            </Tooltip>
          );
        }
        return (
          <Tooltip key={t.key} label={`${t.blurb} · ${t.role}`}>
            <Anchor href={t.url} target="_blank" rel="noreferrer" underline="never">
              {body}
            </Anchor>
          </Tooltip>
        );
      })}
    </Group>
  );
}
