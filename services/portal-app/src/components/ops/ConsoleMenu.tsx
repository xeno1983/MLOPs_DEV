import { useState } from "react";
import { ActionIcon, Burger, Menu, Text, Group, Box } from "@mantine/core";
import { IconCheck, IconExternalLink, IconRefresh, IconPalette } from "@tabler/icons-react";
import { usePalette } from "@/theme/PaletteProvider";
import type { PaletteId } from "@/theme/palettes";

type Props = {
  onRefresh?: () => void;
};

export function ConsoleMenu({ onRefresh }: Props) {
  const [opened, setOpened] = useState(false);
  const { paletteId, setPaletteId, palettes } = usePalette();

  return (
    <Menu
      opened={opened}
      onChange={setOpened}
      position="bottom-end"
      width={260}
      shadow="md"
      withinPortal
    >
      <Menu.Target>
        <ActionIcon
          variant="subtle"
          size="lg"
          radius="sm"
          aria-label="メニューを開く"
          aria-expanded={opened}
          styles={{
            root: {
              color: "var(--chrome-fg)",
              border: "1px solid rgba(255,255,255,0.22)",
              background: opened ? "rgba(255,255,255,0.14)" : "rgba(255,255,255,0.08)",
            },
          }}
        >
          <Burger
            opened={opened}
            size="sm"
            color="var(--chrome-fg)"
            aria-hidden
          />
        </ActionIcon>
      </Menu.Target>

      <Menu.Dropdown>
        <Menu.Label>
          <Group gap={6}>
            <IconPalette size={14} />
            色合い
          </Group>
        </Menu.Label>
        {palettes.map((p) => {
          const active = p.id === paletteId;
          return (
            <Menu.Item
              key={p.id}
              leftSection={
                <Box
                  style={{
                    width: 14,
                    height: 14,
                    borderRadius: 3,
                    background: `linear-gradient(135deg, ${p.css["--steel"]}, ${p.css["--signal"]})`,
                    border: "1px solid var(--line)",
                    flexShrink: 0,
                  }}
                />
              }
              rightSection={active ? <IconCheck size={16} color="var(--signal)" /> : null}
              onClick={() => setPaletteId(p.id as PaletteId)}
              bg={active ? "color-mix(in srgb, var(--signal) 10%, transparent)" : undefined}
            >
              <Text size="sm" fw={active ? 700 : 500}>
                {p.label}
              </Text>
              <Text size="xs" c="dimmed">
                {p.blurb}
              </Text>
            </Menu.Item>
          );
        })}

        <Menu.Divider />

        <Menu.Label>画面</Menu.Label>
        <Menu.Item
          leftSection={<IconRefresh size={16} />}
          onClick={() => onRefresh?.()}
        >
          更新
        </Menu.Item>
        <Menu.Item
          component="a"
          href="/legacy.html"
          leftSection={<IconExternalLink size={16} />}
        >
          旧UI（legacy）
        </Menu.Item>
      </Menu.Dropdown>
    </Menu>
  );
}
