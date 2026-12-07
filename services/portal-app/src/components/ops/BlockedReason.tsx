import { Alert, List, Text } from "@mantine/core";
import { IconAlertTriangle } from "@tabler/icons-react";

type Props = {
  title?: string;
  reasons: string[];
};

export function BlockedReason({ title = "実行できない理由", reasons }: Props) {
  if (!reasons.length) return null;
  return (
    <Alert color="orange" variant="light" icon={<IconAlertTriangle size={16} />} title={title}>
      <List size="sm" spacing={4}>
        {reasons.map((r) => (
          <List.Item key={r}>
            <Text size="sm">{r}</Text>
          </List.Item>
        ))}
      </List>
    </Alert>
  );
}
