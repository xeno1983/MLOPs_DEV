import type { ReactNode } from "react";
import { Text } from "@mantine/core";

/** フォーム直下の短い補足（用語の意味を1行で）。 */
export function FieldHint({ children }: { children: ReactNode }) {
  return (
    <Text size="xs" c="dimmed" mt={4} mb={2} style={{ lineHeight: 1.45 }}>
      {children}
    </Text>
  );
}
