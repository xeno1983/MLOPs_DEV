import { useEffect, useMemo, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { Box, Button, Group, SimpleGrid, Stack, Tabs, Text } from "@mantine/core";
import {
  IconCamera,
  IconChartLine,
  IconRadar2,
  IconRoute,
} from "@tabler/icons-react";
import {
  catalogApi,
  type DataMission,
  type MissionPreview,
} from "@/api/client";
import { EmptyPlot, LidarPlot, PathPlot, SeriesPlot } from "@/components/ops/DataPlot";
import { EmptyState } from "@/components/ops/EmptyState";
import { IconWell } from "@/components/ops/IconWell";
import {
  DatasetsInventory,
  DeliveriesInventory,
  ModelsInventory,
  SamplesInventory,
} from "@/components/ops/InventoryTables";
import { DATA_TAB_GLYPHS } from "@/visual/glyphs";

type TabId = "missions" | "samples" | "datasets" | "models" | "deliveries";

const TAB_IDS: TabId[] = ["missions", "samples", "datasets", "models", "deliveries"];

function missionBits(m: DataMission): string {
  const bits: string[] = [];
  if (m.cameras) bits.push(`カメラ ${m.cameras}`);
  if (m.lidar) bits.push(`LiDAR ${m.lidar}`);
  if (m.series) bits.push(`時系列 ${m.series}`);
  if (m.labeled) bits.push(`ラベル ${m.labeled}`);
  if (!m.ingested) bits.push("未取込");
  return bits.join(" / ") || "中身なし";
}

function when(ts?: string | null): string {
  if (!ts) return "";
  try {
    return new Date(ts).toLocaleString("ja-JP");
  } catch {
    return String(ts);
  }
}

function parseTab(raw: string | null): TabId {
  if (raw && TAB_IDS.includes(raw as TabId)) return raw as TabId;
  return "missions";
}

function MissionsPanel() {
  const nav = useNavigate();
  const [params] = useSearchParams();
  const [missions, setMissions] = useState<DataMission[]>([]);
  const [selected, setSelected] = useState<string | null>(params.get("mission"));
  const [preview, setPreview] = useState<MissionPreview | null>(null);
  const [loadingList, setLoadingList] = useState(true);
  const [loadingPreview, setLoadingPreview] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    let cancelled = false;
    setLoadingList(true);
    void catalogApi
      .dataMissions()
      .then((res) => {
        if (cancelled) return;
        const rows = res.missions || [];
        setMissions(rows);
        setSelected((prev) => {
          if (prev && rows.some((m) => m.mission_id === prev)) return prev;
          const q = params.get("mission");
          if (q && rows.some((m) => m.mission_id === q)) return q;
          return rows[0]?.mission_id || null;
        });
      })
      .catch((err: unknown) => {
        if (!cancelled) setError(err instanceof Error ? err.message : "走行データ一覧の取得に失敗");
      })
      .finally(() => {
        if (!cancelled) setLoadingList(false);
      });
    return () => {
      cancelled = true;
    };
  }, [params]);

  useEffect(() => {
    if (!selected) {
      setPreview(null);
      return;
    }
    let cancelled = false;
    setLoadingPreview(true);
    setError("");
    void catalogApi
      .dataMission(selected)
      .then((prev) => {
        if (!cancelled) setPreview(prev);
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          setPreview(null);
          setError(err instanceof Error ? err.message : "プレビュー取得に失敗");
        }
      })
      .finally(() => {
        if (!cancelled) setLoadingPreview(false);
      });
    return () => {
      cancelled = true;
    };
  }, [selected]);

  const metaLine = useMemo(() => {
    if (loadingPreview) return "読み込み中…";
    if (!preview) return "左から走行データを選んでください。";
    const bits = [
      preview.ingested ? `取込済み ${preview.samples ?? 0} サンプル` : "まだ取込前",
      `ラベル ${preview.labeled ?? 0}`,
    ];
    if (preview.vehicle_id) bits.push(`車両 ${preview.vehicle_id}`);
    if (preview.bags?.length) bits.push(`bag ${preview.bags.length}`);
    return bits.join("　");
  }, [preview, loadingPreview]);

  const series = preview?.series || {};
  const action = series.action || series.cmd_vel;
  const imu = series.imu;
  const odom = series.odom;
  const lidar = preview?.lidar;

  return (
    <Stack gap="md">
      <Text size="sm" c="dimmed">
        カタログに入れた bag / 画像の中身です。選ぶとカメラ・操作・LiDAR を表示します（1走行＝1フォルダ名）。
        ダッシュボードの「サンプル」件数はこの走行データに含まれるファイル数の合計です。
      </Text>

      <SimpleGrid cols={{ base: 1, md: 2 }} spacing="md">
        <Box className="ugv-panel" p="md">
          <Text fw={600} mb="sm">
            走行データ一覧
          </Text>
          {loadingList ? (
            <Text size="sm" c="dimmed">
              読み込み中…
            </Text>
          ) : missions.length ? (
            <Stack gap={6} className="ugv-mission-list">
              {missions.map((m) => (
                <button
                  key={m.mission_id}
                  type="button"
                  className={`ugv-mission-item${selected === m.mission_id ? " is-on" : ""}`}
                  onClick={() => setSelected(m.mission_id)}
                >
                  <span className="ugv-mission-id">{m.mission_id}</span>
                  <span className="ugv-mission-bits">{missionBits(m)}</span>
                </button>
              ))}
            </Stack>
          ) : (
            <EmptyState
              art="missions"
              compact
              title="走行データがまだありません"
              body="工程2で受け渡しフォルダへ置き、工程3でカタログ登録するとここに一覧が出ます。"
              actionLabel="工程2へ"
              onAction={() => nav("/flow/collect")}
            />
          )}
        </Box>

        <Box className="ugv-panel" p="md">
          <Text fw={600} mb={4}>
            {selected || "中身"}
          </Text>
          <Text size="sm" c="dimmed" mb="sm">
            {metaLine}
          </Text>
          {error ? (
            <Text size="sm" c="red" mb="sm">
              {error}
            </Text>
          ) : null}
          <Group gap={6} mb="sm">
            {Object.entries(preview?.modalities || {}).map(([k, n]) => (
              <span key={k} className="ugv-chip">
                {k} {n}
              </span>
            ))}
          </Group>
          {(preview?.topics || []).length ? (
            <Box mb="sm">
              <Text size="xs" c="dimmed" mb={4}>
                トピック
              </Text>
              <Group gap={6}>
                {(preview?.topics || []).slice(0, 24).map((t, i) => {
                  const name = typeof t === "string" ? t : t.topic || "";
                  const kind = typeof t === "string" ? "" : t.kind || t.msgtype || "";
                  return (
                    <span key={`${name}-${i}`} className="ugv-chip">
                      {name}
                      {kind ? ` · ${kind}` : ""}
                    </span>
                  );
                })}
              </Group>
            </Box>
          ) : null}
          <Group gap="xs">
            <Button
              size="sm"
              disabled={!preview?.ingested || !selected}
              onClick={() =>
                nav(selected ? `/flow/data_qa?mission=${encodeURIComponent(selected)}` : "/flow/data_qa")
              }
            >
              工程4 データ確認へ
            </Button>
            <Button
              size="sm"
              variant="default"
              disabled={!preview?.ingested || !selected}
              onClick={() =>
                nav(selected ? `/flow/dataset?mission=${encodeURIComponent(selected)}` : "/flow/dataset")
              }
            >
              工程7 データセットへ
            </Button>
            <Button
              size="sm"
              variant="default"
              disabled={!preview?.ingested || !selected}
              onClick={() =>
                nav(selected ? `/flow/annotate?mission=${encodeURIComponent(selected)}` : "/flow/annotate")
              }
            >
              工程5 ラベルへ
            </Button>
          </Group>
        </Box>
      </SimpleGrid>

      <Box className="ugv-panel" p="md">
        <Group gap="sm" mb="sm">
          <IconWell tone="steel" size="sm">
            <IconCamera size={14} stroke={1.8} />
          </IconWell>
          <Text fw={600}>カメラ</Text>
        </Group>
        {(preview?.cameras || []).length ? (
          <div className="ugv-thumbs">
            {(preview?.cameras || []).map((c) => (
              <figure key={c.sample_id}>
                <img src={`/api/samples/${encodeURIComponent(c.sample_id)}/file`} alt="" loading="lazy" />
                <figcaption>
                  {c.modality || ""}
                  {c.ts ? ` · ${when(c.ts)}` : ""}
                </figcaption>
              </figure>
            ))}
          </div>
        ) : (
          <EmptyState
            art="missions"
            compact
            title="カメラ画像はまだありません"
            body="bag 取込後にここにサムネイルが出ます。"
          />
        )}
      </Box>

      <SimpleGrid cols={{ base: 1, md: 2 }} spacing="md">
        <Box className="ugv-panel" p="md">
          <Group gap="sm" mb="sm">
            <IconWell tone="steel" size="sm">
              <IconChartLine size={14} stroke={1.8} />
            </IconWell>
            <Text fw={600}>操作・センサ時系列</Text>
          </Group>
          {(action?.points || []).length ? (
            <SeriesPlot points={action!.points!} keys={["speed", "steer"]} title="cmd_vel" />
          ) : (imu?.points || []).length ? (
            <SeriesPlot points={imu!.points!} keys={["ax", "ay", "az"]} title="imu" />
          ) : (odom?.points || []).length ? (
            <PathPlot points={odom!.points!} xKey="x" yKey="y" title="odom" />
          ) : (
            <EmptyPlot message="時系列なし" />
          )}
        </Box>
        <Box className="ugv-panel" p="md">
          <Group gap="sm" mb="sm">
            <IconWell tone="steel" size="sm">
              <IconRadar2 size={14} stroke={1.8} />
            </IconWell>
            <Text fw={600}>LiDAR（上から見た点群）</Text>
          </Group>
          {(lidar?.x || []).length ? (
            <LidarPlot x={lidar!.x || []} y={lidar!.y || []} />
          ) : (odom?.points || []).length ? (
            <PathPlot points={odom!.points!} xKey="x" yKey="y" title="軌跡" />
          ) : (
            <EmptyPlot message="点群なし" />
          )}
        </Box>
      </SimpleGrid>
    </Stack>
  );
}

