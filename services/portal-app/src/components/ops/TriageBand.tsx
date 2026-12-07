import { Badge, Box, Button, Group, Stack, Text } from "@mantine/core";
import {
  IconAlertTriangle,
  IconArrowRight,
  IconCircleCheck,
  IconPlayerPlay,
} from "@tabler/icons-react";
import { EmptyState } from "@/components/ops/EmptyState";
import { IconWell } from "@/components/ops/IconWell";

export type TriageItem = {
  tone: "bad" | "warn";
  title: string;
  body: string;
  go?: string;
};

type Props = {
  nextTitle?: string;
  nextBody: string;
  nextMeta?: string;
  actionLabel: string;
  onAction: () => void;
  secondaryLabel?: string;
  onSecondary?: () => void;
  items: TriageItem[];
  onOpenItem?: (go: string) => void;
};

export function TriageBand({
  nextTitle = "いまやること",
  nextBody,
  nextMeta,
  actionLabel,
  onAction,
  secondaryLabel,
  onSecondary,
  items,
  onOpenItem,
}: Props) {
  return (
    <Box className="ugv-next-band" p="md">
      <Group
        align="stretch"
        wrap="wrap"
        gap="md"
        style={{ position: "relative", zIndex: 1 }}
      >
        <Stack gap={8} style={{ flex: 1.4, minWidth: 260 }}>
          <Group gap="sm" wrap="nowrap" align="flex-start">
            <IconWell tone="signal" size="lg">
              <IconPlayerPlay size={20} stroke={1.8} />
            </IconWell>
            <div style={{ minWidth: 0 }}>
              <Text className="ugv-kicker">{nextTitle}</Text>
              <Text fw={700} style={{ fontSize: "1.2rem", lineHeight: 1.35 }} mt={4}>
                {nextBody}
              </Text>
            </div>
          </Group>
          {nextMeta ? (
            <Text size="sm" c="dimmed" fw={500}>
              {nextMeta}
            </Text>
          ) : null}
          <Group gap="sm" mt={4}>
            <Button
              color="signal"
              size="md"
              rightSection={<IconArrowRight size={16} />}
              onClick={onAction}
            >
              {actionLabel}
            </Button>
            {secondaryLabel && onSecondary ? (
              <Button variant="default" color="steel" size="sm" onClick={onSecondary}>
                {secondaryLabel}
              </Button>
            ) : null}
          </Group>
        </Stack>

        <Box
          style={{
            flex: 1,
            minWidth: 240,
            borderLeft: "1px dashed var(--line)",
            paddingLeft: 16,
          }}
        >
          <Group justify="space-between" mb={8}>
            <Text className="ugv-kicker">要対応</Text>
            <Badge
              size="sm"
              color={items.length ? "red" : "teal"}
              variant={items.length ? "filled" : "light"}
              leftSection={
                items.length ? <IconAlertTriangle size={12} /> : <IconCircleCheck size={12} />
              }
            >
              {items.length ? `${items.length} 件` : "なし"}
            </Badge>
          </Group>
          {items.length ? (
            <Stack gap={8}>
              {items.map((a) => (
                <Box
                  key={a.title}
                  className={`ugv-alert is-${a.tone}`}
                  p="sm"
                  role={a.go ? "button" : undefined}
                  tabIndex={a.go ? 0 : undefined}
                  style={{ cursor: a.go ? "pointer" : "default" }}
                  onClick={() => a.go && onOpenItem?.(a.go)}
                  onKeyDown={(e) => {
                    if (a.go && (e.key === "Enter" || e.key === " ")) {
                      e.preventDefault();
                      onOpenItem?.(a.go);
                    }
                  }}
                >
                  <Group justify="space-between" gap="xs" wrap="nowrap" align="flex-start">
                    <Group gap="sm" wrap="nowrap" align="flex-start" style={{ flex: 1, minWidth: 0 }}>
                      <IconWell tone={a.tone === "bad" ? "bad" : "wait"} size="sm">
                        <IconAlertTriangle size={14} stroke={1.8} />
                      </IconWell>
                      <div style={{ minWidth: 0 }}>
                        <Text size="sm" fw={700}>
                          {a.title}
                        </Text>
                        <Text size="xs" c="dimmed">
                          {a.body}
                        </Text>
                      </div>
                    </Group>
                    {a.go ? (
                      <Badge size="sm" variant="outline" color="steel">
                        開く
                      </Badge>
                    ) : null}
                  </Group>
                </Box>
              ))}
            </Stack>
          ) : (
            <EmptyState
              art="clear"
              compact
              title="緊急対応はなし"
              body="いま緊急で対応する項目はありません。推奨工程から進められます。"
            />
          )}
        </Box>
      </Group>
    </Box>
  );
}
