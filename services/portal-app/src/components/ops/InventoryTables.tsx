import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Box, Button, Group, Stack, Table, Text } from "@mantine/core";
import { catalogApi } from "@/api/client";
import { EmptyState } from "@/components/ops/EmptyState";

function when(ts?: string | null): string {
  if (!ts) return "—";
  try {
    return new Date(ts).toLocaleString("ja-JP");
  } catch {
    return String(ts);
  }
}

function fmtBytes(n?: number | null): string {
  if (n == null || !Number.isFinite(Number(n))) return "—";
  const v = Number(n);
  if (v < 1024) return `${v} B`;
  if (v < 1024 ** 2) return `${(v / 1024).toFixed(1)} KB`;
  if (v < 1024 ** 3) return `${(v / 1024 ** 2).toFixed(1)} MB`;
  return `${(v / 1024 ** 3).toFixed(2)} GB`;
}

const STATUS_JA: Record<string, string> = {
  staging: "試験配備向け",
  canary: "カナリア",
  production: "本番向け",
  rejected: "却下",
  training: "学習中",
  registered: "登録",
  acked: "配送完了",
  pending: "待機",
  sending: "送信中",
  partial: "一部送信",
  failed: "失敗",
};

const PASSED = new Set(["staging", "canary", "production"]);

