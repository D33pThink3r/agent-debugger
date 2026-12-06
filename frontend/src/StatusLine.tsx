import type { ReactNode } from "react";
import { Text, type MantineSize } from "@mantine/core";
import { TABULAR } from "./theme";

// Keep it in the page even when it's empty, so screen readers announce each new message.
export function StatusLine({
  children,
  size,
}: {
  children: ReactNode;
  size?: MantineSize;
}) {
  return (
    <Text role="status" c="dimmed" size={size} style={TABULAR}>
      {children}
    </Text>
  );
}
