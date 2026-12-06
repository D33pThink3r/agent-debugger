// What the comparison's list and its full content popup share (#20).
import { Group, Text } from "@mantine/core";
import { IconArrowsSplit2 } from "@tabler/icons-react";
import { describeMissingStep, type RunSide } from "./comparison";
import { DIVERGE_HERE } from "./text";
import { DIVERGENCE_INK, ICON, WEIGHT } from "./theme";

// The words that mark where the runs diverge, in the coral accent with their icon: the
// first divergence in the summary, over its row in the list, and in the popup on a row that
// differs.
export function DivergenceLabel({ children }: { children: string }) {
  return (
    <Group gap="xs" wrap="nowrap" c={DIVERGENCE_INK}>
      <IconArrowsSplit2 {...ICON} aria-hidden />
      <Text inherit fw={WEIGHT.strong}>
        {children}
      </Text>
    </Group>
  );
}

// "The runs diverge here", in the small size: over the first divergence's row, and under
// the popup's title on a row that differs.
export function DivergeHere({ className }: { className?: string }) {
  return (
    <Text component="div" size="sm" className={className}>
      <DivergenceLabel>{DIVERGE_HERE}</DivergenceLabel>
    </Text>
  );
}

// "No matching step in Run A", across from a step only the other run has.
export function MissingStep({ side }: { side: RunSide }) {
  return (
    <Text size="sm" c="dimmed">
      {describeMissingStep(side)}
    </Text>
  );
}
