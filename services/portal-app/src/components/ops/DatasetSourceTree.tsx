import { useMemo, useState } from "react";
import { Accordion, Checkbox, Group, Stack, Text } from "@mantine/core";
import type { EligibleSample, EligibleVersion } from "@/api/client";

type Props = {
  versions: EligibleVersion[];
  sampleIds: string[];
  missionIds: string[];
  onChange: (sampleIds: string[], missionIds: string[]) => void;
  loading?: boolean;
};

function fileLabel(file: EligibleSample): string {
  const path = file.relpath || file.filename || file.sample_id;
  const tag = file.label ? `（${file.label}）` : "";
  return `${path}${tag}`;
}

function versionKey(version: EligibleVersion): string {
  return version.mission_id || version.version_id;
}

export function DatasetSourceTree({ versions, sampleIds, missionIds, onChange, loading }: Props) {
  const selected = useMemo(() => new Set(sampleIds), [sampleIds]);
  const full = useMemo(() => new Set(missionIds), [missionIds]);
  const readyVersions = useMemo(() => versions.filter((v) => v.ready !== false), [versions]);
  const [opened, setOpened] = useState<string[]>([]);

  const emit = (nextSamples: Set<string>, nextFull: Set<string>) => {
    onChange([...nextSamples], [...nextFull]);
  };

  const toggleVersion = (version: EligibleVersion, checked: boolean) => {
    const id = versionKey(version);
    const nextSamples = new Set(selected);
    const nextFull = new Set(full);
    for (const f of version.files || []) nextSamples.delete(f.sample_id);
    if (checked) nextFull.add(id);
    else nextFull.delete(id);
    emit(nextSamples, nextFull);
    if (checked && id && !opened.includes(id)) {
      setOpened((prev) => [...prev, id]);
    }
  };

  const toggleFile = (sampleId: string, version: EligibleVersion, checked: boolean) => {
    const id = versionKey(version);
    const files = version.files || [];
    const nextSamples = new Set(selected);
    const nextFull = new Set(full);
    if (nextFull.has(id)) {
      nextFull.delete(id);
      for (const f of files) nextSamples.add(f.sample_id);
    }
    if (checked) nextSamples.add(sampleId);
    else nextSamples.delete(sampleId);
    const ids = files.map((f) => f.sample_id);
    const allListed = ids.length > 0 && ids.every((fid) => nextSamples.has(fid));
    if (allListed && !version.files_truncated) {
      nextFull.add(id);
      for (const fid of ids) nextSamples.delete(fid);
    }
    emit(nextSamples, nextFull);
  };

  if (loading) {
    return (
      <Text size="sm" c="dimmed">
        登録データを読み込み中…
      </Text>
    );
  }

  if (!readyVersions.length) {
    return (
      <Text size="sm" c="dimmed">
        このタスクで使えるデータ版がありません
      </Text>
    );
  }

  return (
    <Stack gap="xs">
      <Text size="sm" c="dimmed">
        版のチェックはその走行データをすべて含めます。開くと個別ファイルだけ選べます。
      </Text>
      <Accordion
        multiple
        value={opened}
        onChange={setOpened}
        variant="contained"
        radius="sm"
        styles={{
          item: { background: "transparent" },
          control: { paddingBlock: 8 },
          content: { paddingTop: 0 },
        }}
      >
        {readyVersions.map((version) => {
          const files = version.files || [];
          const vid = versionKey(version);
          const isFull = full.has(vid);
          const picked = isFull ? files.length : files.filter((f) => selected.has(f.sample_id)).length;
          const some = !isFull && picked > 0;
          const truncated = Boolean(version.files_truncated);
          const total = version.eligible ?? files.length;
          const countLabel = isFull
            ? truncated
              ? `版全体 ${total} 件（一覧は ${files.length} 件）`
              : `ファイル ${files.length}/${files.length || total}`
            : files.length
              ? `ファイル ${picked}/${files.length}${truncated ? `（一覧は一部・版全体は ${total} 件）` : ""}`
              : "ファイル一覧なし（チェックで版全体）";

          return (
            <Accordion.Item key={vid} value={vid}>
              <Accordion.Control>
                <Group gap="sm" wrap="nowrap">
                  <Checkbox
                    checked={isFull}
                    indeterminate={some}
                    onClick={(e) => e.stopPropagation()}
                    onChange={(e) => toggleVersion(version, e.currentTarget.checked)}
                    aria-label={`${vid} をすべて選択`}
                  />
                  <div>
                    <Text size="sm" fw={600}>
                      {version.label || vid}
                    </Text>
                    <Text size="xs" c="dimmed">
                      {countLabel}
                    </Text>
                  </div>
                </Group>
              </Accordion.Control>
              <Accordion.Panel>
                {files.length ? (
                  <Stack gap={6} pl="md" mah={240} style={{ overflow: "auto" }}>
                    {files.map((file) => (
                      <Checkbox
                        key={file.sample_id}
                        checked={isFull || selected.has(file.sample_id)}
                        onChange={(e) => toggleFile(file.sample_id, version, e.currentTarget.checked)}
                        label={
                          <Text size="sm" ff="monospace">
                            {fileLabel(file)}
                          </Text>
                        }
                      />
                    ))}
                  </Stack>
                ) : (
                  <Text size="sm" c="dimmed" pl="md">
                    一覧はありません。版にチェックを入れるとその走行データをすべて含めます。
                  </Text>
                )}
              </Accordion.Panel>
            </Accordion.Item>
          );
        })}
      </Accordion>
    </Stack>
  );
}
