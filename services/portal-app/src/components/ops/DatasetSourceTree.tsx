import { useMemo, useState } from "react";
import { Accordion, Checkbox, Group, Stack, Text } from "@mantine/core";
import type { EligibleSample, EligibleVersion } from "@/api/client";

type Props = {
  versions: EligibleVersion[];
  sampleIds: string[];
  onChange: (sampleIds: string[], missionIds: string[]) => void;
  loading?: boolean;
};

function fileLabel(file: EligibleSample): string {
  const path = file.relpath || file.filename || file.sample_id;
  const tag = file.label ? `（${file.label}）` : "";
  return `${path}${tag}`;
}

export function DatasetSourceTree({ versions, sampleIds, onChange, loading }: Props) {
  const selected = useMemo(() => new Set(sampleIds), [sampleIds]);
  const readyVersions = useMemo(() => versions.filter((v) => v.ready !== false), [versions]);
  const [opened, setOpened] = useState<string[]>([]);

  const emit = (nextSamples: Set<string>) => {
    const ids = [...nextSamples];
    const missions = new Set<string>();
    for (const v of versions) {
      const files = v.files || [];
      if (files.some((f) => nextSamples.has(f.sample_id))) {
        missions.add(v.mission_id || v.version_id);
      }
    }
    onChange(ids, [...missions]);
  };

  const toggleVersion = (version: EligibleVersion, checked: boolean) => {
    const next = new Set(selected);
    for (const f of version.files || []) {
      if (checked) next.add(f.sample_id);
      else next.delete(f.sample_id);
    }
    emit(next);
    if (checked && version.version_id && !opened.includes(version.version_id)) {
      setOpened((prev) => [...prev, version.version_id]);
    }
  };

  const toggleFile = (sampleId: string, missionId: string, checked: boolean) => {
    const next = new Set(selected);
    if (checked) next.add(sampleId);
    else next.delete(sampleId);
    emit(next);
    if (checked && missionId && !opened.includes(missionId)) {
      setOpened((prev) => [...prev, missionId]);
    }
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
        上の階層が登録データの版、開くと個別ファイルを選べます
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
          const ids = files.map((f) => f.sample_id);
          const picked = ids.filter((id) => selected.has(id)).length;
          const all = ids.length > 0 && picked === ids.length;
          const some = picked > 0 && !all;
          const vid = version.version_id || version.mission_id;

          return (
            <Accordion.Item key={vid} value={vid}>
              <Accordion.Control>
                <Group gap="sm" wrap="nowrap">
                  <Checkbox
                    checked={all}
                    indeterminate={some}
                    disabled={!files.length}
                    onClick={(e) => e.stopPropagation()}
                    onChange={(e) => toggleVersion(version, e.currentTarget.checked)}
                    aria-label={`${vid} をすべて選択`}
                  />
                  <div>
                    <Text size="sm" fw={600}>
                      {version.label || vid}
                    </Text>
                    <Text size="xs" c="dimmed">
                      {files.length
                        ? `ファイル ${picked}/${files.length}`
                        : version.reason || "ファイルなし"}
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
                        checked={selected.has(file.sample_id)}
                        onChange={(e) =>
                          toggleFile(file.sample_id, vid, e.currentTarget.checked)
                        }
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
                    この版に選べるファイルがありません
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