export function SamplesInventory() {
  const nav = useNavigate();
  const [rows, setRows] = useState<
    Array<{
      sample_id: string;
      mission_id?: string;
      modality?: string;
      classification?: string;
      created_at?: string;
    }>
  >([]);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    void catalogApi
      .samples(120)
      .then((data) => {
        if (!cancelled) setRows(data || []);
      })
      .catch((err: unknown) => {
        if (!cancelled) setError(err instanceof Error ? err.message : "取得に失敗");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const byModality = useMemo(() => {
    const m: Record<string, number> = {};
    for (const r of rows) {
      const key = r.modality || "不明";
      m[key] = (m[key] || 0) + 1;
    }
    return Object.entries(m).sort((a, b) => b[1] - a[1]);
  }, [rows]);

  return (
    <Stack gap="sm">
      <Group justify="space-between" align="flex-end">
        <div>
          <Text fw={600}>サンプル一覧（直近）</Text>
          <Text size="sm" c="dimmed">
            カタログに登録された個別ファイルです。表示は直近 {rows.length} 件。下の走行一覧で中身を確認できます。
          </Text>
        </div>
        <Button size="sm" variant="default" onClick={() => nav("/flow/ingest")}>
          工程3で登録
        </Button>
      </Group>
      {byModality.length ? (
        <Group gap={6}>
          {byModality.slice(0, 8).map(([mod, n]) => (
            <span key={mod} className="ugv-chip">
              {mod} {n}
            </span>
          ))}
        </Group>
      ) : null}
      {error ? (
        <Text size="sm" c="red">
          {error}
        </Text>
      ) : null}
      <Box className="ugv-panel" p="md" style={{ overflowX: "auto" }}>
        {loading ? (
          <Text size="sm" c="dimmed">
            読み込み中…
          </Text>
        ) : rows.length ? (
          <Table striped highlightOnHover withTableBorder>
            <Table.Thead>
              <Table.Tr>
                <Table.Th>サンプル ID</Table.Th>
                <Table.Th>走行</Table.Th>
                <Table.Th>種別</Table.Th>
                <Table.Th>区分</Table.Th>
                <Table.Th>登録</Table.Th>
                <Table.Th />
              </Table.Tr>
            </Table.Thead>
            <Table.Tbody>
              {rows.map((r) => (
                <Table.Tr key={r.sample_id}>
                  <Table.Td>
                    <Text size="sm" ff="monospace">
                      {r.sample_id}
                    </Text>
                  </Table.Td>
                  <Table.Td>{r.mission_id || "—"}</Table.Td>
                  <Table.Td>{r.modality || "—"}</Table.Td>
                  <Table.Td>{r.classification || "—"}</Table.Td>
                  <Table.Td>{when(r.created_at)}</Table.Td>
                  <Table.Td>
                    {r.mission_id ? (
                      <Button
                        size="compact-xs"
                        variant="light"
                        onClick={() =>
                          nav(`/data?tab=missions&mission=${encodeURIComponent(r.mission_id!)}`)
                        }
                      >
                        走行を見る
                      </Button>
                    ) : null}
                  </Table.Td>
                </Table.Tr>
              ))}
            </Table.Tbody>
          </Table>
        ) : (
          <EmptyState
            art="missions"
            compact
            title="サンプルがありません"
            body="工程2〜3でデータを登録すると、ここに直近のファイルが出ます。"
            actionLabel="工程3へ"
            onAction={() => nav("/flow/ingest")}
          />
        )}
      </Box>
    </Stack>
  );
}

export function DatasetsInventory() {
  const nav = useNavigate();
  const [rows, setRows] = useState<
    Array<{
      dataset_id: string;
      name?: string;
      task?: string;
      dataset_version_id?: string | null;
      version?: number | null;
      stats_json?: Record<string, unknown> | null;
      created_at?: string;
    }>
  >([]);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    void catalogApi
      .datasets()
      .then((data) => {
        if (!cancelled) setRows(data || []);
      })
      .catch((err: unknown) => {
        if (!cancelled) setError(err instanceof Error ? err.message : "取得に失敗");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <Stack gap="sm">
      <Group justify="space-between" align="flex-end">
        <div>
          <Text fw={600}>データセット版一覧</Text>
          <Text size="sm" c="dimmed">
            工程7で作った学習用データの版です。件数は版の数です。
          </Text>
        </div>
        <Button size="sm" variant="default" onClick={() => nav("/flow/dataset")}>
          工程7で新規作成
        </Button>
      </Group>
      {error ? (
        <Text size="sm" c="red">
          {error}
        </Text>
      ) : null}
      <Box className="ugv-panel" p="md" style={{ overflowX: "auto" }}>
        {loading ? (
          <Text size="sm" c="dimmed">
            読み込み中…
          </Text>
        ) : rows.length ? (
          <Table striped highlightOnHover withTableBorder>
            <Table.Thead>
              <Table.Tr>
                <Table.Th>版 ID</Table.Th>
                <Table.Th>名前</Table.Th>
                <Table.Th>タスク</Table.Th>
                <Table.Th>件数など</Table.Th>
                <Table.Th>作成</Table.Th>
                <Table.Th />
              </Table.Tr>
            </Table.Thead>
            <Table.Tbody>
              {rows.map((r) => {
                const stats = r.stats_json || {};
                const n = stats.n != null ? `n=${stats.n}` : "";
                return (
                  <Table.Tr key={`${r.dataset_id}-${r.dataset_version_id || r.version}`}>
                    <Table.Td>
                      <Text size="sm" ff="monospace">
                        {r.dataset_version_id || `${r.dataset_id}-v${r.version ?? "?"}`}
                      </Text>
                    </Table.Td>
                    <Table.Td>{r.name || r.dataset_id}</Table.Td>
                    <Table.Td>{r.task || "—"}</Table.Td>
                    <Table.Td>{n || "—"}</Table.Td>
                    <Table.Td>{when(r.created_at)}</Table.Td>
                    <Table.Td>
                      <Button size="compact-xs" variant="light" onClick={() => nav("/flow/train")}>
                        学習へ
                      </Button>
                    </Table.Td>
                  </Table.Tr>
                );
              })}
            </Table.Tbody>
          </Table>
        ) : (
          <EmptyState
            art="missions"
            compact
            title="データセット版がありません"
            body="工程7で学習用データセットを作成すると、ここに版一覧が出ます。"
            actionLabel="工程7へ"
            onAction={() => nav("/flow/dataset")}
          />
        )}
      </Box>
    </Stack>
  );
}

export function ModelsInventory() {
  const nav = useNavigate();
  const [rows, setRows] = useState<
    Array<{
      model_id: string;
      name?: string;
      version?: string;
      stage?: string;
      status?: string;
      artifact_kind?: string;
      created_at?: string;
    }>
  >([]);
  const [filter, setFilter] = useState<"passed" | "all" | "rejected">("passed");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    void catalogApi
      .models()
      .then((data) => {
        if (cancelled) return;
        const list = data || [];
        setRows(list);
        const passedN = list.filter((r) => PASSED.has(String(r.status || ""))).length;
        if (passedN === 0 && list.length > 0) setFilter("all");
      })
      .catch((err: unknown) => {
        if (!cancelled) setError(err instanceof Error ? err.message : "取得に失敗");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const visible = useMemo(() => {
    if (filter === "passed") return rows.filter((r) => PASSED.has(String(r.status || "")));
    if (filter === "rejected") return rows.filter((r) => String(r.status || "") === "rejected");
    return rows;
  }, [rows, filter]);

  return (
    <Stack gap="sm">
      <Group justify="space-between" align="flex-end">
        <div>
          <Text fw={600}>モデル一覧</Text>
          <Text size="sm" c="dimmed">
            ダッシュボードの「合格モデル」は、試験配備／カナリア／本番向けに通ったものの件数です。
          </Text>
        </div>
        <Group gap="xs">
          <Button
            size="sm"
            variant={filter === "passed" ? "filled" : "default"}
            onClick={() => setFilter("passed")}
          >
            合格のみ
          </Button>
          <Button
            size="sm"
            variant={filter === "rejected" ? "filled" : "default"}
            onClick={() => setFilter("rejected")}
          >
            却下
          </Button>
          <Button
            size="sm"
            variant={filter === "all" ? "filled" : "default"}
            onClick={() => setFilter("all")}
          >
            すべて
          </Button>
          <Button size="sm" variant="default" onClick={() => nav("/flow/gate")}>
            工程9で判定
          </Button>
        </Group>
      </Group>
      {error ? (
        <Text size="sm" c="red">
          {error}
        </Text>
      ) : null}
      <Box className="ugv-panel" p="md" style={{ overflowX: "auto" }}>
        {loading ? (
          <Text size="sm" c="dimmed">
            読み込み中…
          </Text>
        ) : visible.length ? (
          <Table striped highlightOnHover withTableBorder>
            <Table.Thead>
              <Table.Tr>
                <Table.Th>モデル</Table.Th>
                <Table.Th>状態</Table.Th>
                <Table.Th>段</Table.Th>
                <Table.Th>種類</Table.Th>
                <Table.Th>作成</Table.Th>
                <Table.Th />
              </Table.Tr>
            </Table.Thead>
            <Table.Tbody>
              {visible.map((r) => (
                <Table.Tr key={r.model_id}>
                  <Table.Td>
                    <Text size="sm" fw={600}>
                      {r.name || r.model_id}
                    </Text>
                    <Text size="xs" c="dimmed" ff="monospace">
                      {r.model_id}
                      {r.version ? ` · v${r.version}` : ""}
                    </Text>
                  </Table.Td>
                  <Table.Td>{STATUS_JA[r.status || ""] || r.status || "—"}</Table.Td>
                  <Table.Td>{r.stage || "—"}</Table.Td>
                  <Table.Td>{r.artifact_kind || "—"}</Table.Td>
                  <Table.Td>{when(r.created_at)}</Table.Td>
                  <Table.Td>
                    <Button
                      size="compact-xs"
                      variant="light"
                      onClick={() => nav(PASSED.has(String(r.status || "")) ? "/flow/lighten" : "/flow/gate")}
                    >
                      {PASSED.has(String(r.status || "")) ? "軽量化へ" : "判定へ"}
                    </Button>
                  </Table.Td>
                </Table.Tr>
              ))}
            </Table.Tbody>
          </Table>
        ) : (
          <EmptyState
            art="missions"
            compact
            title={filter === "passed" ? "合格モデルはまだありません" : "モデルがありません"}
            body={
              filter === "passed"
                ? "工程8で学習し、工程9の合格判定を通すとここに現れます。"
                : "学習ジョブを実行するとモデルが一覧に出ます。"
            }
            actionLabel={filter === "passed" ? "工程8へ" : "工程8へ"}
            onAction={() => nav("/flow/train")}
          />
        )}
      </Box>
    </Stack>
  );
}

export function DeliveriesInventory() {
  const nav = useNavigate();
  const [items, setItems] = useState<
    Array<{
      tx_id: string;
      package_id?: string;
      vehicle_id?: string;
      status?: string;
      bytes_sent?: number | null;
      created_at?: string;
      updated_at?: string;
      model_id?: string | null;
      model_name?: string | null;
      target_stage?: string | null;
      size_bytes?: number | null;
    }>
  >([]);
  const [counts, setCounts] = useState<Record<string, number>>({});
  const [filter, setFilter] = useState<"acked" | "all">("acked");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    void catalogApi
      .syncList()
      .then((data) => {
        if (cancelled) return;
        setItems(data.items || []);
        setCounts(data.counts || {});
      })
      .catch((err: unknown) => {
        if (!cancelled) setError(err instanceof Error ? err.message : "取得に失敗");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const visible = useMemo(
    () => (filter === "acked" ? items.filter((r) => r.status === "acked") : items),
    [items, filter],
  );

  return (
    <Stack gap="sm">
      <Group justify="space-between" align="flex-end">
        <div>
          <Text fw={600}>UGV 配送一覧</Text>
          <Text size="sm" c="dimmed">
            車両向け受け渡しが完了（acked）した件数をダッシュボードで集計しています。完了{" "}
            {counts.acked || 0} / 全体 {counts.total || 0}
          </Text>
        </div>
        <Group gap="xs">
          <Button
            size="sm"
            variant={filter === "acked" ? "filled" : "default"}
            onClick={() => setFilter("acked")}
          >
            完了のみ
          </Button>
          <Button
            size="sm"
            variant={filter === "all" ? "filled" : "default"}
            onClick={() => setFilter("all")}
          >
            すべて
          </Button>
          <Button size="sm" variant="default" onClick={() => nav("/flow/package_sync")}>
            工程11で配送
          </Button>
        </Group>
      </Group>
      {error ? (
        <Text size="sm" c="red">
          {error}
        </Text>
      ) : null}
      <Box className="ugv-panel" p="md" style={{ overflowX: "auto" }}>
        {loading ? (
          <Text size="sm" c="dimmed">
            読み込み中…
          </Text>
        ) : visible.length ? (
          <Table striped highlightOnHover withTableBorder>
            <Table.Thead>
              <Table.Tr>
                <Table.Th>配送 ID</Table.Th>
                <Table.Th>車両</Table.Th>
                <Table.Th>モデル</Table.Th>
                <Table.Th>状態</Table.Th>
                <Table.Th>サイズ</Table.Th>
                <Table.Th>更新</Table.Th>
              </Table.Tr>
            </Table.Thead>
            <Table.Tbody>
              {visible.map((r) => (
                <Table.Tr key={r.tx_id}>
                  <Table.Td>
                    <Text size="sm" ff="monospace">
                      {r.tx_id}
                    </Text>
                    <Text size="xs" c="dimmed" ff="monospace">
                      {r.package_id || ""}
                    </Text>
                  </Table.Td>
                  <Table.Td>{r.vehicle_id || "—"}</Table.Td>
                  <Table.Td>
                    {r.model_name || r.model_id || "—"}
                    {r.target_stage ? ` · ${r.target_stage}` : ""}
                  </Table.Td>
                  <Table.Td>{STATUS_JA[r.status || ""] || r.status || "—"}</Table.Td>
                  <Table.Td>{fmtBytes(r.size_bytes ?? r.bytes_sent)}</Table.Td>
                  <Table.Td>{when(r.updated_at || r.created_at)}</Table.Td>
                </Table.Tr>
              ))}
            </Table.Tbody>
          </Table>
        ) : (
          <EmptyState
            art="missions"
            compact
            title={filter === "acked" ? "完了した配送はまだありません" : "配送記録がありません"}
            body={
              filter === "acked"
                ? "工程11でパッケージを送ると、ここに配送完了が残ります。"
                : "車両への同期を開始すると履歴が出ます。"
            }
            actionLabel="工程11へ"
            onAction={() => nav("/flow/package_sync")}
          />
        )}
      </Box>
    </Stack>
  );
}