export function DataPage() {
  const [params, setParams] = useSearchParams();
  const tab = parseTab(params.get("tab"));

  const setTab = (next: string | null) => {
    const id = parseTab(next);
    const q = new URLSearchParams(params);
    if (id === "missions") q.delete("tab");
    else q.set("tab", id);
    setParams(q, { replace: true });
  };

  return (
    <Stack gap="md" className="ugv-rise">
      <Group gap="sm" align="flex-start" wrap="nowrap">
        <IconWell tone="signal" size="lg">
          <IconRoute size={20} stroke={1.7} />
        </IconWell>
        <Box>
          <Text className="ugv-kicker" mb={4}>
            一覧
          </Text>
          <Text className="ugv-brand" style={{ fontSize: "1.8rem" }}>
            登録データの確認
          </Text>
          <Text size="sm" c="dimmed" mt={4}>
            ダッシュボードの KPI から飛んできた項目を、ここで一覧確認できます。新規作成は各工程へ進めます。
          </Text>
        </Box>
      </Group>

      <Tabs value={tab} onChange={setTab} keepMounted={false}>
        <Tabs.List>
          {(
            [
              ["samples", "サンプル"],
              ["missions", "走行データ"],
              ["datasets", "データセット"],
              ["models", "合格モデル"],
              ["deliveries", "UGV 配送"],
            ] as const
          ).map(([value, label]) => {
            const Glyph = DATA_TAB_GLYPHS[value];
            return (
              <Tabs.Tab
                key={value}
                value={value}
                leftSection={Glyph ? <Glyph size={15} stroke={1.75} /> : undefined}
              >
                {label}
              </Tabs.Tab>
            );
          })}
        </Tabs.List>

        <Tabs.Panel value="samples" pt="md">
          <SamplesInventory />
        </Tabs.Panel>
        <Tabs.Panel value="missions" pt="md">
          <MissionsPanel />
        </Tabs.Panel>
        <Tabs.Panel value="datasets" pt="md">
          <DatasetsInventory />
        </Tabs.Panel>
        <Tabs.Panel value="models" pt="md">
          <ModelsInventory />
        </Tabs.Panel>
        <Tabs.Panel value="deliveries" pt="md">
          <DeliveriesInventory />
        </Tabs.Panel>
      </Tabs>
    </Stack>
  );
}
