import type { ReactNode } from "react";
import { Group, Text, type MantineSize } from "@mantine/core";
import type { ResultLabelStyle } from "./stepResults";
import { ICON } from "./theme";

interface ResultLabelProps {
  // A step's result (RESULT_STYLES) or a run's (RUN_RESULT_STYLES).
  result: ResultLabelStyle;
  icon?: { size: number; stroke: number }; // ICON by default, CARD_ICON on a card
  c?: string; // the word's colour; the default text colour when left out
  fw?: number; // the word's weight, from WEIGHT; regular when left out
  size?: MantineSize; // the word's size; sm when left out, xs in the run sidebar
  children?: ReactNode; // more words after the result's, such as " · 9 steps"
}

// A result as an icon in its colour next to its word, so it never depends on colour alone
// (§1). Shared by the AEN cards, the run overview, the tables of runs and the run sidebar.
export function ResultLabel({
  result,
  icon = ICON,
  c,
  fw,
  size = "sm",
  children,
}: ResultLabelProps) {
  const { label, icon: Icon, color } = result;
  return (
    <Group component="span" gap="xs" wrap="nowrap">
      {Icon && <Icon {...icon} color={color ?? undefined} aria-hidden />}
      <Text span size={size} c={c} fw={fw}>
        {label}
        {children}
      </Text>
    </Group>
  );
}
