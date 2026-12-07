import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Box,
  Button,
  Group,
  Select,
  SimpleGrid,
  Stack,
  Text,
  Textarea,
  TextInput,
} from "@mantine/core";
import { IconAlertTriangle, IconFlag, IconPlus } from "@tabler/icons-react";
import {
  catalogApi,
  type DeployedModel,
  type IssueRow,
  type IssuesResponse,
} from "@/api/client";
import { EmptyState } from "@/components/ops/EmptyState";
import { IconWell } from "@/components/ops/IconWell";

const CAT_JA: Record<string, string> = {
  false_positive: "誤検出",
  false_negative: "見逃し",
  drift: "ドリフト",
  latency: "遅延",
  safety: "安全",
  packaging: "梱包",
  sync: "同期",
  other: "その他",
};

const ST_JA: Record<string, string> = {
  open: "未着手",
  in_progress: "対応中",
  resolved: "解決",
  wont_fix: "対応しない",
  duplicate: "重複",
};

const SEV_JA: Record<string, string> = {
  low: "低",
  medium: "中",
  high: "高",
  critical: "重大",
};

type FilterKey = "active" | "all" | "open" | "in_progress" | "resolved";

function when(ts?: string | null): string {
  if (!ts) return "";
  try {
    return new Date(ts).toLocaleString("ja-JP");
  } catch {
    return String(ts);
  }
}

