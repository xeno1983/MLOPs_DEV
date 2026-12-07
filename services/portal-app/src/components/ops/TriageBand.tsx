import { Badge, Box, Button, Group, Stack, Text } from "@mantine/core";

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
          <Text className="ugv-kicker">{nextTitle}</Text>
          <Text fw={700} style={{ fontSize: "1.2rem", lineHeight: 1.35 }}>
            {nextBody}
          </Text>
          {nextMeta ? (
            <Text size="sm" c="dimmed" fw={500}>
              {nextMeta}
            </Text>
          ) : null}
          <Group gap="sm" mt={4}>
            <Button color="signal" size="md" onClick={onAction}>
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
                  <Group justify="space-between" gap="xs" wrap="nowrap">
                    <div>
                      <Text size="sm" fw={700}>
                        {a.title}
                      </Text>
                      <Text size="xs" c="dimmed">
                        {a.body}
                      </Text>
                    </div>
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
            <Text size="sm" c="dimmed" fw={500}>
              いま緊急で対応する項目はありません。
            </Text>
          )}
        </Box>
      </Group>
    </Box>
  );
}
