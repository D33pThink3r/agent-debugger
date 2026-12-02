import type { ReactNode } from "react";
import { Text } from "@mantine/core";
import { TABULAR } from "./theme";

// A quiet line that says what is loading or what is shown, such as "Loading runs …" or
// "4 runs". Keep it in the page even when it's empty, so screen readers announce each new
// message (§1 live updates). Digits of equal width keep counts from shifting as they change.
export function StatusLine({ children }: { children: ReactNode }) {
  return (
    <Text role="status" c="dimmed" style={TABULAR}>
      {children}
    </Text>
  );
}
