import { Group, Text } from "@mantine/core";
import type { ResultLabelStyle } from "./stepResults";
import { ICON } from "./theme";

interface ResultLabelProps {
  // A step's result (RESULT_STYLES) or a run's (RUN_RESULT_STYLES).
  result: ResultLabelStyle;
  icon?: { size: number; stroke: number }; // ICON by default, CARD_ICON on a card
  c?: string; // the word's colour; the default text colour when left out
  fw?: number; // the word's weight, from WEIGHT; regular when left out
}

// A result as an icon in its colour next to its word, so it never depends on colour alone
// (§1). Shared by the AEN cards, the run overview and the tables of runs.
export function ResultLabel({ result, icon = ICON, c, fw }: ResultLabelProps) {
  const { label, icon: Icon, color } = result;
  return (
    <Group component="span" gap="xs" wrap="nowrap">
      {Icon && <Icon {...icon} color={color ?? undefined} aria-hidden />}
      <Text span size="sm" c={c} fw={fw}>
        {label}
      </Text>
    </Group>
  );
}
