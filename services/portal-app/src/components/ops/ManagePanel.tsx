import { useCallback, useEffect, useState } from "react";
import {
  Button,
  Checkbox,
  Group,
  Modal,
  ScrollArea,
  Stack,
  Tabs,
  Text,
  Alert,
} from "@mantine/core";
import { notifications } from "@mantine/notifications";
import {
  IconAlertTriangle,
  IconDatabase,
  IconPackage,
  IconRoute,
  IconCamera,
  IconBox,
  IconBriefcase,
  IconTrash,
} from "@tabler/icons-react";
import { catalogApi } from "@/api/client";

type TabId = "missions" | "samples" | "datasets" | "models" | "jobs" | "deliveries";

type Row = { id: string; label: string; meta?: string; locked?: boolean };

type Props = {
  opened: boolean;
  onClose: () => void;
  onChanged?: () => void;
};

export function ManagePanel({ opened, onClose, onChanged }: Props) {
  const [tab, setTab] = useState<TabId>("missions");
  const [rows, setRows] = useState<Row[]>([]);
  const [selected, setSelected] = useState<string[]>([]);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [confirmOpen, setConfirmOpen] = useState(false);

  const load = useCallback(async (which: TabId) => {
    setLoading(true);
    setError("");
    setSelected([]);
    try {
      if (which === "missions") {
        const res = await catalogApi.dataMissions();
        setRows(
          (res.missions || []).map((m) => ({
            id: m.mission_id,
            label: m.mission_id,
            meta: [
              m.samples != null ? `サンプル ${m.samples}` : null,
              m.ingested ? "取込済" : m.inbox ? "inbox" : null,
            ]
              .filter(Boolean)
              .join(" · "),
          })),
        );
      } else if (which === "samples") {
        const list = await catalogApi.samples(120);
        setRows(
          (list || []).map((s) => ({
            id: s.sample_id,
            label: s.sample_id,
            meta: [s.mission_id, s.modality].filter(Boolean).join(" · "),
          })),
        );
      } else if (which === "datasets") {
        const list = await catalogApi.datasets();
        const byDs = new Map<string, { name?: string; versions: number }>();
        for (const d of list || []) {
          const cur = byDs.get(d.dataset_id) || { name: d.name, versions: 0 };
          if (d.dataset_version_id) cur.versions += 1;
          cur.name = d.name || cur.name;
          byDs.set(d.dataset_id, cur);
        }
        setRows(
          [...byDs.entries()].map(([id, v]) => ({
            id,
            label: v.name || id,
            meta: `版 ${v.versions} · ${id}`,
          })),
        );
      } else if (which === "models") {
        const list = await catalogApi.models();
        setRows(
          (list || []).map((m) => ({
            id: m.model_id,
            label: m.name || m.model_id,
            meta: [m.status, m.stage, m.model_id].filter(Boolean).join(" · "),
          })),
        );
      } else if (which === "jobs") {
        const list = await catalogApi.jobs(50);
        setRows(
          (list || []).map((j) => ({
            id: j.job_id,
            label: `${j.kind} · ${j.status}`,
            meta: j.job_id.slice(0, 8),
            locked: j.status === "queued" || j.status === "running",
          })),
        );
      } else {
        const res = await catalogApi.syncList();
        setRows(
          (res.items || []).map((t) => ({
            id: t.tx_id,
            label: `${t.vehicle_id || "—"} · ${t.status || "?"}`,
            meta: t.model_name || t.package_id || t.tx_id.slice(0, 8),
            locked: ["pending", "sending", "partial"].includes(String(t.status || "")),
          })),
        );
      }
    } catch (err: unknown) {
      setRows([]);
      setError(err instanceof Error ? err.message : "一覧の取得に失敗");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (opened) void load(tab);
  }, [opened, tab, load]);

  const toggle = (id: string, locked?: boolean) => {
    if (locked) return;
    setSelected((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const selectable = rows.filter((r) => !r.locked);
  const allSelected = selectable.length > 0 && selectable.every((r) => selected.includes(r.id));

  const runDelete = async () => {
    if (!selected.length) return;
    setBusy(true);
    setError("");
    let ok = 0;
    const errors: string[] = [];
    for (const id of selected) {
      try {
        if (tab === "missions") await catalogApi.deleteMission(id);
        else if (tab === "samples") await catalogApi.deleteSample(id);
        else if (tab === "datasets") await catalogApi.deleteDataset(id);
        else if (tab === "models") await catalogApi.deleteModel(id);
        else if (tab === "jobs") await catalogApi.deleteJob(id);
        else await catalogApi.deleteSync(id);
        ok += 1;
      } catch (err: unknown) {
        errors.push(err instanceof Error ? err.message : String(err));
      }
    }
    setBusy(false);
    setConfirmOpen(false);
    if (ok) {
      notifications.show({
        color: "teal",
        title: "削除しました",
        message: `${ok} 件をカタログから削除しました。`,
      });
      onChanged?.();
      await load(tab);
    }
    if (errors.length) {
      setError(errors.slice(0, 3).join("\n"));
      notifications.show({
        color: "red",
        title: "一部失敗",
        message: errors[0],
      });
    }
  };

  const tabLabel: Record<TabId, string> = {
    missions: "走行データ",
    samples: "サンプル",
    datasets: "データセット",
    models: "モデル",
    jobs: "ジョブ",
    deliveries: "配送",
  };

  return (
    <>
      <Modal
        opened={opened}
        onClose={onClose}
        title="データ管理"
        size="lg"
        centered
        styles={{ title: { fontFamily: '"Barlow Condensed", sans-serif', fontWeight: 700, letterSpacing: "0.04em" } }}
      >
        <Stack gap="sm">
          <Text size="sm" c="dimmed">
            カタログ上の登録を削除します。オブジェクト保管のファイルは可能な範囲で一緒に消します。実行中のジョブ・配送は選べません。
          </Text>

          <Tabs value={tab} onChange={(v) => v && setTab(v as TabId)}>
            <Tabs.List>
              <Tabs.Tab value="missions" leftSection={<IconRoute size={14} />}>
                走行
              </Tabs.Tab>
              <Tabs.Tab value="samples" leftSection={<IconCamera size={14} />}>
                サンプル
              </Tabs.Tab>
              <Tabs.Tab value="datasets" leftSection={<IconDatabase size={14} />}>
                DS
              </Tabs.Tab>
              <Tabs.Tab value="models" leftSection={<IconBox size={14} />}>
                モデル
              </Tabs.Tab>
              <Tabs.Tab value="jobs" leftSection={<IconBriefcase size={14} />}>
                ジョブ
              </Tabs.Tab>
              <Tabs.Tab value="deliveries" leftSection={<IconPackage size={14} />}>
                配送
              </Tabs.Tab>
            </Tabs.List>
          </Tabs>

          {error ? (
            <Alert color="red" icon={<IconAlertTriangle size={16} />} title="エラー">
              {error}
            </Alert>
          ) : null}

          <Group justify="space-between">
            <Checkbox
              label={`すべて選択（${selectable.length}）`}
              checked={allSelected}
              indeterminate={selected.length > 0 && !allSelected}
              disabled={!selectable.length || loading}
              onChange={() =>
                setSelected(allSelected ? [] : selectable.map((r) => r.id))
              }
            />
            <Button
              color="red"
              variant="filled"
              leftSection={<IconTrash size={16} />}
              disabled={!selected.length || busy}
              onClick={() => setConfirmOpen(true)}
            >
              選択を削除（{selected.length}）
            </Button>
          </Group>

          <ScrollArea h={320} offsetScrollbars>
            <Stack gap={6}>
              {loading ? (
                <Text size="sm" c="dimmed">
                  読み込み中…
                </Text>
              ) : rows.length ? (
                rows.map((r) => (
                  <Checkbox
                    key={r.id}
                    checked={selected.includes(r.id)}
                    disabled={r.locked || busy}
                    onChange={() => toggle(r.id, r.locked)}
                    label={
                      <div>
                        <Text size="sm" fw={600}>
                          {r.label}
                          {r.locked ? "（削除不可）" : ""}
                        </Text>
                        {r.meta ? (
                          <Text size="xs" c="dimmed">
                            {r.meta}
                          </Text>
                        ) : null}
                      </div>
                    }
                  />
                ))
              ) : (
                <Text size="sm" c="dimmed">
                  {tabLabel[tab]}はありません。
                </Text>
              )}
            </Stack>
          </ScrollArea>
        </Stack>
      </Modal>

      <Modal
        opened={confirmOpen}
        onClose={() => !busy && setConfirmOpen(false)}
        title="削除の確認"
        centered
        size="sm"
      >
        <Stack gap="md">
          <Text size="sm">
            {tabLabel[tab]}を <strong>{selected.length}</strong> 件削除します。元に戻せません。
          </Text>
          <Group justify="flex-end">
            <Button variant="default" disabled={busy} onClick={() => setConfirmOpen(false)}>
              キャンセル
            </Button>
            <Button color="red" loading={busy} leftSection={<IconTrash size={16} />} onClick={() => void runDelete()}>
              削除する
            </Button>
          </Group>
        </Stack>
      </Modal>
    </>
  );
}
