import { AppShell as MantineAppShell, Group, Text, Tabs, Stack, Box, Button } from "@mantine/core";
import { Outlet, useLocation, useNavigate } from "react-router-dom";
import { IconRefresh } from "@tabler/icons-react";
import { HostBadge } from "@/components/ops/HostBadge";
import { OssStrip } from "@/components/ops/OssStrip";
import { ConsoleMenu } from "@/components/ops/ConsoleMenu";
import { NAV_GLYPHS } from "@/visual/glyphs";
import brandMark from "@/assets/brand-ugv.jpg";
import type { HostStatus, IntegrationInfo } from "@/api/client";

type Props = {
  host?: HostStatus | null;
  integrations?: Record<string, IntegrationInfo>;
  hint?: string;
  hintTone?: "next" | "error" | "ok";
  onRefresh?: () => void;
};

const TABS = [
  { path: "/", label: "ダッシュボード" },
  { path: "/data", label: "一覧" },
  { path: "/flow", label: "11工程フロー" },
  { path: "/issues", label: "課題" },
] as const;

export function AppShell({ host, integrations, hint, hintTone = "next", onRefresh }: Props) {
  const nav = useNavigate();
  const loc = useLocation();
  const active =
    TABS.find((t) => (t.path === "/" ? loc.pathname === "/" : loc.pathname.startsWith(t.path)))?.path ||
    "/";
  const onDashboard = loc.pathname === "/" || loc.pathname === "";
  const showStatusBar = !onDashboard || hintTone === "error";
  const showOssStrip = !onDashboard;

  const statusClass =
    hintTone === "error" ? "is-error" : hintTone === "ok" ? "is-ok" : "";

  return (
    <MantineAppShell padding="md" header={{ height: 84 }}>
      <MantineAppShell.Header className="ugv-panel-steel ugv-sticky-header" px="lg" py="sm" style={{ border: 0 }}>
        <Group justify="space-between" align="center" wrap="nowrap" gap="md">
          <Group className="ugv-rise" gap="sm" wrap="nowrap" style={{ minWidth: 0 }}>
            <img className="ugv-brand-mark" src={brandMark} alt="" aria-hidden />
            <Box style={{ minWidth: 0 }}>
              <div className="ugv-kicker">On-prem field console</div>
              <Text className="ugv-brand" style={{ fontSize: "clamp(1.8rem, 3.5vw, 2.4rem)", color: "var(--chrome-fg)" }}>
                UGV MLOps
              </Text>
            </Box>
          </Group>
          <Group className="ugv-rise ugv-rise-delay-1" gap="sm" wrap="nowrap" align="center">
            {!onDashboard ? <HostBadge host={host} /> : null}
            <ConsoleMenu onRefresh={onRefresh} integrations={integrations} />
          </Group>
        </Group>
      </MantineAppShell.Header>

      <MantineAppShell.Main maw={1280} mx="auto">
        <Stack gap="md" className="ugv-rise ugv-rise-delay-2">
          <Tabs value={active} onChange={(v) => v && nav(v)} color="signal">
            <Tabs.List style={{ borderColor: "var(--line)", gap: 4 }}>
              {TABS.map((t) => {
                const Glyph = NAV_GLYPHS[t.path];
                return (
                  <Tabs.Tab
                    key={t.path}
                    value={t.path}
                    px="md"
                    py="sm"
                    leftSection={Glyph ? <Glyph size={16} stroke={1.75} /> : undefined}
                  >
                    {t.label}
                  </Tabs.Tab>
                );
              })}
            </Tabs.List>
          </Tabs>

          {showStatusBar ? (
            <Box className={`ugv-panel ugv-status-bar ${statusClass}`} p="sm">
              <Group justify="space-between" wrap="wrap" gap="sm" align="center">
                <Box style={{ flex: 1, minWidth: 220 }}>
                  <Text className="ugv-kicker" mb={2}>
                    {hintTone === "error" ? "障害" : "次の操作"}
                  </Text>
                  <Text size="sm" fw={600} style={{ lineHeight: 1.4 }}>
                    {hint || "読み込み中…"}
                  </Text>
                </Box>
                <Button
                  variant="filled"
                  color="signal"
                  size="sm"
                  leftSection={<IconRefresh size={16} />}
                  onClick={onRefresh}
                >
                  更新
                </Button>
              </Group>
            </Box>
          ) : null}

          {showOssStrip ? (
            <Box className="ugv-panel" p="sm">
              <OssStrip integrations={integrations} />
            </Box>
          ) : null}

          <Outlet />
        </Stack>
      </MantineAppShell.Main>
    </MantineAppShell>
  );
}