export function IssuesPage() {
  const [data, setData] = useState<IssuesResponse | null>(null);
  const [models, setModels] = useState<DeployedModel[]>([]);
  const [filter, setFilter] = useState<FilterKey>("active");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [detail, setDetail] = useState<IssueRow | null>(null);
  const [note, setNote] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const [modelId, setModelId] = useState<string | null>(null);
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [severity, setSeverity] = useState("medium");
  const [category, setCategory] = useState("other");
  const [vehicleId, setVehicleId] = useState("");
  const [assignee, setAssignee] = useState("");

  const load = useCallback(async () => {
    const [iss, deployed] = await Promise.all([catalogApi.issues(), catalogApi.deployedModels()]);
    setData(iss);
    setModels(deployed || []);
  }, []);

  useEffect(() => {
    void load().catch((err: unknown) => {
      setError(err instanceof Error ? err.message : "課題の読み込みに失敗");
    });
  }, [load]);

  useEffect(() => {
    if (!modelId && models[0]?.model_id) setModelId(models[0].model_id);
  }, [models, modelId]);

  useEffect(() => {
    if (!selectedId) {
      setDetail(null);
      return;
    }
    let cancelled = false;
    void catalogApi
      .issue(selectedId)
      .then((row) => {
        if (!cancelled) setDetail(row);
      })
      .catch((err: unknown) => {
        if (!cancelled) setError(err instanceof Error ? err.message : "課題詳細の取得に失敗");
      });
    return () => {
      cancelled = true;
    };
  }, [selectedId]);

  const rows = useMemo(() => {
    const list = data?.issues || [];
    return list.filter((i) => {
      if (filter === "active") return i.status === "open" || i.status === "in_progress";
      if (filter === "all") return true;
      return i.status === filter;
    });
  }, [data, filter]);

  const counts = data?.counts || {};
  const active = (counts.open || 0) + (counts.in_progress || 0);

  const patch = async (body: Record<string, unknown>) => {
    if (!detail) return;
    setBusy(true);
    setError("");
    try {
      const updated = await catalogApi.patchIssue(detail.issue_id, body);
      setDetail(updated);
      setSelectedId(updated.issue_id);
      setNote("");
      await load();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "課題の更新に失敗");
    } finally {
      setBusy(false);
    }
  };

  const create = async () => {
    if (!modelId || !title.trim()) {
      setError("モデルとタイトルは必須です");
      return;
    }
    setBusy(true);
    setError("");
    try {
      const created = await catalogApi.createIssue({
        model_id: modelId,
        title: title.trim(),
        description,
        severity,
        category,
        vehicle_id: vehicleId.trim() || null,
        assignee: assignee.trim() || null,
      });
      setTitle("");
      setDescription("");
      setFilter("active");
      setSelectedId(created.issue_id);
      setDetail(created);
      await load();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "起票に失敗");
    } finally {
      setBusy(false);
    }
  };

  const modelOptions = models.map((m) => ({
    value: m.model_id,
    label: `${m.name || m.model_id} · ${m.status || "?"} · open ${m.open_issues || 0}`,
  }));

  const filters: Array<{ id: FilterKey; label: string }> = [
    { id: "active", label: "未解決" },
    { id: "all", label: "すべて" },
    { id: "open", label: "未着手" },
    { id: "in_progress", label: "対応中" },
    { id: "resolved", label: "解決" },
  ];

  return (
    <Stack gap="md" className="ugv-rise">
      <Group gap="sm" align="flex-start" wrap="nowrap">
        <IconWell tone={active > 0 ? "bad" : "ok"} size="lg">
          {active > 0 ? <IconAlertTriangle size={20} stroke={1.7} /> : <IconFlag size={20} stroke={1.7} />}
        </IconWell>
        <Box>
          <Text className="ugv-kicker" mb={4}>
            課題
          </Text>
          <Text className="ugv-brand" style={{ fontSize: "1.8rem" }}>
            モデル課題
          </Text>
          <Text size="sm" c="dimmed" mt={4}>
            未解決 {active}（未着手 {counts.open || 0} / 対応中 {counts.in_progress || 0}）　解決{" "}
            {counts.resolved || 0}　全 {counts.total || 0}
          </Text>
        </Box>
      </Group>

      {error ? (
        <Text size="sm" c="red">
          {error}
        </Text>
      ) : null}

      <SimpleGrid cols={{ base: 1, md: 2 }} spacing="md">
        <Box className="ugv-panel" p="md">
          <Text fw={600} mb="sm">
            新規課題（デプロイ済みモデル）
          </Text>
          <Stack gap="sm">
            <Select
              label="モデル"
              data={modelOptions}
              value={modelId}
              onChange={setModelId}
              searchable
              nothingFoundMessage="デプロイ済みモデルがありません"
            />
            <TextInput
              label="タイトル"
              value={title}
              onChange={(e) => setTitle(e.currentTarget.value)}
              placeholder="例: 夜間の歩行者見逃し"
              maxLength={200}
            />
            <Group grow>
              <Select
                label="重要度"
                data={[
                  { value: "low", label: "低" },
                  { value: "medium", label: "中" },
                  { value: "high", label: "高" },
                  { value: "critical", label: "重大" },
                ]}
                value={severity}
                onChange={(v) => v && setSeverity(v)}
              />
              <Select
                label="種別"
                data={Object.entries(CAT_JA).map(([value, label]) => ({ value, label }))}
                value={category}
                onChange={(v) => v && setCategory(v)}
              />
            </Group>
            <Group grow>
              <TextInput
                label="車両 ID"
                value={vehicleId}
                onChange={(e) => setVehicleId(e.currentTarget.value)}
                placeholder="UGV-01"
              />
              <TextInput
                label="担当"
                value={assignee}
                onChange={(e) => setAssignee(e.currentTarget.value)}
                placeholder="任意"
              />
            </Group>
            <Textarea
              label="内容"
              value={description}
              onChange={(e) => setDescription(e.currentTarget.value)}
              placeholder="再現条件、期待動作、関連サンプル ID など"
              minRows={3}
            />
            <Button leftSection={<IconPlus size={16} />} onClick={() => void create()} loading={busy}>
              課題を起票
            </Button>
          </Stack>
        </Box>

        <Box className="ugv-panel" p="md">
          <Text fw={600} mb="sm">
            一覧
          </Text>
          <Group gap={6} mb="sm">
            {filters.map((f) => (
              <Button
                key={f.id}
                size="compact-sm"
                variant={filter === f.id ? "filled" : "default"}
                onClick={() => setFilter(f.id)}
              >
                {f.label}
              </Button>
            ))}
          </Group>
          <Stack gap={6} className="ugv-issue-list">
            {rows.length ? (
              rows.map((i) => (
                <button
                  key={i.issue_id}
                  type="button"
                  className={`ugv-issue-item${selectedId === i.issue_id ? " is-on" : ""}`}
                  onClick={() => setSelectedId(i.issue_id)}
                >
                  <span className="ugv-issue-title">{i.title}</span>
                  <span className="ugv-issue-meta">
                    <span className={`ugv-sev ugv-sev-${i.severity}`}>{SEV_JA[i.severity] || i.severity}</span>
                    {" · "}
                    {ST_JA[i.status] || i.status}
                    {" · "}
                    {CAT_JA[i.category] || i.category}
                    {" · "}
                    {i.model_name || i.model_id}
                  </span>
                </button>
              ))
            ) : (
              <EmptyState
                art="clear"
                compact
                title="該当する課題はありません"
                body="デプロイ済みモデルを選んで起票できます。フィルタを切り替えると履歴も確認できます。"
              />
            )}
          </Stack>
        </Box>
      </SimpleGrid>

      <Box className="ugv-panel" p="md">
        <Text fw={600} mb="sm">
          詳細と解決まで
        </Text>
        {!detail ? (
          <EmptyState
            art="clear"
            compact
            title="課題を選んでください"
            body="左の一覧から課題を選ぶと、状態遷移とタイムラインが出ます。"
          />
        ) : (
          <Stack gap="sm">
            <div>
              <Text fw={700}>{detail.title}</Text>
              <Text size="sm" c="dimmed">
                {detail.issue_id} · モデル {detail.model_id} {detail.model_name || ""} /{" "}
                {detail.model_status || ""}
                {detail.package_id ? ` · パッケージ ${detail.package_id}` : ""}
                {detail.vehicle_id ? ` · 車両 ${detail.vehicle_id}` : ""}
              </Text>
            </div>
            <Text size="sm">{detail.description || "（説明なし）"}</Text>
            <Text size="sm">
              重要度{" "}
              <span className={`ugv-sev ugv-sev-${detail.severity}`}>
                {SEV_JA[detail.severity] || detail.severity}
              </span>
              {"　"}種別 {CAT_JA[detail.category] || detail.category}
              {"　"}状態 {ST_JA[detail.status] || detail.status}
              {detail.assignee ? `　担当 ${detail.assignee}` : ""}
            </Text>
            {detail.resolution ? <Text size="sm">解決内容: {detail.resolution}</Text> : null}
            <Textarea
              label="コメント / 解決内容"
              value={note}
              onChange={(e) => setNote(e.currentTarget.value)}
              placeholder="対応内容や解決メモ"
              minRows={2}
            />
            <Group gap="xs">
              {detail.status === "open" ? (
                <Button
                  size="sm"
                  loading={busy}
                  onClick={() => void patch({ status: "in_progress", note: note || "着手" })}
                >
                  着手する
                </Button>
              ) : null}
              {detail.status === "open" || detail.status === "in_progress" ? (
                <>
                  <Button
                    size="sm"
                    loading={busy}
                    onClick={() => {
                      if (!note && !detail.resolution) {
                        setError("解決にするにはコメント欄に解決内容を書いてください。");
                        return;
                      }
                      void patch({ status: "resolved", resolution: note, note });
                    }}
                  >
                    解決にする
                  </Button>
                  <Button
                    size="sm"
                    variant="default"
                    loading={busy}
                    onClick={() => void patch({ status: "wont_fix", note: note || "対応しない" })}
                  >
                    対応しない
                  </Button>
                </>
              ) : null}
              {detail.status === "resolved" ||
              detail.status === "wont_fix" ||
              detail.status === "duplicate" ? (
                <Button
                  size="sm"
                  variant="default"
                  loading={busy}
                  onClick={() => void patch({ status: "open", note: note || "再オープン" })}
                >
                  再オープン
                </Button>
              ) : null}
              <Button
                size="sm"
                variant="default"
                loading={busy}
                disabled={!note.trim()}
                onClick={() => void patch({ note })}
              >
                コメントを残す
              </Button>
            </Group>
            <div>
              <Text size="sm" fw={600} mb={6}>
                タイムライン
              </Text>
              <ul className="ugv-timeline">
                {(detail.events || []).length ? (
                  (detail.events || []).map((e, idx) => (
                    <li key={e.event_id || idx}>
                      <strong>{ST_JA[e.to_status || ""] || e.action}</strong> {when(e.ts)} · {e.actor || ""}
                      {e.from_status && e.to_status && e.from_status !== e.to_status
                        ? ` · ${e.from_status} → ${e.to_status}`
                        : ""}
                      {e.note ? <div>{e.note}</div> : null}
                    </li>
                  ))
                ) : (
                  <li>まだイベントはありません</li>
                )}
              </ul>
            </div>
          </Stack>
        )}
      </Box>
    </Stack>
  );
}
