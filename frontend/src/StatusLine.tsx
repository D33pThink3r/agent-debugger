import type { ReactNode } from "react";
import { Text, type MantineSize } from "@mantine/core";
import { TABULAR } from "./theme";

// A quiet line that says what is loading or what is shown, such as "Loading runs …" or
// "4 runs". Keep it in the page even when it's empty, so screen readers announce each new
// message (§1 live updates). Digits of equal width keep counts from shifting as they change.
// size: smaller in a dense place, such as the run sidebar.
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
