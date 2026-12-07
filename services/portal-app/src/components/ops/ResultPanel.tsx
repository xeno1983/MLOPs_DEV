import { Alert, Button, Code, Group, Stack, Text, Badge } from "@mantine/core";
import { useNavigate } from "react-router-dom";

export type JobResultView = {
  status?: string;
  error?: string | null;
  result?: {
    warnings?: string[];
    errors?: string[];
    paths?: { perception?: boolean; e2e?: boolean; autoe2e?: boolean };
    next?: string;
    hint?: string;
    mission_id?: string;
    autoe2e?: { ready?: boolean; reasons?: string[] };
    reasons?: string[];
    mlflow_ok?: boolean;
    ok?: boolean;
    pass?: boolean | null;
    summary?: string;
  } | null;
};

type Props = {
  label?: string;
  job?: JobResultView | null;
  onRetry?: () => void;
};

function parseResult(raw: unknown): JobResultView["result"] {
  if (!raw) return null;
  if (typeof raw === "object") return raw as JobResultView["result"];
  if (typeof raw === "string") {
    try {
      return JSON.parse(raw) as JobResultView["result"];
    } catch {
      return null;
    }
  }
  return null;
}

export function ResultPanel({ label = "実行結果", job, onRetry }: Props) {
  const nav = useNavigate();
  if (!job) return null;

  const res = parseResult(job.result) || job.result || null;
  const failed = job.status === "failed" || job.status === "timeout";
  const warnings = res?.warnings || [];
  const errors = res?.errors || [];
  const paths = res?.paths;
  const nextText = res?.next || res?.hint;
  const reasons = res?.reasons || res?.autoe2e?.reasons || [];
  const incomplete = res?.pass === false || res?.ok === false;
  const summary = typeof res?.summary === "string" ? res.summary : "";

  if (!failed && !incomplete && !warnings.length && !paths && !nextText && !summary && !res?.autoe2e && !job.error) {
    return null;
  }

  const color = failed ? "red" : incomplete || warnings.length ? "orange" : "teal";
  const badge = failed ? "失敗" : incomplete ? "未完了" : warnings.length ? "注意あり" : "成功";

  return (
    <Alert
      color={color}
      variant="light"
      title={
        <Group gap="sm">
          <Text fw={700}>{label}</Text>
          <Badge color={color} variant="filled" size="sm">
            {badge}
          </Badge>
        </Group>
      }
    >
      <Stack gap="sm">
        {summary ? <Text size="sm">{summary}</Text> : null}
        {failed && job.error ? (
          <Text size="sm" fw={600}>
            {job.error}
          </Text>
        ) : null}
        {paths ? (
          <Group gap="xs">
            <Text size="sm" fw={600}>
              経路
            </Text>
            <Badge color={paths.perception ? "teal" : "gray"} variant="light">
              知覚 {paths.perception ? "可" : "不可"}
            </Badge>
            <Badge color={paths.e2e ? "teal" : "gray"} variant="light">
              E2E {paths.e2e ? "可" : "不可"}
            </Badge>
            <Badge color={paths.autoe2e ? "teal" : "gray"} variant="light">
              AutoE2E {paths.autoe2e ? "可" : "不可"}
            </Badge>
          </Group>
        ) : null}
        {res?.autoe2e ? (
          <Text size="sm">
            AutoE2E: {res.autoe2e.ready ? "ready" : "不可"}
            {reasons.length ? ` — ${reasons.join("; ")}` : ""}
          </Text>
        ) : null}
        {warnings.length ? <Text size="sm">注意: {warnings.join("; ")}</Text> : null}
        {errors.length ? <Text size="sm">エラー: {errors.join("; ")}</Text> : null}
        {nextText ? (
          <Text size="sm" fw={600}>
            次: {typeof nextText === "string" ? nextText : JSON.stringify(nextText)}
          </Text>
        ) : null}
        {res?.mlflow_ok === false ? <Text size="sm">MLflow 未接続（Catalog のみ記録）</Text> : null}

        <Group gap="xs" mt={4}>
          {failed && onRetry ? (
            <Button size="sm" color="signal" onClick={onRetry}>
              同じ入力で再実行
            </Button>
          ) : null}
          {paths?.autoe2e ? (
            <Button size="sm" variant="default" onClick={() => nav("/flow/dataset")}>
              工程7（AutoE2E）へ
            </Button>
          ) : paths?.e2e ? (
            <Button size="sm" variant="default" onClick={() => nav("/flow/dataset")}>
              工程7（E2E）へ
            </Button>
          ) : paths?.perception ? (
            <Button size="sm" variant="default" onClick={() => nav("/flow/annotate")}>
              工程5（ラベル）へ
            </Button>
          ) : null}
          {res?.mission_id ? (
            <Button size="sm" variant="default" onClick={() => nav(`/data?mission=${encodeURIComponent(res.mission_id!)}`)}>
              データタブで見る
            </Button>
          ) : null}
        </Group>

        {failed && job.error ? (
          <Code block style={{ maxHeight: 160, overflow: "auto" }}>
            {job.error}
          </Code>
        ) : null}
      </Stack>
    </Alert>
  );
}
