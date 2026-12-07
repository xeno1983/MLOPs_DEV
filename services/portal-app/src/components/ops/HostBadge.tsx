import { Badge, Tooltip } from "@mantine/core";
import { IconServer, IconServerOff } from "@tabler/icons-react";
import type { HostStatus } from "@/api/client";

type Props = {
  host?: HostStatus | null;
};

export function HostBadge({ host }: Props) {
  const alive = Boolean(host?.alive);
  const queued = Number(host?.queued_host_jobs || 0);
  const label = alive
    ? `GPU HOST 稼働${queued ? ` · 待ち ${queued}` : ""}`
    : `GPU HOST 停止${queued ? ` · 待ち ${queued}` : ""}`;
  const tip =
    host?.detail ||
    host?.fix ||
    "launcher\\MLOPS_gpu_worker.bat を起動（AutoE2E / CARLA host ジョブ用）";

  return (
    <Tooltip label={tip} multiline maw={320}>
      <Badge
        size="xl"
        variant="filled"
        color={alive ? (queued ? "yellow" : "teal") : "red"}
        className={!alive ? "ugv-host-pulse" : undefined}
        leftSection={alive ? <IconServer size={16} /> : <IconServerOff size={16} />}
        styles={{
          root: {
            textTransform: "uppercase",
            letterSpacing: "0.06em",
            fontFamily: '"Barlow Condensed", sans-serif',
            fontWeight: 700,
            cursor: "help",
            borderRadius: 4,
            fontSize: "0.95rem",
            paddingInline: 14,
            height: 36,
          },
        }}
      >
        {label}
      </Badge>
    </Tooltip>
  );
}
